import { resolveSizeConstraintsStyle } from "@/features/canvas/utils/resolveSizeConstraintsStyle";
import type { EditorElementNode } from "@/features/editor/types/document";
import { getLayoutMode } from "@/features/editor/types/layout";
import { evaluateContextCapability } from "@/features/editor/rules/stylingContextPredicates";
import { normalizeCssPx, pxFieldValue, UNMEASURABLE_ROW, type MeasuredStyles } from "@/features/inspector/utils/effectiveCss";
import {
  contentSize,
  flexMainAxis,
  foldEffectiveValues,
  IDENTITY_MARK,
  layoutContextOf,
  PERCENT_MARK,
} from "@/features/inspector/utils/layoutEffectiveValues";
import {
  definiteInline,
  domParentIs,
  isContainingBlockForChildren,
  isOutOfFlow,
  isScrollContainer,
  minimumAuthored,
  SIZING_CONTEXT_PROPERTIES,
} from "@/features/inspector/utils/sizingContext";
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
 *
 * BC-17.7.D.1.1 (D1-QA-01; three-engine geometry probe,
 * BC-17.7.D.1.1-evidence/probes/): corrections to the limit rules above.
 * - A percentage limit resolves against its ACTUAL containing block: the
 *   parent only when the element is in flow, its DOM parent is the parent
 *   (no wrapper) and the parent lays its children out in block flow or as
 *   flex items. Under a display: contents or inline parent the reference
 *   is a further ancestor; out of flow it is a padding box; in a grid it
 *   is the grid area: identity with this element only (Unknown beside
 *   any other).
 * - It resolves to px only when that reference's inline size is DEFINITE
 *   (sizingContext.ts): in a shrink-to-fit, item-sized or orthogonal
 *   reference the percentage lays out differently from its px twin even
 *   at equal measured sizes, so it is compared by identity in the same
 *   parent (Unknown across parents). The Flow containment's computed
 *   min(100%, <max>) and 100% resolve the same way.
 * - An automatic minimum is 0 for a scroll container, out of flow, on a
 *   flex item's CROSS axis and in block flow without an aspect ratio. It
 *   is the content-based minimum (its own content: identity with this
 *   element, Unknown beside any other) on a flex item's main axis, for a
 *   grid item (whether its track has an auto minimum isn't readable) and
 *   for a non-replaced box with an aspect ratio. A wrapper or a
 *   display: contents parent hides the formatting context: identity.
 * - An intrinsic keyword limit (min-content, max-content, fit-content,
 *   stretch) resolves from this element's own content or context:
 *   identity with this element.
 * - An unrendered element's limit falls back only to what its compiled
 *   CSS would print (unrenderedLimitFallback): the Flow containment's
 *   min(100%, …) or 100% is context-dependent (no fallback), and a
 *   physical limit that a logical limit of the same kind could override
 *   (the writing mode isn't readable) has no fallback either.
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
export const SIZE_MEASURED_PROPERTIES: readonly string[] = [...new Set([...Object.values(CSS_PROPERTY), ...SIZING_CONTEXT_PROPERTIES, ...BOX])];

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

/** "N%", "Npx" or min()/max() of such terms (the containment's min(100%, 300px)) resolved against `basis` px; undefined for any other form. */
function resolvePercentTerms(text: string, basis: number): number | undefined {
  const term = (value: string): number | undefined => {
    const percent = /^(-?\d*\.?\d+)%$/.exec(value);
    if (percent) return (Number.parseFloat(percent[1]) / 100) * basis;
    const px = /^(-?\d*\.?\d+)px$/.exec(value);
    return px ? Number.parseFloat(px[1]) : undefined;
  };
  const single = term(text);
  if (single !== undefined) return single;
  const call = /^(min|max)\((.*)\)$/.exec(text);
  if (!call) return undefined;
  const values = call[2].split(",").map((part) => term(part.trim()));
  if (values.length === 0 || values.some((value) => value === undefined)) return undefined;
  const numbers = values.filter((value): value is number => value !== undefined);
  return call[1] === "min" ? Math.min(...numbers) : Math.max(...numbers);
}

function percentageLimit(text: string, axis: "width" | "height", nodeId: string, row: Readonly<Record<string, string>>, parentId: string | undefined, measured: MeasuredStyles): string | undefined {
  const parent = parentId ? measured.get(parentId) : undefined;
  if (!parentId || !parent || parent === UNMEASURABLE_ROW) return undefined;
  // The parent isn't the containing block (out of flow: a padding box; a grid area; a display: contents or inline
  // parent, or a wrapper element: a further ancestor): identity with this element only.
  if (isOutOfFlow(row) || !domParentIs(row, parentId) || !isContainingBlockForChildren(parent)) return `${text}${IDENTITY_MARK}${nodeId}`;
  const mode = parent["writing-mode"] ?? "";
  if (collapse(mode) === "") return undefined;
  const inlineAxis = isHorizontal(mode) ? "width" : "height";
  // Block axis (possibly indefinite) or an indefinite inline size (shrink-to-fit, item-sized, orthogonal: the
  // percentage lays out differently from its px twin): the same value in the same parent only.
  if (axis !== inlineAxis || !definiteInline(parent)) return `${text}${IDENTITY_MARK}${parentId}`;
  const basis = contentSize(parent, axis);
  if (basis === undefined) return undefined;
  const resolved = resolvePercentTerms(text, basis);
  if (resolved === undefined) return `${text}${IDENTITY_MARK}${parentId}`;
  return `${Math.round(resolved * 100) / 100}px${PERCENT_MARK}`;
}

const INTRINSIC_LIMITS = new Set(["min-content", "max-content", "fit-content", "-moz-fit-content", "-webkit-fit-content", "stretch", "-webkit-fill-available", "-moz-available"]);

/** Whether the box has a preferred aspect ratio (a ratio, or "auto <ratio>" — Canvas elements aren't replaced: media are framed). */
const hasPreferredRatio = (row: Readonly<Record<string, string>>) => {
  const ratio = collapse(row["aspect-ratio"] ?? "");
  return ratio !== "" && ratio !== "auto";
};

/**
 * An "auto" minimum: 0, or the content-based minimum (identity with this element), per the element's
 * formatting context. BC-17.7.D.1.2 (D11-QA-01), three-engine probe connected to this function
 * (e2e/sizing-automatic-minimum.spec.ts):
 * - out of flow: 0, except with a preferred aspect ratio — content-based in every engine (WebKit even as a
 *   scroll container), so content-based regardless of overflow;
 * - an in-flow scroll container (overflow other than visible / clip on either axis): 0 in every engine;
 * - a flex item: content-based on the main axis; on the cross axis 0, except with a preferred aspect ratio
 *   (content-based in every engine);
 * - a grid item: content-based (a zero-minimum track can't be told from computed tracks — Unknown);
 * - block flow: 0, except with a preferred aspect ratio (content-based).
 */
function automaticMinimum(axis: "width" | "height", nodeId: string, row: Readonly<Record<string, string>>, parentId: string | undefined, measured: MeasuredStyles): string | undefined {
  const contentBased = `auto${IDENTITY_MARK}${nodeId}`;
  const ratio = hasPreferredRatio(row);
  if (isOutOfFlow(row)) return ratio ? contentBased : "0px";
  if (isScrollContainer(row)) return "0px";
  const parent = parentId ? measured.get(parentId) : undefined;
  if (!parentId || !parent || parent === UNMEASURABLE_ROW) return undefined;
  if (!domParentIs(row, parentId) || collapse(parent.display ?? "") === "contents") return contentBased;
  const context = layoutContextOf(parent);
  if (context === "flex") {
    const main = flexMainAxis(parent);
    if (!main) return undefined;
    return main.axis === axis || ratio ? contentBased : "0px";
  }
  if (context === "grid") return contentBased;
  return ratio ? contentBased : "0px";
}

/**
 * D11-QA-01: a computed 0 minimum that may be an automatic minimum in disguise — Chromium and WebKit report
 * "auto" as "0px" on a box that isn't an in-flow flex or grid item. It matters only where the automatic
 * minimum isn't 0 (a preferred aspect ratio), and it is a real 0 when the document authors it.
 */
function maybeAutomaticZero(text: string, axis: "width" | "height", row: Readonly<Record<string, string>>, parentId: string | undefined, measured: MeasuredStyles): boolean {
  if (normalizeCssPx(text) !== "0px" || !hasPreferredRatio(row) || minimumAuthored(row, axis)) return false;
  if (isOutOfFlow(row)) return true;
  const parent = parentId ? measured.get(parentId) : undefined;
  if (!parent || parent === UNMEASURABLE_ROW || !domParentIs(row, parentId)) return true;
  return layoutContextOf(parent) === "other";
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
  if (field.startsWith("min") && (text === "auto" || maybeAutomaticZero(text, axis, row, parentId, measured))) return automaticMinimum(axis, nodeId, row, parentId, measured);
  if (INTRINSIC_LIMITS.has(text)) return `${text}${IDENTITY_MARK}${nodeId}`;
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

const PHYSICAL_STYLE_KEY = { minWidth: "minWidth", maxWidth: "maxWidth", minHeight: "minHeight", maxHeight: "maxHeight" } as const;
const SAME_KIND_LOGICAL = {
  min: ["minInlineSize", "minBlockSize"],
  max: ["maxInlineSize", "maxBlockSize"],
} as const;
/** In horizontal-tb: the logical limit that maps onto each physical one (and back). */
const LOGICAL_IN_HORIZONTAL = { minWidth: "minInlineSize", maxWidth: "maxInlineSize", minHeight: "minBlockSize", maxHeight: "maxBlockSize" } as const;
const PHYSICAL_IN_HORIZONTAL = { minInlineSize: "minWidth", maxInlineSize: "maxWidth", minBlockSize: "minHeight", maxBlockSize: "maxHeight" } as const;

const logicalPrinted = (node: EditorElementNode, parent: EditorElementNode | undefined) =>
  evaluateContextCapability("logicalSize", node, parent).status === "applicable";

/**
 * A limit as CSS text an unrendered element would print for a PHYSICAL field, when nothing can override it;
 * undefined otherwise. `horizontal`: the element's writing mode is known to be horizontal-tb (nothing in its
 * ancestry authors one — documentWritingModeIsDefault); otherwise any same-kind logical limit may map onto it.
 */
function physicalFallback(node: EditorElementNode, parent: EditorElementNode | undefined, field: "minWidth" | "maxWidth" | "minHeight" | "maxHeight", horizontal: boolean): string | undefined {
  const kind = field.startsWith("min") ? "min" : "max";
  if (logicalPrinted(node, parent)) {
    const overriding = horizontal ? [LOGICAL_IN_HORIZONTAL[field]] : SAME_KIND_LOGICAL[kind];
    if (overriding.some((logical) => node.logicalSize?.[logical] !== undefined)) return undefined;
  }
  const printed = resolveSizeConstraintsStyle(node, parent ? getLayoutMode(parent) : "flow")[PHYSICAL_STYLE_KEY[field]];
  const text = printed === undefined ? (kind === "max" ? "none" : undefined) : String(printed);
  return absolutePx(text);
}

/**
 * BC-10.3 rule 2, corrected in BC-17.7.D.1.1 (D1-QA-01): an UNRENDERED element's limit for comparison — only
 * an absolute px value or "none" that the compiled CSS would print and that nothing can override:
 * - a physical limit: the printed value (the Flow containment's 100% / min(100%, …) is context-dependent: no
 *   fallback), and none at all while a logical limit of the same kind is authored;
 * - a logical limit: its own value when authored and printed (logical sizes print after physical ones and
 *   aren't contained; not printed where logical sizing doesn't apply → no fallback), else the physical limit
 *   it maps onto when the writing mode is known (horizontal-tb), else the physical value only when both
 *   physical axes would print the same.
 * `horizontal`: nothing in the element's ancestry authors a writing mode (documentWritingModeIsDefault) —
 * only then is the physical ↔ logical mapping known without a measurement.
 * Width and height never fall back.
 */
export function unrenderedLimitFallback(node: EditorElementNode, parent: EditorElementNode | undefined, field: PhysicalSizeField | LogicalSizeField, horizontal = false): string | undefined {
  if (field === "width" || field === "height" || field === "inlineSize" || field === "blockSize") return undefined;
  if (isPhysicalSizeField(field)) return physicalFallback(node, parent, field, horizontal);
  if (!logicalPrinted(node, parent)) return undefined;
  const own = node.logicalSize?.[field];
  if (own !== undefined) return "keyword" in own ? undefined : absolutePx(`${own.value}${own.unit}`);
  if (horizontal) return physicalFallback(node, parent, PHYSICAL_IN_HORIZONTAL[field], true);
  const kind = field.startsWith("min") ? "min" : "max";
  const width = physicalFallback(node, parent, kind === "min" ? "minWidth" : "maxWidth", false);
  const height = physicalFallback(node, parent, kind === "min" ? "minHeight" : "maxHeight", false);
  return width !== undefined && width === height ? width : undefined;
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
