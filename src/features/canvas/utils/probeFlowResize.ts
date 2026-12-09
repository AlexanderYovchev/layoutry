import type { FlowResizeUnitIssue, UnitScale } from "@/features/canvas/utils/flowResizePlan";
import type { FlowSizeField } from "@/features/editor/types/flowResize";
import type { ResizeAnchor } from "@/features/editor/types/resize";
import type { SizeUnit } from "@/features/editor/types/sizing";

/**
 * BC-17.7.D — the DOM half of Canvas resize ownership: ONE measurement pass
 * at pointer-down (never during the drag), on the element's real box in its
 * real context. The browser resolves every reference itself, so nothing is
 * inferred from a px size alone (QA-08):
 *
 * - Unit scale: the field is set inline to two values in the authored unit
 *   (min/max neutralized, flex grow/shrink off) and the rendered border box
 *   measured: rendered = k × value + c. k carries the containing block or
 *   percentage reference, the font size (em/rem) or the viewport; c carries
 *   box-sizing, padding and borders.
 * - BC-17.7.D.1 (D-QA-04): the linear model isn't assumed. It is VERIFIED
 *   across the gesture range: the values the model predicts for the
 *   smallest, the starting and a large reachable size (within the measured
 *   limits) are set and measured, and every reading must land within
 *   VERIFY_TOLERANCE px of the prediction. A clamped, saturating or
 *   otherwise nonlinear response (a percentage of a content-sized grid
 *   track, a cyclic percentage) — or no response at all (a percentage of an
 *   auto height, a zero reference) — gives null with the reason: the caller
 *   refuses the gesture (OD-4 Option A, D-QA-03), it never falls back to px.
 * - Limits: the field set to 0 and to a huge px size WITH every authored
 *   min/max (physical or logical, any writing mode — R-37) and the Flow
 *   containment active: the effective rendered min and max.
 * - Anchor: which edge stays put when the size changes (LTR left, RTL /
 *   vertical-rl right, centred …), so the west/north shift is written only
 *   where it compensates.
 *
 * - BC-17.7.D.1.1 (D1-QA-03): the verified range is the range the gesture
 *   can actually reach — the upper sample is the reachable size from the
 *   resize bounds when they are finite (never past the measured max) — and a
 *   flex item's unit is verified a second time under its REAL flex-grow and
 *   flex-shrink (as it will render once committed): a size the flex layout
 *   decides rather than the value ("layout-controlled") refuses the gesture
 *   too. Sampled points agreeing is still not proof for every point, so the
 *   session also verifies the ONE value it commits, at release
 *   (verifyFlowResizeCommit): a relative-unit axis that doesn't render the
 *   dragged size there refuses the whole gesture.
 * - BC-17.7.D.1.2 (D11-OI-1 Option B): px is verified the same way at
 *   release (no pointer-down flag or post-commit note any more), and every
 *   written axis is applied TOGETHER before any is measured, so a corner or
 *   an aspect-locked gesture is verified as the combined geometry it commits.
 *
 * Temporary writes (D-QA-04): transitions are suppressed for the whole
 * probe (an authored transition would otherwise make every forced layout
 * read the OLD size, and the restore would animate), and the inline style
 * is restored exactly — the same cssText, or no style attribute when there
 * was none — under the suppression, after one more forced style pass, so
 * the restore itself starts no transition. Nothing is painted in between
 * (synchronous reads of forced layouts); nothing touches the document or a
 * stylesheet.
 */

export interface AxisProbe {
  /** The authored unit's scale (null: no reliable response — see `unitIssue`). */
  unit: UnitScale | null;
  /** Why `unit` is null: no definite response, a response that isn't linear over the gesture range, or a flex layout that decides the size. */
  unitIssue?: FlowResizeUnitIssue;
  /** The px scale (k ≈ 1; c = padding + border under content-box, 0 under border-box). */
  px: UnitScale | null;
  /** Effective rendered min/max (border box, px). */
  min: number;
  max: number;
  anchor: ResizeAnchor;
}

const CSS_PROPERTY: Record<FlowSizeField, string> = {
  width: "width",
  height: "height",
  inlineSize: "inline-size",
  blockSize: "block-size",
};

const HUGE_PX = 1_000_000;
const EPSILON = 0.05;
/** How far (px) a verification reading may land from the linear prediction (layout rounds to 1/64 px; the commit rounds the value to 2 decimals). */
const VERIFY_TOLERANCE = 0.5;
/** The largest size verified when the max is unbounded: twice the start, at least this many px beyond it. */
const VERIFY_HEADROOM_PX = 400;

interface Box {
  size: number;
  start: number;
  end: number;
}

function measure(element: HTMLElement, axis: "width" | "height"): Box {
  const rect = element.getBoundingClientRect();
  return axis === "width"
    ? { size: rect.width, start: rect.left, end: rect.right }
    : { size: rect.height, start: rect.top, end: rect.bottom };
}

function scaleFrom(a: Box, b: Box, valueA: number, valueB: number): UnitScale | null {
  const k = (a.size - b.size) / (valueA - valueB);
  if (!Number.isFinite(k) || k <= 1e-6) return null;
  return { k, c: a.size - valueA * k };
}

/**
 * Whether the scale holds over the gesture range: for each rendered size (border box, px) the model's
 * value is set and must render within VERIFY_TOLERANCE of it.
 */
function verified(scale: UnitScale, targets: readonly number[], render: (value: number) => number): boolean {
  return targets.every((target) => {
    const value = (target - scale.c) / scale.k;
    if (!Number.isFinite(value) || value < 0) return true; // below the unit's reach: the drag clamps there
    return Math.abs(render(value) - target) <= VERIFY_TOLERANCE;
  });
}

/** Whether the element is laid out as a flex item (its grow/shrink can decide its size). */
function isFlexItem(element: HTMLElement): boolean {
  const parent = element.parentElement;
  if (!parent) return false;
  const display = getComputedStyle(parent).display;
  return display === "flex" || display === "inline-flex";
}

/**
 * @param reach D1-QA-03: the largest border-box size (px) the gesture can reach on this axis (from the resize
 *   bounds); Infinity or absent when unbounded — the verified range then ends at a large headroom size and the
 *   release-time check covers anything beyond it.
 */
export function probeFlowResizeAxis(
  element: HTMLElement,
  axis: "width" | "height",
  field: FlowSizeField,
  unit: SizeUnit,
  reach?: number,
): AxisProbe {
  const hadStyle = element.hasAttribute("style");
  const saved = element.style.cssText;
  const flexItem = isFlexItem(element);
  const savedFlex = (["flex-grow", "flex-shrink"] as const).map((name) => [name, element.style.getPropertyValue(name), element.style.getPropertyPriority(name)] as const);
  const property = CSS_PROPERTY[field];
  const neutralLimits = axis === "width" ? ["min-width", "max-width"] : ["min-height", "max-height"];
  const set = (value: string) => element.style.setProperty(property, value);
  const start = measure(element, axis).size;
  // Suppressed before the first write and kept until after the restore (see the module comment).
  element.style.setProperty("transition", "none", "important");
  try {
    // A flex item's grow/shrink would distort every reading (a resized length gets flex-shrink 0 anyway).
    element.style.setProperty("flex-grow", "0");
    element.style.setProperty("flex-shrink", "0");

    // Effective limits: authored min/max and the containment stay active.
    set("0px");
    const min = measure(element, axis).size;
    set(`${HUGE_PX}px`);
    const max = measure(element, axis).size;

    // Scales: min/max neutralized, so the reading is the unit's own response.
    element.style.setProperty(neutralLimits[0], "0px");
    element.style.setProperty(neutralLimits[1], "none");
    set("200px");
    const pxA = measure(element, axis);
    set("100px");
    const pxB = measure(element, axis);
    const linearPx = scaleFrom(pxA, pxB, 200, 100);
    // The gesture range: the measured min, the start and a large reachable size (never past the max).
    const reachable = reach !== undefined && Number.isFinite(reach) && reach > 0 ? Math.max(reach, start) : Math.max(start * 2, start + VERIFY_HEADROOM_PX);
    const upper = Math.min(max >= HUGE_PX - 1 ? Infinity : max, reachable);
    const targets = [Math.max(min, 1), start, upper].filter((target) => Number.isFinite(target) && target > 0);
    const renderIn = (suffix: string) => (value: number) => {
      set(`${Math.round(value * 1000) / 1000}${suffix}`);
      return measure(element, axis).size;
    };
    const px = linearPx && verified(linearPx, targets, renderIn("px")) ? linearPx : null;
    let unitScale = px;
    let unitIssue: AxisProbe["unitIssue"];
    if (unit !== "px") {
      set(`100${unit}`);
      const a = measure(element, axis);
      set(`50${unit}`);
      const b = measure(element, axis);
      const linear = scaleFrom(a, b, 100, 50);
      unitScale = linear && verified(linear, targets, renderIn(unit)) ? linear : null;
      unitIssue = linear === null ? "no-response" : unitScale === null ? "nonlinear" : undefined;
    }
    // D1-QA-03: a flex item renders with its real grow/shrink once committed — verify the unit's scale under
    // them too (a px size the flex layout overrides is caught by the release-time verification, D11-OI-1).
    if (flexItem && unit !== "px" && unitScale !== null) {
      for (const [name, value, priority] of savedFlex) {
        if (value === "") element.style.removeProperty(name);
        else element.style.setProperty(name, value, priority);
      }
      if (!verified(unitScale, targets, renderIn(unit))) {
        unitScale = null;
        unitIssue = "layout-controlled";
      }
    }
    const anchor: ResizeAnchor =
      Math.abs(pxA.start - pxB.start) < EPSILON && Math.abs(pxA.end - pxB.end) > EPSILON
        ? "start"
        : Math.abs(pxA.end - pxB.end) < EPSILON && Math.abs(pxA.start - pxB.start) > EPSILON
          ? "end"
          : px === null
            ? "start"
            : "other";
    return {
      unit: unitScale,
      ...(unitIssue ? { unitIssue } : {}),
      px,
      min,
      max: max >= HUGE_PX - 1 ? Infinity : max,
      anchor,
    };
  } finally {
    // Restore under the suppression, settle the style once, then lift it: no transition starts.
    element.style.cssText = saved;
    element.style.setProperty("transition", "none", "important");
    void element.getBoundingClientRect();
    if (hadStyle) element.style.cssText = saved;
    else element.removeAttribute("style");
  }
}

/** One axis the release-time check verifies: the committed CSS value must render the dragged border-box size. */
export interface CommitCheck {
  axis: "width" | "height";
  field: FlowSizeField;
  /** The committed value as CSS text ("37.5%", "240px") and its unit. */
  css: string;
  unit: SizeUnit;
  /**
   * The border-box size (px) the gesture asked for — already constrained by the measured min/max, the
   * containment bounds and the aspect lock (computeResizeResult), so a legitimate clamp is never a mismatch.
   * Absent: the axis is written (and applied for the combined geometry) but not moved by this handle.
   */
  target?: number;
}

/**
 * BC-17.7.D.1.1 (D1-QA-03), BC-17.7.D.1.2 (D11-OI-1 Option B, D11-QA-03): verifies, at release, the values
 * the gesture is about to commit, in any unit: EVERY written axis is set inline first (the combined geometry:
 * width and height can influence each other through an aspect ratio, a content-based minimum or the flex /
 * grid layout), then each moved axis is measured — everything else as the element renders now (its real flex
 * grow/shrink, limits and containment) — and the inline style is restored exactly under transition
 * suppression (the same temporary-write discipline as the probe). Returns the moved checks whose rendered
 * size lands more than VERIFY_TOLERANCE px from the target — the caller refuses the whole gesture when any does.
 */
export function verifyFlowResizeCommit(element: HTMLElement, checks: readonly CommitCheck[]): CommitCheck[] {
  if (checks.length === 0) return [];
  const hadStyle = element.hasAttribute("style");
  const saved = element.style.cssText;
  element.style.setProperty("transition", "none", "important");
  try {
    for (const check of checks) element.style.setProperty(CSS_PROPERTY[check.field], check.css);
    return checks.filter((check) => check.target !== undefined && Math.abs(measure(element, check.axis).size - check.target) > VERIFY_TOLERANCE);
  } finally {
    element.style.cssText = saved;
    element.style.setProperty("transition", "none", "important");
    void element.getBoundingClientRect();
    if (hadStyle) element.style.cssText = saved;
    else element.removeAttribute("style");
  }
}
