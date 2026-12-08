import type {
  ResizeConstraints,
  ResizeResult,
  ResizeSession,
} from "@/features/editor/types/resize";

function clamp(value: number, min: number, max: number): number {
  // max can end up smaller than min against a tiny containing block —
  // containment wins in that conflict: the element must never render
  // wider/taller than its containing block for any reason, even at the
  // cost of shrinking below its own preferred minimum. Escaping the
  // parent is a harder failure than being smaller than ideal.
  const safeMax = Math.max(0, max);
  if (safeMax < min) return safeMax;
  return Math.max(min, Math.min(value, safeMax));
}

/**
 * Pure resize geometry: given the session a drag started from and the
 * pointer's current position, returns the new width/height/offsetX/
 * offsetY. Kept free of any DOM/React dependency — same reasoning as
 * resolveDropZone in 3.4.1 — so the direction math, anchor-offset math,
 * and boundary clamping are directly unit-testable without simulating a
 * real pointer drag in jsdom.
 *
 * Each axis is independent: a handle's direction string only contributes
 * to width when it contains "e"/"w" and to height when it contains "n"/
 * "s", so a corner handle (e.g. "se") naturally drives both axes at once
 * with no separate diagonal-case branch. North/west handles subtract the
 * pointer delta rather than add it, since moving the pointer away from
 * the element (up/left) should grow that dimension, not shrink it.
 *
 * offsetX/offsetY exist because normal document flow has no independently
 * settable "left edge" — a box's position is wherever flow puts it, only
 * its size is under direct control. Growing width from a west handle can
 * only look like "the right edge stayed put and the left edge moved" if
 * the box is also shifted left by exactly the amount it grew (see
 * ElementDimensions in document.ts for the full reasoning); shrinking is
 * the same shift in reverse. East/south-only resizes never touch offset,
 * since their anchor (the left/top edge) is already flow's natural
 * anchor and needs no compensation. The offset composes onto whatever the
 * node's offset already was at drag start (session.startOffsetX/Y) rather
 * than assuming a west/north resize starts from zero, so repeated
 * resizes from different edges accumulate correctly instead of each one
 * discarding the last.
 *
 * Boundary clamping uses session.bounds — the resized node's containing
 * block, resolved once at pointer-down (see resolveResizeBounds) — so an
 * edge can grow right up to that boundary and no further, in either
 * direction, without ever needing to re-measure the DOM mid-drag.
 *
 * session.startWidth/startHeight come from the node's *rendered* box at
 * drag start (see ResizeHandleStart), not necessarily its stored
 * preferredWidth/preferredHeight — the two can differ when a parent is
 * currently constraining the child (Checkpoint 3.4.3). That's correct:
 * the handle itself is drawn at the rendered edge, so a drag naturally
 * grows the box from wherever it currently visually is, not from a
 * larger stored preference the user can't currently see.
 */
export function computeResizeResult(
  session: ResizeSession,
  pointerX: number,
  pointerY: number,
  constraints: ResizeConstraints,
): ResizeResult {
  const deltaX = pointerX - session.startPointerX;
  const deltaY = pointerY - session.startPointerY;
  const { direction, startWidth, startHeight, startLeft, startTop, startOffsetX, startOffsetY, bounds } =
    session;

  let width = startWidth;
  let height = startHeight;
  // BC-17.7.D: the effective CSS min/max (measured) join the tag floor and the containing block.
  const limits = session.limits;
  const minWidth = Math.max(constraints.minWidth, limits?.minWidth ?? 0);
  const minHeight = Math.max(constraints.minHeight, limits?.minHeight ?? 0);
  const maxWidth = limits?.maxWidth ?? Infinity;
  const maxHeight = limits?.maxHeight ?? Infinity;
  const anchorX = session.anchors?.x ?? "start";
  const anchorY = session.anchors?.y ?? "start";

  const widthBound = direction.includes("w") ? startLeft + startWidth - bounds.left : bounds.right - startLeft;
  const heightBound = direction.includes("n") ? startTop + startHeight - bounds.top : bounds.bottom - startTop;
  if (direction.includes("e")) {
    width = clamp(startWidth + deltaX, minWidth, Math.min(widthBound, maxWidth));
  }
  if (direction.includes("w")) {
    width = clamp(startWidth - deltaX, minWidth, Math.min(widthBound, maxWidth));
  }
  if (direction.includes("s")) {
    height = clamp(startHeight + deltaY, minHeight, Math.min(heightBound, maxHeight));
  }
  if (direction.includes("n")) {
    height = clamp(startHeight - deltaY, minHeight, Math.min(heightBound, maxHeight));
  }

  // BC-17.7.D: a corner keeps the starting ratio while the lock is on (the
  // same rule as a Free child's corner resize): width leads, height
  // follows; if that height can't fit, height leads instead.
  if (direction.length === 2 && session.aspectRatioLocked && startWidth > 0 && startHeight > 0) {
    const ratio = startWidth / startHeight;
    const widthMax = Math.min(widthBound, maxWidth);
    const heightMax = Math.min(heightBound, maxHeight);
    let lockedHeight = clamp(width / ratio, minHeight, heightMax);
    let lockedWidth = lockedHeight * ratio;
    if (lockedWidth > widthMax || lockedWidth < minWidth) {
      lockedWidth = clamp(lockedWidth, minWidth, widthMax);
      lockedHeight = lockedWidth / ratio;
    }
    width = lockedWidth;
    height = lockedHeight;
  }

  // The west/north shift only compensates a start-anchored axis (see ResizeSession.anchors).
  const offsetX = direction.includes("w") && anchorX === "start" ? startOffsetX - (width - startWidth) : startOffsetX;
  const offsetY = direction.includes("n") && anchorY === "start" ? startOffsetY - (height - startHeight) : startOffsetY;

  return { preferredWidth: width, preferredHeight: height, offsetX, offsetY };
}
