import type { UnitScale } from "@/features/canvas/utils/flowResizePlan";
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
 *   box-sizing, padding and borders. No response (a percentage of an auto
 *   height, a zero reference) → null: the caller writes px with a note.
 * - Limits: the field set to 0 and to a huge px size WITH every authored
 *   min/max (physical or logical, any writing mode — R-37) and the Flow
 *   containment active: the effective rendered min and max.
 * - Anchor: which edge stays put when the size changes (LTR left, RTL /
 *   vertical-rl right, centred …), so the west/north shift is written only
 *   where it compensates.
 *
 * The inline style is restored verbatim afterwards (nothing is painted in
 * between: the measurements are synchronous reads of forced layouts).
 */

export interface AxisProbe {
  /** The authored unit's scale (null: no definite response). */
  unit: UnitScale | null;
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

export function probeFlowResizeAxis(
  element: HTMLElement,
  axis: "width" | "height",
  field: FlowSizeField,
  unit: SizeUnit,
): AxisProbe {
  const saved = element.style.cssText;
  const property = CSS_PROPERTY[field];
  const neutralLimits = axis === "width" ? ["min-width", "max-width"] : ["min-height", "max-height"];
  const set = (value: string) => element.style.setProperty(property, value);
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
    const px = scaleFrom(pxA, pxB, 200, 100);
    let unitScale = px;
    if (unit !== "px") {
      set(`100${unit}`);
      const a = measure(element, axis);
      set(`50${unit}`);
      const b = measure(element, axis);
      unitScale = scaleFrom(a, b, 100, 50);
    }
    const anchor: ResizeAnchor =
      Math.abs(pxA.start - pxB.start) < EPSILON && Math.abs(pxA.end - pxB.end) > EPSILON
        ? "start"
        : Math.abs(pxA.end - pxB.end) < EPSILON && Math.abs(pxA.start - pxB.start) > EPSILON
          ? "end"
          : px === null
            ? "start"
            : "other";
    return { unit: unitScale, px, min, max: max >= HUGE_PX - 1 ? Infinity : max, anchor };
  } finally {
    element.style.cssText = saved;
  }
}
