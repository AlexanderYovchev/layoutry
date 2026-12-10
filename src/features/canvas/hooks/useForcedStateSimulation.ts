"use client";

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { FORCED_STATE_CHANGE_EVENT } from "@/lib/forcedStateEvent";

import {
  documentInnerClass,
  documentNodeClass,
} from "@/features/canvas/styling/documentStyleCompiler";
import { forcedStateTargets } from "@/features/canvas/styling/forcedStateTargets";
import {
  selectActiveLiveGesture,
  selectStylingCondition,
  useEditorStore,
} from "@/features/editor/stores/useEditorStore";

/**
 * BC-17.5 — forced Design state simulation (BC-17.1.3 Report 1 §6.8).
 *
 * While the Inspector edits a state, the Design surface shows it: the
 * selected element(s) — or, for an ancestor state, each element's own
 * resolved ancestor — carry data-ly-force="<atom> …", which the Design
 * stylesheet's forced selectors match (interaction atoms compile ONLY to
 * that form in Design, so the real pointer and focus never restyle the
 * document; document-attribute atoms also keep their truthful real form).
 *
 * Temporary editor UI state: written on the DOM by this hook only — never
 * in the document, history, saves, the clipboard, Preview (the attribute is
 * only ever set on the Design surface) or the export (which never sees the
 * Canvas DOM). Every change of selection, condition, document, mode or
 * gesture recomputes it from scratch, so nothing stale survives a deleted
 * element or ancestor.
 *
 * Gestures measure the static editing appearance: a press on the surface
 * that starts MOVING (GESTURE_SUSPEND_DISTANCE, window capture phase — before
 * a drag/move/snap session reads a rect) removes the simulation
 * synchronously until the pointer is released, and it stays off while a live
 * geometry gesture is open.
 *
 * BC-17.7.E.1 (E-QA-06): a plain press is not a gesture. Removing the
 * simulation at pointerdown (Stage E) reflowed conditional geometry under a
 * still pointer mid-click, so the browser's click went to the common
 * ancestor of the down/up targets and selected the wrong element (or
 * nothing). Every session still measures static geometry: dnd-kit activates
 * at 4px and measures then; a Free move
 * suspends the simulation itself before it measures (suspendForcedStateForGesture;
 * its pointer capture keeps the click on the pressed element); canvas resize
 * is refused in a state (OD-1).
 */

/** Below dnd-kit's activation distance (4px): a drag measures after the simulation is off. */
export const GESTURE_SUSPEND_DISTANCE = 3;

const SUSPEND_EVENT = "layoutry:forced-state-suspend";

/**
 * A geometry session that measures at pointerdown (the Free move: its frame
 * and snap context) suspends the simulation itself, synchronously, before
 * measuring — until the pointer is released. Its pointer capture keeps the
 * release (and so the click) on the pressed element.
 */
export function suspendForcedStateForGesture() {
  window.dispatchEvent(new Event(SUSPEND_EVENT));
}

const FORCE_ATTRIBUTE = "data-ly-force";

// BC-17.7.B.1.1: the targets live in a pure module (the Inspector reads them too).
export { forcedStateTargets };

function clearForced(root: ParentNode) {
  for (const element of root.querySelectorAll(`[${FORCE_ATTRIBUTE}]`))
    element.removeAttribute(FORCE_ATTRIBUTE);
}

export function useForcedStateSimulation(
  surfaceRef: RefObject<HTMLElement | null>,
  surface: "design" | "preview",
) {
  const document = useEditorStore((state) => state.document);
  const ids = useEditorStore((state) => state.selection.ids);
  const condition = useEditorStore(selectStylingCondition);
  // BC-17.5.1: only a GEOMETRY gesture suspends the simulation (it must
  // measure static geometry). A live styling gesture in a state (gradient
  // stop, slider, shadow drag) keeps it, so the edited state stays visible.
  const gestureOpen = useEditorStore((state) => {
    const gesture = selectActiveLiveGesture(state);
    return (
      gesture !== null &&
      Object.values(gesture.slices).some(
        (slice) => slice === "free-geometry" || slice === "flow-size",
      )
    );
  });
  const applied = useRef("");
  const [pointerDown, setPointerDown] = useState(false);

  // Synchronous suspension for gestures: when a press starts moving, before any session measures geometry.
  useEffect(() => {
    const root = surfaceRef.current;
    if (!root || surface !== "design") return;
    let press: { pointerId: number; x: number; y: number } | null = null;
    const down = (event: PointerEvent) => {
      press = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    };
    const move = (event: PointerEvent) => {
      if (!press || event.pointerId !== press.pointerId) return;
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < GESTURE_SUSPEND_DISTANCE) return;
      press = null;
      clearForced(root);
      setPointerDown(true);
    };
    const up = () => {
      press = null;
      setPointerDown(false);
    };
    const suspend = () => {
      press = null;
      clearForced(root);
      setPointerDown(true);
    };
    root.addEventListener("pointerdown", down, true);
    window.addEventListener(SUSPEND_EVENT, suspend);
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    return () => {
      root.removeEventListener("pointerdown", down, true);
      window.removeEventListener(SUSPEND_EVENT, suspend);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
    };
  }, [surfaceRef, surface]);

  useLayoutEffect(() => {
    const root = surfaceRef.current;
    if (!root) return;
    clearForced(root);
    if (surface !== "design" || pointerDown || gestureOpen) return;
    const signature: string[] = [];
    for (const [id, atoms] of forcedStateTargets(document, ids, condition)) {
      const selector = `.${CSS.escape(documentNodeClass(id))}, .${CSS.escape(documentInnerClass(id))}`;
      for (const element of root.querySelectorAll(selector))
        element.setAttribute(FORCE_ATTRIBUTE, atoms.join(" "));
      signature.push(`${id}=${atoms.join(" ")}`);
    }
    // BC-17.5.1: tell computed-style readers (Inspector effective values) the simulation changed.
    const next = signature.join("|");
    if (next !== applied.current) {
      applied.current = next;
      window.dispatchEvent(new Event(FORCED_STATE_CHANGE_EVENT));
    }
  });

  // Leaving Design, or unmounting the Canvas, never leaves an attribute behind.
  useEffect(() => {
    const root = surfaceRef.current;
    return () => {
      if (root) clearForced(root);
    };
  }, [surfaceRef]);
}

/** The simulation as a component that renders nothing (it re-renders alone on selection/state changes). */
export function ForcedStateSimulation({
  surfaceRef,
  surface,
}: {
  surfaceRef: RefObject<HTMLElement | null>;
  surface: "design" | "preview";
}) {
  useForcedStateSimulation(surfaceRef, surface);
  return null;
}
