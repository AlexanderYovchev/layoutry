import { normalizeCssPx, pxFieldValue, UNMEASURABLE_ROW, type MeasuredStyles } from "@/features/inspector/utils/effectiveCss";
import {
  contentSize,
  foldEffectiveValues,
  IDENTITY_MARK,
  layoutContextOf,
  PERCENT_MARK,
} from "@/features/inspector/utils/layoutEffectiveValues";
import type { SharedValue } from "@/features/inspector/types/sharedValue";

/*
 * BC-17.7.D.1 (D-QA-01, supersedes Stage D decision D3) — the EFFECTIVE
 * value of every multi-selection Size field, on the established
 * effective-value architecture (effectiveCss + useRenderedStyles, BC-10.3 /
 * BC-17.5.1 O11 / BC-17.7.C.1): one getComputedStyle per selected element
 * and per parent, normalized per field, then folded into Shared / Mixed /
 * Unknown (foldEffectiveValues, the Flexbox/Grid rule).
 *
 * - Width / height: the browser's resolved value, which for a rendered box
 *   is its USED size in px (whichever declaration won: a physical width, a
 *   logical inline size overriding it, a percentage, a keyword, an
 *   aspect ratio, a min/max clamp). 10rem and 160px both render 160px
 *   (Shared); 50% in parents of different widths renders different px
 *   (Mixed). A box without a used size (display: none / contents, a
 *   non-replaced inline) computes "auto": unreadable → Unknown, never the
 *   authored value.
 * - Min / max limits: the computed value. Absolute units are already px
 *   (1rem = 16px). Keywords stay keywords (none, min-content...). An "auto"
 *   minimum is 0 outside Flexbox/Grid (CSS Sizing 4 §4.5) and the content-
 *   based automatic minimum inside them: kept as "auto" (the same rule on
 *   every element). A percentage stays a percentage in the computed value,
 *   so it is resolved like the C.1.2 flex basis:
 *   - against the containing block's INLINE size (the parent's content box
 *     on the axis its writing mode makes inline) when the parent is that
 *     containing block (in-flow, parent not Grid — a grid item's
 *     percentages resolve against its grid area, which computed styles
 *     don't give): compared as that px, tagged as a percentage (equal to a
 *     px length only as Unknown, Mixed when the px differ);
 *   - on the containing block's BLOCK axis (possibly indefinite: then a
 *     max-* behaves as none and a min-* as 0, which computed styles can't
 *     tell apart), in a calc() mixing a percentage, out of flow or in a
 *     grid area: by identity only (the same text in the same parent;
 *     Unknown otherwise).
 * - Logical fields read the physical property their own writing mode maps
 *   them to (the computed physical value is the one that renders, whether
 *   a physical or a logical declaration set it).
 * Display only: nothing measured is written. Authored values stay what the
 * controls edit, reset and copy (InspectorBulkSizeSection).
 */

export type PhysicalSizeField = "width" | "height" | "minWidth" | "maxWidth" | "minHeight" | "maxHeight";
export type LogicalSizeField = "inlineSize" | "blockSize" | "minInlineSize" | "maxInlineSize" | "minBlockSize" | "maxBlockSize";

const CSS_PROPERTY: Readonly<Record<PhysicalSizeField, string>> = {
  width: "width",
  height: "height",
  minWidth: "min-width",
  maxWidth: "max-width",
  minHeight: "min-height",
  maxHeight: "max-height",
};

const BOX = ["box-sizing", "padding-top", "padding-right", "padding-bottom", "padding-left", "border-top-width", "border-right-width", "border-bottom-width", "border-left-width"];

/** What the Size comparison reads off each selected element and each parent (one getComputedStyle each). */
export const SIZE_MEASURED_PROPERTIES: readonly string[] = [...Object.values(CSS_PROPERTY), "writing-mode", "position", "display", ...BOX];

const collapse = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();
const isHorizontal = (mode: string) => collapse(mode).startsWith("horizontal");

/** The physical field a logical one maps to on an element with the given computed writing mode. */
export function physicalSizeFieldOf(field: LogicalSizeField, writingMode: string): PhysicalSizeField {
  const inline = field.toLowerCase().includes("inline");
  const physical = inline === isHorizontal(writingMode) ? "width" : "height";
  if (field.startsWith("min")) return physical === "width" ? "minWidth" : "minHeight";
  if (field.startsWith("max")) return physical === "width" ? "maxWidth" : "maxHeight";
  return physical;
}

function percentageLimit(text: string, axis: "width" | "height", nodeId: string, row: Readonly<Record<string, string>>, parentId: string | undefined, measured: MeasuredStyles): string | undefined {
  const parent = parentId ? measured.get(parentId) : undefined;
  if (!parentId || !parent || parent === UNMEASURABLE_ROW) return undefined;
  const position = collapse(row.position ?? "");
  const parentDisplay = collapse(parent.display ?? "");
  // Not the parent's content box (out of flow, a grid area, a display: contents parent): identity with this element only.
  if (position === "absolute" || position === "fixed" || layoutContextOf(parent) === "grid" || parentDisplay === "contents") return `${text}${IDENTITY_MARK}${nodeId}`;
  const mode = parent["writing-mode"] ?? "";
  if (collapse(mode) === "") return undefined;
  const inlineAxis = isHorizontal(mode) ? "width" : "height";
  if (axis !== inlineAxis || !/^-?\d*\.?\d+%$/.test(text)) return `${text}${IDENTITY_MARK}${parentId}`;
  const basis = contentSize(parent, axis);
  if (basis === undefined) return undefined;
  return `${Math.round((Number.parseFloat(text) / 100) * basis * 100) / 100}px${PERCENT_MARK}`;
}

/**
 * One element's effective value for a physical Size field (undefined = unreadable). `parentId` is its
 * parent's id (measured in the same pass). `authoredPx`: BC-10.3 rule 2 — for a LIMIT of an element that
 * isn't rendered (and isn't unmeasurable: a state), its authored value when that value is an absolute px
 * length and wins (not overridden); a used width/height never falls back (a clamp or containment can
 * change it).
 */
export function effectiveSizeValue(nodeId: string, field: PhysicalSizeField, measured: MeasuredStyles | null, parentId?: string, authoredPx?: () => string | undefined): string | undefined {
  const row = measured?.get(nodeId);
  if (row === UNMEASURABLE_ROW) return undefined;
  if (!measured || !row) return field === "width" || field === "height" ? undefined : absolutePx(authoredPx?.());
  const raw = row[CSS_PROPERTY[field]];
  if (raw === undefined || raw.trim() === "") return undefined;
  const text = collapse(raw);
  // The used size; "auto" here means the box has none (not rendered as a box).
  if (field === "width" || field === "height") return normalizeCssPx(text);
  const axis = field === "minWidth" || field === "maxWidth" ? "width" : "height";
  if (text.includes("%")) return percentageLimit(text, axis, nodeId, row, parentId, measured);
  if (text === "auto" && field.startsWith("min")) {
    const parent = parentId ? measured.get(parentId) : undefined;
    if (!parent || parent === UNMEASURABLE_ROW) return undefined;
    return layoutContextOf(parent) === "other" ? "0px" : "auto";
  }
  return normalizeCssPx(text) ?? text;
}

/** An authored limit usable without a measurement: an absolute px length, or "none" (an unset max-*, context-free). */
const absolutePx = (text: string | undefined) => (text === undefined ? undefined : text.trim() === "none" ? "none" : normalizeCssPx(text));

/** One element's effective value for a logical Size field: the physical field its computed writing mode maps it to (unread: `authoredPx` for a limit, as above). */
export function effectiveLogicalSizeValue(nodeId: string, field: LogicalSizeField, measured: MeasuredStyles | null, parentId?: string, authoredPx?: () => string | undefined): string | undefined {
  const row = measured?.get(nodeId);
  if (row === UNMEASURABLE_ROW) return undefined;
  if (!row) return field === "inlineSize" || field === "blockSize" ? undefined : absolutePx(authoredPx?.());
  const mode = row["writing-mode"] ?? "";
  if (collapse(mode) === "") return undefined;
  return effectiveSizeValue(nodeId, physicalSizeFieldOf(field, mode), measured, parentId);
}

function isPhysicalSizeField(field: PhysicalSizeField | LogicalSizeField): field is PhysicalSizeField {
  return field === "width" || field === "height" || field === "minWidth" || field === "maxWidth" || field === "minHeight" || field === "maxHeight";
}

/** Every element's effective value folded into Shared / Mixed / Unknown (with the reason). `value` of a Shared result is display text ("160px", "none", "auto"). */
export function sharedSizeValue(
  ids: readonly string[],
  field: PhysicalSizeField | LogicalSizeField,
  measured: MeasuredStyles | null,
  parentIds: readonly (string | undefined)[],
  authoredPx?: (index: number) => string | undefined,
): SharedValue<string> {
  const read = (id: string, index: number) =>
    isPhysicalSizeField(field)
      ? effectiveSizeValue(id, field, measured, parentIds[index], authoredPx && (() => authoredPx(index)))
      : effectiveLogicalSizeValue(id, field, measured, parentIds[index], authoredPx && (() => authoredPx(index)));
  return foldEffectiveValues(ids.map(read));
}

/**
 * The value a bulk Size control shows, from the effective comparison and the authored records:
 * - effectively Shared and every element authors the same, winning value → that authored value
 *   (the author's own unit: 10rem stays 10rem);
 * - effectively Shared but authored differently (10rem / 160px), or the authored field is overridden
 *   on some element (a logical size wins over it) → the effective value as a hint (`hint`, e.g.
 *   "160px rendered" for a used size; the computed value for a limit),
 *   never a silent conversion of anyone's unit;
 * - otherwise the effective result itself (Mixed, or Unknown with its reason).
 */
export type BulkSizeDisplay<T> =
  | { kind: "authored"; value: T | undefined }
  | { kind: "effective"; shared: SharedValue<string> };

export function bulkSizeDisplay<T>(
  effective: SharedValue<string>,
  authored: { same: boolean; value: T | undefined; overridden: boolean },
  hint: (value: string) => string = (value) => value,
): BulkSizeDisplay<T> {
  if (effective.kind === "same" && authored.same && !authored.overridden) return { kind: "authored", value: authored.value };
  if (effective.kind === "same") return { kind: "effective", shared: { kind: "same-other", label: hint(effective.value) } };
  return { kind: "effective", shared: effective };
}

/** A Size result for a px-only number field (the bulk logical rows): a Shared px value as its number, any other Shared value as a hint. */
export function sharedPxField(shared: SharedValue<string>): SharedValue<number> {
  if (shared.kind !== "same") return shared;
  const value = pxFieldValue(shared.value);
  return value === undefined ? { kind: "same-other", label: shared.value } : { kind: "same", value };
}
