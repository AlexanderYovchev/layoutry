import type { EditorElementNode } from "@/features/editor/types/document";
import { getFlowLayoutSettings, getGridContainerSettings, type GridContainerSettings } from "@/features/editor/types/flowLayout";
import type { InflexibleBreadth, TrackList, TrackSize } from "@/features/editor/types/gridTracks";
import { getLayoutMode } from "@/features/editor/types/layout";
import { normalizeCssPx, resolveSharedEffective, UNMEASURABLE_ROW, type MeasuredStyles } from "@/features/inspector/utils/effectiveCss";
import type { SharedValue } from "@/features/inspector/types/sharedValue";

/*
 * BC-17.7.C.1 (C-QA-01) — the EFFECTIVE value of every Flexbox/Grid
 * container and item property for multi-selection Shared / Mixed /
 * Unknown, on the established effective-value architecture (effectiveCss +
 * useRenderedStyles, BC-10.3 / BC-17.5.1 O11 / BC-17.7.B.1): what each
 * selected element's rendered Canvas element computes, read once per
 * element (one getComputedStyle for every property below), normalized per
 * field, then compared.
 *
 * - Units and context are the browser's: 16px and 1rem both compute to
 *   16px (Shared); 1em under different font sizes computes to different px
 *   (Mixed). A percentage gap stays a percentage in the computed value, so
 *   it is resolved against the container's content box — the box CSS Box
 *   Alignment §8 resolves it against for layout.
 * - Defaults: "normal" is compared as the alignment it behaves as in that
 *   layout (Grid: stretch; Flex: start for justify-content, stretch for the
 *   cross axis); flex-start / flex-end as start / end (the model has no
 *   reversed directions). A self alignment of "auto" is its parent's items
 *   alignment (the parent is measured in the same pass).
 * - Grid tracks: the RESOLVED track geometry (the browser's used track
 *   sizes, px) is reported separately from the AUTHORED track structure
 *   (the sizing functions, entry ids ignored, a fixed repeat() expanded):
 *   two different structures can resolve to the same tracks and the same
 *   structure to different tracks (containers of different widths).
 * - Unknown only when an element can't be read (not rendered, an
 *   unmeasurable styling state or pseudo-element) or a value can't be
 *   resolved (a percentage against a box that can't be read). Never an
 *   authored value in place of a measurement.
 * Display only: nothing measured is written.
 */

export type LayoutField =
  | "display"
  | "flexDirection"
  | "flexWrap"
  | "justifyContent"
  | "alignItems"
  | "alignContent"
  | "justifyItems"
  | "rowGap"
  | "columnGap"
  | "columnTracks"
  | "rowTracks"
  | "areas"
  | "autoFlow"
  | "autoRows"
  | "autoColumns"
  | "columnStart"
  | "columnEnd"
  | "rowStart"
  | "rowEnd"
  | "justifySelf"
  | "alignSelf"
  | "order"
  | "flexGrow"
  | "flexShrink"
  | "flexBasis";

const FIELD_PROPERTY: Readonly<Record<LayoutField, string>> = {
  display: "display",
  flexDirection: "flex-direction",
  flexWrap: "flex-wrap",
  justifyContent: "justify-content",
  alignItems: "align-items",
  alignContent: "align-content",
  justifyItems: "justify-items",
  rowGap: "row-gap",
  columnGap: "column-gap",
  columnTracks: "grid-template-columns",
  rowTracks: "grid-template-rows",
  areas: "grid-template-areas",
  autoFlow: "grid-auto-flow",
  autoRows: "grid-auto-rows",
  autoColumns: "grid-auto-columns",
  columnStart: "grid-column-start",
  columnEnd: "grid-column-end",
  rowStart: "grid-row-start",
  rowEnd: "grid-row-end",
  justifySelf: "justify-self",
  alignSelf: "align-self",
  order: "order",
  flexGrow: "flex-grow",
  flexShrink: "flex-shrink",
  flexBasis: "flex-basis",
};

/** The box properties a percentage is resolved against (content box = border box − padding − border under border-box). */
const BOX_PROPERTIES = [
  "box-sizing",
  "width",
  "height",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "border-top-width",
  "border-right-width",
  "border-bottom-width",
  "border-left-width",
] as const;

/** Every computed property a layout reading uses: one getComputedStyle per element reads them all. */
export const LAYOUT_MEASURED_PROPERTIES: readonly string[] = [...new Set([...Object.values(FIELD_PROPERTY), ...BOX_PROPERTIES])];

const collapse = (text: string) => text.trim().replace(/\s+/g, " ");

/** Every px number in a value at 2 decimals ("100.004px 200px" → "100px 200px"). */
function normalizePxTokens(text: string): string {
  return collapse(text).replace(/-?\d*\.?\d+px/g, (match) => normalizeCssPx(match) ?? match);
}

function px(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const match = /^(-?\d*\.?\d+)px$/.exec(value.trim());
  return match ? Number.parseFloat(match[1]) : undefined;
}

/** The content-box width or height of a measured element, px; undefined when its box can't be read. */
function contentSize(row: Readonly<Record<string, string>>, axis: "width" | "height"): number | undefined {
  const size = px(row[axis]);
  if (size === undefined) return undefined;
  const sides = axis === "width" ? (["left", "right"] as const) : (["top", "bottom"] as const);
  if (row["box-sizing"]?.trim() !== "border-box") return size;
  let inner = size;
  for (const side of sides) {
    const padding = px(row[`padding-${side}`]);
    const border = px(row[`border-${side}-width`]);
    if (padding === undefined || border === undefined) return undefined;
    inner -= padding + border;
  }
  return Math.max(0, inner);
}

const round2 = (value: number) => `${Math.round(value * 100) / 100}px`;

/** A length that may be a percentage of `basis` (px), as px text; undefined when it can't be resolved. */
function resolvedLength(value: string, basis: number | undefined): string | undefined {
  const text = collapse(value);
  const percent = /^(-?\d*\.?\d+)%$/.exec(text);
  if (percent) return basis === undefined ? undefined : round2((Number.parseFloat(percent[1]) / 100) * basis);
  return normalizeCssPx(text) ?? text.toLowerCase();
}

type LayoutContext = "flex" | "grid" | "other";

function layoutContextOf(row: Readonly<Record<string, string>> | undefined): LayoutContext {
  const display = row?.display?.trim();
  if (display === "flex" || display === "inline-flex") return "flex";
  if (display === "grid" || display === "inline-grid") return "grid";
  return "other";
}

/** An alignment keyword as the alignment it behaves as in its layout (see the file comment). */
function alignmentOf(value: string, context: LayoutContext, property: "justifyContent" | "alignItems" | "alignContent" | "justifyItems"): string {
  const text = collapse(value).toLowerCase();
  if (text === "flex-start") return "start";
  if (text === "flex-end") return "end";
  if (text === "normal" || text === "legacy" || text.startsWith("legacy ")) {
    if (context === "flex" && property === "justifyContent") return "start";
    return "stretch";
  }
  return text;
}

/** A grid line placement in one form: "span 1" and "auto" both mean one automatic track. */
function placementOf(value: string): string {
  const text = collapse(value).toLowerCase();
  return text === "span 1" ? "auto" : text;
}

/** "dense" alone is "row dense". */
function autoFlowOf(value: string): string {
  const tokens = collapse(value).toLowerCase().split(" ");
  const direction = tokens.includes("column") ? "column" : "row";
  return tokens.includes("dense") ? `${direction} dense` : direction;
}

/** Named areas: each row string with single spaces between cells. */
function areasOf(value: string): string {
  const text = collapse(value);
  if (text === "none") return "none";
  const rows = text.match(/"[^"]*"/g);
  return rows ? rows.map((row) => `"${collapse(row.slice(1, -1))}"`).join(" ") : text;
}

/**
 * One element's effective value of `field`, normalized; undefined when it
 * can't be read (Unknown). `parentId` is the element's parent (needed for
 * "auto" self alignment and a percentage flex basis); `measured` comes
 * from useRenderedStyles with LAYOUT_MEASURED_PROPERTIES over the
 * elements and their parents.
 */
export function effectiveLayoutValue(nodeId: string, field: LayoutField, measured: MeasuredStyles | null, parentId?: string): string | undefined {
  const row = measured?.get(nodeId);
  if (!row || row === UNMEASURABLE_ROW) return undefined;
  const raw = row[FIELD_PROPERTY[field]];
  if (raw === undefined || raw.trim() === "") return undefined;
  const context = layoutContextOf(row);
  switch (field) {
    case "justifyContent":
    case "alignItems":
    case "alignContent":
    case "justifyItems":
      return alignmentOf(raw, context, field);
    case "rowGap":
    case "columnGap": {
      const text = collapse(raw).toLowerCase();
      if (text === "normal") return "0px";
      return resolvedLength(text, contentSize(row, field === "rowGap" ? "height" : "width"));
    }
    case "columnTracks":
    case "rowTracks":
    case "autoRows":
    case "autoColumns":
      return normalizePxTokens(raw).toLowerCase();
    case "areas":
      return areasOf(raw);
    case "autoFlow":
      return autoFlowOf(raw);
    case "columnStart":
    case "columnEnd":
    case "rowStart":
    case "rowEnd":
      return placementOf(raw);
    case "justifySelf":
    case "alignSelf": {
      const text = collapse(raw).toLowerCase();
      if (text !== "auto" && text !== "normal") return alignmentOf(text, layoutContextOf(parentId ? measured?.get(parentId) : undefined), "alignItems");
      // auto: the parent's items alignment (normal on the item itself behaves as stretch).
      if (text === "normal") return "stretch";
      if (!parentId) return undefined;
      return effectiveLayoutValue(parentId, field === "justifySelf" ? "justifyItems" : "alignItems", measured);
    }
    case "order":
    case "flexGrow":
    case "flexShrink": {
      const number = Number(raw.trim());
      return Number.isFinite(number) ? String(number) : collapse(raw);
    }
    case "flexBasis": {
      const parent = parentId ? measured?.get(parentId) : undefined;
      const column = parent?.["flex-direction"]?.trim().startsWith("column") === true;
      const basis = parent && parent !== UNMEASURABLE_ROW ? contentSize(parent, column ? "height" : "width") : undefined;
      return resolvedLength(raw, basis);
    }
    case "display":
    case "flexDirection":
    case "flexWrap":
      return collapse(raw).toLowerCase();
  }
}

/** Every element's effective value folded into Shared / Mixed / Unknown (BC-10.3 rule: any two known different values → Mixed). */
export function sharedLayoutValue(ids: readonly string[], field: LayoutField, measured: MeasuredStyles | null, parentIds?: readonly (string | undefined)[]): SharedValue<string> {
  return resolveSharedEffective(
    ids.map((id, index) => effectiveLayoutValue(id, field, measured, parentIds?.[index])),
    (value) => value,
  );
}

/** Whether no two READABLE elements differ on any of `fields` (unreadable ones don't count as a difference). */
export function noKnownDifference(ids: readonly string[], fields: readonly LayoutField[], measured: MeasuredStyles | null, parentIds?: readonly (string | undefined)[]): boolean {
  return fields.every((field) => sharedLayoutValue(ids, field, measured, parentIds).kind !== "mixed");
}

// --- Authored track structure (ids ignored) ---------------------------------

function breadthToken(breadth: InflexibleBreadth | { kind: "fr"; fr: number }): string {
  if (breadth.kind === "keyword") return breadth.keyword;
  return breadth.kind;
}

/** A track's sizing function without its numbers: length / fr / auto / minmax(length, fr) / fit-content. */
function sizeToken(size: TrackSize): string {
  if (size.kind === "keyword") return size.keyword;
  if (size.kind === "minmax") return `minmax(${breadthToken(size.min)}, ${breadthToken(size.max)})`;
  return size.kind;
}

/**
 * The AUTHORED structure of one axis: one token per track (fixed repeat()
 * groups expanded, a preset count as the repeat(n, minmax(0, 1fr)) it
 * prints), an auto-fill/auto-fit group kept as a group (the browser decides
 * its count); entry ids and the numbers inside sizes are not part of the
 * structure (those are geometry, compared on the resolved tracks).
 */
export function trackStructure(grid: GridContainerSettings, axis: "columns" | "rows"): string {
  const list: TrackList | undefined = grid.template?.[axis];
  if (grid.subgrid?.[axis]) return "subgrid";
  if (!list) {
    const preset = grid[axis];
    return preset === "auto" ? "auto" : Array.from({ length: preset }, () => "minmax(length, fr)").join(" ");
  }
  const tokens: string[] = [];
  for (const entry of list) {
    if (entry.kind === "track") tokens.push(sizeToken(entry.size));
    else if (typeof entry.count === "number") for (let index = 0; index < entry.count; index++) tokens.push(...entry.tracks.map(sizeToken));
    else tokens.push(`repeat(${entry.count}, ${entry.tracks.map(sizeToken).join(" ")})`);
  }
  return tokens.join(" ");
}

/** Whether `node`'s parent makes its subgrid axes active (the compiler's own rule: a Flow Grid parent). */
export function effectiveSubgrid(node: EditorElementNode, parent: EditorElementNode | undefined): string {
  const subgrid = getGridContainerSettings(node).subgrid;
  const active = parent !== undefined && getLayoutMode(parent) !== "free" && getFlowLayoutSettings(parent).display === "grid";
  if (!active || !subgrid) return "none";
  return [subgrid.columns ? "columns" : "", subgrid.rows ? "rows" : ""].filter(Boolean).join(" ") || "none";
}

/** Folds plain (always readable) values: Shared when all equal, otherwise Mixed. */
export function sharedStructural(values: readonly string[]): SharedValue<string> {
  return resolveSharedEffective(values, (value) => value);
}
