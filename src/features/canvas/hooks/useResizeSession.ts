"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { computeContainerChildScaling, deriveFlooredContainerOuterSize } from "@/features/canvas/utils/computeContainerChildScaling";
import { computeResizeResult } from "@/features/canvas/utils/computeResizeResult";
import { resolveContainerScalingSnapshot, type ContainerScalingSnapshot } from "@/features/canvas/utils/resolveContainerScalingSnapshot";
import { resolveResizeBounds } from "@/features/canvas/utils/resolveResizeBounds";
import {
  axisNote,
  axisRefusal,
  commitRefusal,
  flowResizeWrite,
  layoutControlledNote,
  pairFromRendered,
  planFlowResize,
  writeUnitOf,
  type AxisScales,
  type FlowResizePlan,
} from "@/features/canvas/utils/flowResizePlan";
import { probeFlowResizeAxis, verifyFlowResizeCommit, type AxisProbe, type CommitCheck } from "@/features/canvas/utils/probeFlowResize";
import type { FlowResizeWrite } from "@/features/editor/types/flowResize";
import { isSizeLength } from "@/features/editor/types/sizing";
import { getEffectiveAspectRatioLocked } from "@/features/editor/rules/elementCapabilities";
import { evaluateContextCapability } from "@/features/editor/rules/stylingContextPredicates";
import { findNodeById, findParentId } from "@/features/editor/utils/findNodeById";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import { describeStyleLockNotice, getStyleProtection } from "@/features/editor/rules/styleProtection";
import { getResizeConstraintsForTag, type ElementResizeConstraints } from "@/features/editor/types/layout";
import { TRANSFORM_ANCESTOR_BLOCKED_NOTICE, getTransformBlockingAncestor } from "@/features/editor/rules/transformGeometrySafety";
import {
  RESIZE_HANDLE_CURSORS,
  type ResizeBounds,
  type ResizeDirection,
  type ResizeResult,
  type ResizeSession,
} from "@/features/editor/types/resize";

/** Everything a resize session needs to know about the node at the exact moment a handle is grabbed. */
export interface ResizeHandleStart {
  startWidth: number;
  startHeight: number;
  /** The node's current rendered position relative to the canvas root (already reflects any prior offsetX/offsetY). */
  startLeft: number;
  startTop: number;
  /** The node's dimensions.offsetX/offsetY right now — a west/north drag composes on top of these. */
  startOffsetX: number;
  startOffsetY: number;
}

export interface UseResizeSessionResult {
  /** The handle currently being dragged, or null between drags — drives each handle's "active/highlighted" style. */
  activeDirection: ResizeDirection | null;
  onHandlePointerDown: (
    direction: ResizeDirection,
    start: ResizeHandleStart,
  ) => (event: ReactPointerEvent<HTMLDivElement>) => void;
  onHandlePointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onHandlePointerUp: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onHandlePointerCancel: (event: ReactPointerEvent<HTMLDivElement>) => void;
}

const UNBOUNDED: ResizeBounds = {
  left: -Infinity,
  top: -Infinity,
  right: Infinity,
  bottom: Infinity,
};

/** The largest border-box size the gesture can reach per axis — the same bound computeResizeResult clamps to. */
function reachOf(direction: ResizeDirection, start: ResizeHandleStart, bounds: ResizeBounds): { width: number; height: number } {
  return {
    width: direction.includes("w") ? start.startLeft + start.startWidth - bounds.left : bounds.right - start.startLeft,
    height: direction.includes("n") ? start.startTop + start.startHeight - bounds.top : bounds.bottom - start.startTop,
  };
}

/**
 * BC-17.7.D.1.1 (D1-QA-03): the relative-unit axes of the final write and the sizes they must render — px
 * axes keep the legacy behaviour (a release-time refusal of px would be a new restriction).
 */
function commitChecks(write: FlowResizeWrite, result: ResizeResult): CommitCheck[] {
  const checks: CommitCheck[] = [];
  for (const [axis, target] of [["width", result.preferredWidth], ["height", result.preferredHeight]] as const) {
    const entry = write[axis];
    if (entry && isSizeLength(entry.value) && entry.value.unit !== "px")
      checks.push({ axis, field: entry.field, css: `${entry.value.value}${entry.value.unit}`, unit: entry.value.unit, target });
  }
  return checks;
}
/**
 * Owns one resize drag end-to-end, independent of rendering: pointer
 * capture (so the drag keeps tracking even once the cursor outruns the
 * small handle), one containing-block measurement at pointer-down (never
 * repeated mid-drag), a rAF-throttled commit loop, and writing live
 * width/height/offsetX/offsetY straight into the document store every
 * frame rather than only on pointerup. Committing continuously — not
 * keeping a separate "preview" value — is what makes the selection
 * outline, the handles themselves, and the Inspector all stay in sync for
 * free: they all read the same store, there's nothing else to reconcile,
 * and there is no separate temporary transform to clean up on release.
 *
 * Pointer Capture (not a window-level listener) is deliberate: once
 * captured in onHandlePointerDown, this element keeps receiving
 * move/up events for that pointer even outside its own bounds, which is
 * exactly what a resize handle needs and mirrors the jsdom
 * setPointerCapture polyfill already present in test/setup.ts.
 *
 * History (Checkpoint 3.4.3): begins a resize transaction at pointer-down
 * (snapshotting the pre-drag document once) and commits it at pointer-up/
 * pointer-cancel, so every live per-frame resizeElement call in between
 * contributes to a single undo step rather than one per frame. Escape
 * mid-drag cancels the transaction instead: the document is restored to
 * exactly what the transaction snapshotted, and nothing is pushed to
 * history at all — as if the drag had never happened.
 */
export function useResizeSession(
  nodeId: string,
  canvasRootRef: RefObject<HTMLElement | null>,
): UseResizeSessionResult {
  const resizeElement = useEditorStore((state) => state.resizeElement);
  const resizeElementAxes = useEditorStore((state) => state.resizeElementAxes);
  const applyFreeContainerChildGeometriesLive = useEditorStore(
    (state) => state.applyFreeContainerChildGeometriesLive,
  );
  const [activeDirection, setActiveDirection] = useState<ResizeDirection | null>(null);
  const sessionRef = useRef<ResizeSession | null>(null);
  const constraintsRef = useRef<ElementResizeConstraints>(getResizeConstraintsForTag());
  const containerScalingRef = useRef<ContainerScalingSnapshot | null>(null);
  const latestPointerRef = useRef({ x: 0, y: 0 });
  const frameRef = useRef<number | null>(null);
  // Checkpoint 5.7 bug fix (found via this checkpoint's own real-browser
  // undo/redo verification — a plain click, no drag, on a resize handle
  // was materializing explicit dimensions from whatever the node's
  // current rendered size happened to be, AND pushing a real, undoable
  // history entry, purely from a pointerdown+pointerup with zero
  // pointermove events in between). See endSession's own comment for the
  // fix.
  const didMoveRef = useRef(false);
  /** BC-17.7.D.1 (D-QA-03): a refused gesture still owns its pointer until release, so the release can't land on the Canvas (and clear the selection). */
  const refusedPointerRef = useRef<number | null>(null);
  // BC-17.7.D (OD-4): the winning field per axis, the measured unit scales, and the notes to show once committed.
  const planRef = useRef<{ plan: FlowResizePlan; scales: { width: AxisScales; height: AxisScales }; notes: string[] } | null>(null);
  /** BC-17.7.D.1.1 (D1-QA-03): the resized element, for the one release-time verification of the committed value. */
  const targetElRef = useRef<HTMLElement | null>(null);

  /** Writes the current frame; returns the per-axis write and the sizes it asked for (axes mode only, for the release check). */
  const commit = useCallback((): { write: FlowResizeWrite; result: ResizeResult } | undefined => {
    frameRef.current = null;
    const session = sessionRef.current;
    if (!session) return undefined;
    const result = computeResizeResult(
      session,
      latestPointerRef.current.x,
      latestPointerRef.current.y,
      constraintsRef.current,
    );

    // Checkpoint 3.4.4: this node is itself a Free container with
    // children (see resolveContainerScalingSnapshot) — its own resize
    // must also proportionally scale/clamp them, atomically, in the
    // same store write (see applyFreeContainerChildGeometries). The
    // plain leaf/non-Free-container path below is completely unchanged.
    const planned = planRef.current;
    const containerScaling = containerScalingRef.current;
    if (containerScaling) {
      const flooredSize = deriveFlooredContainerOuterSize(
        result.preferredWidth,
        result.preferredHeight,
        containerScaling.startContentBounds,
        containerScaling.outerToContentInset,
      );
      const newContentBounds = {
        width: flooredSize.width - containerScaling.outerToContentInset.width,
        height: flooredSize.height - containerScaling.outerToContentInset.height,
      };
      const childGeometries = computeContainerChildScaling(
        containerScaling.children,
        containerScaling.startContentBounds,
        newContentBounds,
        containerScaling.policy,
      );
      const flooredResult = { ...result, preferredWidth: flooredSize.width, preferredHeight: flooredSize.height };
      const flowWrite = planned && planned.plan.mode === "axes" ? flowResizeWrite(planned.plan, session.direction, flooredResult, planned.scales) : undefined;
      applyFreeContainerChildGeometriesLive(
        containerScaling.containerId,
        flowWrite ? { flowWrite } : { dimensions: planned ? pairFromRendered(flooredResult, planned.scales) : flooredResult },
        childGeometries,
      );
      return flowWrite ? { write: flowWrite, result: flooredResult } : undefined;
    }

    if (planned && planned.plan.mode === "axes") {
      const write = flowResizeWrite(planned.plan, session.direction, result, planned.scales);
      resizeElementAxes(session.nodeId, write);
      return { write, result };
    }
    resizeElement(session.nodeId, planned ? pairFromRendered(result, planned.scales) : result);
    return undefined;
  }, [resizeElement, resizeElementAxes, applyFreeContainerChildGeometriesLive]);

  const scheduleCommit = useCallback(() => {
    if (frameRef.current !== null) return;
    frameRef.current = requestAnimationFrame(commit);
  }, [commit]);

  const onHandlePointerDown = useCallback(
    (direction: ResizeDirection, start: ResizeHandleStart) =>
      (event: ReactPointerEvent<HTMLDivElement>) => {
        event.stopPropagation();
        event.preventDefault();

        // Checkpoint 1.15.3, section 28/29 — resize handles are already
        // hidden entirely for a protected single selection (see
        // CanvasOverlay), so this is normally unreachable through the UI;
        // kept as an explicit pre-check anyway (rather than relying only
        // on the store's own resizeElement guard) so a protected node
        // never even shows a "stuck" drag with no visible effect — the
        // user gets the same notice a blocked Inspector edit would show.
        const store = useEditorStore.getState();
        const protection = getStyleProtection(store.document, nodeId);
        if (protection.protected) {
          store.showEditorNotice(describeStyleLockNotice([protection], false));
          return;
        }

        // Checkpoint 1.15.6.14.3 geometry-safety restriction (approved
        // Policy D) — a rotated/scaled ancestor breaks this session's own
        // 1:1 viewport-to-local pixel assumption (see
        // transformGeometrySafety.ts's own doc comment); blocking the
        // gesture here, before pointer capture/history begins, is the
        // approved mitigation rather than building a pointer-conversion
        // engine. A translate-only ancestor never blocks.
        if (getTransformBlockingAncestor(store.document, nodeId)) {
          store.showEditorNotice(TRANSFORM_ANCESTOR_BLOCKED_NOTICE);
          return;
        }

        const canvasRoot = canvasRootRef.current;
        const targetEl = canvasRoot?.querySelector<HTMLElement>(
          `[data-node-id="${CSS.escape(nodeId)}"]`,
        );

        // BC-17.7.D (OD-4): who owns each axis, and one measurement pass (see probeFlowResize). BC-17.7.D.1
        // (D-QA-03): it runs BEFORE the gesture begins, so an axis whose relative unit can't be kept (no
        // definite or no linear response) refuses the whole gesture — no pointer capture, no transaction, no
        // write on either axis of a corner; document, selection, history, redo stack and dirty state untouched.
        const node = findNodeById(store.document, nodeId);
        const parentId = findParentId(store.document, nodeId);
        const parent = parentId ? findNodeById(store.document, parentId) : undefined;
        let probes: { width: AxisProbe; height: AxisProbe } | null = null;
        let planned: { plan: FlowResizePlan; scales: { width: AxisScales; height: AxisScales }; notes: string[] } | null = null;
        // D1-QA-03: the bounds are read first, so the probe verifies the range this gesture can actually reach.
        const bounds =
          canvasRoot && targetEl ? resolveResizeBounds(canvasRoot, targetEl) : UNBOUNDED;
        const reach = reachOf(direction, start, bounds);
        if (node && targetEl) {
          const writingMode = getComputedStyle(targetEl).writingMode;
          const plan = planFlowResize(node, {
            logicalSizeApplies: evaluateContextCapability("logicalSize", node, parent).status === "applicable",
            inlineAxisHorizontal: writingMode === "" || writingMode.startsWith("horizontal"),
          });
          probes = {
            width: probeFlowResizeAxis(targetEl, "width", plan.width.field, writeUnitOf(plan.width), reach.width),
            height: probeFlowResizeAxis(targetEl, "height", plan.height.field, writeUnitOf(plan.height), reach.height),
          };
          const scales = {
            width: { unit: probes.width.unit, px: probes.width.px },
            height: { unit: probes.height.unit, px: probes.height.px },
          };
          const moved = [
            ...(direction.includes("e") || direction.includes("w") ? (["width"] as const) : []),
            ...(direction.includes("n") || direction.includes("s") ? (["height"] as const) : []),
          ];
          if (plan.mode === "axes") {
            const refusals = moved.flatMap((axis) => axisRefusal(axis, plan[axis], scales[axis].unit, probes?.[axis].unitIssue) ?? []);
            if (refusals.length > 0) {
              store.showEditorNotice(refusals.join(" "));
              event.currentTarget.setPointerCapture(event.pointerId);
              refusedPointerRef.current = event.pointerId;
              return;
            }
          }
          const notes = [
            ...(plan.mode === "axes" ? moved.flatMap((axis) => axisNote(plan[axis]) ?? []) : []),
            // D1-QA-03: a px axis the flex layout also sizes — said once committed, never refused.
            ...moved.flatMap((axis) => (probes?.[axis].pxLayoutControlled && writeUnitOf(plan[axis]) === "px" ? [layoutControlledNote(axis, plan[axis])] : [])),
          ];
          planned = { plan, scales, notes };
        }

        event.currentTarget.setPointerCapture(event.pointerId);
        useEditorStore.getState().beginResizeTransaction();
        didMoveRef.current = false;
        planRef.current = planned;
        targetElRef.current = targetEl ?? null;

        constraintsRef.current = getResizeConstraintsForTag();
        containerScalingRef.current = resolveContainerScalingSnapshot(
          targetEl ?? null,
          start.startWidth,
          start.startHeight,
        );

        sessionRef.current = {
          nodeId,
          direction,
          startWidth: start.startWidth,
          startHeight: start.startHeight,
          startLeft: start.startLeft,
          startTop: start.startTop,
          startOffsetX: start.startOffsetX,
          startOffsetY: start.startOffsetY,
          startPointerX: event.clientX,
          startPointerY: event.clientY,
          bounds,
          ...(probes
            ? {
                limits: {
                  minWidth: probes.width.px ? probes.width.min : 0,
                  maxWidth: probes.width.px ? probes.width.max : Infinity,
                  minHeight: probes.height.px ? probes.height.min : 0,
                  maxHeight: probes.height.px ? probes.height.max : Infinity,
                },
                anchors: { x: probes.width.anchor, y: probes.height.anchor },
              }
            : {}),
          aspectRatioLocked: node ? getEffectiveAspectRatioLocked(node) : false,
        };
        latestPointerRef.current = { x: event.clientX, y: event.clientY };
        setActiveDirection(direction);

        document.body.style.cursor = RESIZE_HANDLE_CURSORS[direction];
        document.body.style.userSelect = "none";
      },
    [nodeId, canvasRootRef],
  );

  const onHandlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!sessionRef.current) return;
      didMoveRef.current = true;
      latestPointerRef.current = { x: event.clientX, y: event.clientY };
      scheduleCommit();
    },
    [scheduleCommit],
  );

  const endSession = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (refusedPointerRef.current === event.pointerId) {
        // The refused gesture ends here: nothing to commit or cancel (no transaction was begun).
        refusedPointerRef.current = null;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
        return;
      }
      if (!sessionRef.current) return;

      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
      // A plain click (pointerdown immediately followed by pointerup, no
      // pointermove in between) has nothing to commit (Checkpoint 5.7 fix
      // — see didMoveRef's own doc comment). Cancelling (not committing)
      // the transaction here means no history entry is pushed and no
      // dimensions are silently materialized from whatever the node
      // currently happens to render at. Always commit the final pointer
      // position on a *genuine* release, even if it arrived in the same
      // tick as a still-pending frame — otherwise the last few pixels of
      // a fast drag could be dropped.
      if (didMoveRef.current) {
        const final = commit();
        // BC-17.7.D.1.1 (D1-QA-03): the one relative value this gesture commits must render the dragged size
        // (sampled points agreeing isn't proof). Otherwise the whole gesture is undone, exactly like Escape.
        const checks = final ? commitChecks(final.write, final.result) : [];
        const failed = targetElRef.current ? verifyFlowResizeCommit(targetElRef.current, checks) : checks;
        if (failed.length > 0) {
          const store = useEditorStore.getState();
          const snapshot = store.transactionSnapshot;
          if (snapshot) useEditorStore.setState({ document: snapshot.document, selection: snapshot.selection });
          store.cancelResizeTransaction();
          useEditorStore.getState().showEditorNotice(commitRefusal(failed));
        } else {
          useEditorStore.getState().commitResizeTransaction();
          // BC-17.7.D: say when an axis couldn't keep its authored form (a keyword, or a unit with no definite reference).
          const notes = planRef.current?.notes ?? [];
          if (notes.length > 0) useEditorStore.getState().showEditorNotice(notes.join(" "));
        }
      } else {
        useEditorStore.getState().cancelResizeTransaction();
      }

      event.currentTarget.releasePointerCapture(event.pointerId);
      sessionRef.current = null;
      planRef.current = null;
      targetElRef.current = null;
      containerScalingRef.current = null;
      setActiveDirection(null);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    },
    [commit],
  );

  // Escape cancels an in-progress resize (rather than clearing selection,
  // which is CanvasInteractionBoundary's own Escape behavior for when no
  // drag is active) — reverts the document to exactly what it was at
  // pointer-down and discards the transaction, so nothing is recorded to
  // history at all.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || !sessionRef.current) return;
      event.stopPropagation();

      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }

      const store = useEditorStore.getState();
      const snapshot = store.transactionSnapshot;
      if (snapshot) {
        useEditorStore.setState({
          document: snapshot.document,
          selection: snapshot.selection,
        });
      }
      store.cancelResizeTransaction();

      sessionRef.current = null;
      planRef.current = null;
      containerScalingRef.current = null;
      setActiveDirection(null);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    }

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, []);

  return {
    activeDirection,
    onHandlePointerDown,
    onHandlePointerMove,
    onHandlePointerUp: endSession,
    onHandlePointerCancel: endSession,
  };
}
