import type { GridAreas, TrackList, TrackSize } from "@/features/editor/types/gridTracks";
import type { FlexBasisKeyword, GapLength, SizeLength } from "@/features/editor/types/sizing";

/**
 * Flow-mode container arrangement (Checkpoint 3.5) — the counterpart to
 * Free mode's positioning model (types/layout.ts). "block" is this app's
 * predictable-vertical-stacking mode: implemented as a flex column under
 * the hood (see resolveFlowLayoutStyle) rather than literal CSS
 * display:block, since this app's leaf elements (button, image) are
 * inline-level by default and would sit side-by-side/wrap under real
 * block formatting instead of stacking — "vertical stacking" is the
 * actual, explicit requirement, not the literal display value.
 *
 * BC-17.7.A (owner decision OD-2): "normal" is the new Normal Flow mode —
 * genuine CSS block flow (floats, clear, text wrap, multi-column). It is
 * modeled and persisted from format 4.3 but NOT offered in the Inspector or
 * functionally implemented until BC-17.7.F; existing "block" containers keep
 * their flex-column meaning and are never converted.
 */
export type FlowDisplayMode = "block" | "flex" | "grid" | "normal";
export const FLOW_DISPLAY_MODES: readonly FlowDisplayMode[] = ["block", "flex", "grid", "normal"];

export type FlexDirection = "row" | "column";
export type FlexWrap = "nowrap" | "wrap";
export type JustifyContent = "start" | "center" | "end" | "space-between" | "space-around" | "space-evenly";
export type AlignItems = "start" | "center" | "end" | "stretch";
export type AlignContent = "start" | "center" | "end" | "space-between" | "space-around" | "stretch";

/**
 * A row/column gap: a legacy px number (format ≤ 4.2 and today's Inspector)
 * or, from format 4.3, a typed length (px % rem em vw vh dv*… ≥ 0). Non-px
 * lengths are persisted but not rendered or authorable until BC-17.7.C.
 */
export type GapValue = number | GapLength;

export interface FlexContainerSettings {
  direction: FlexDirection;
  wrap: FlexWrap;
  justifyContent: JustifyContent;
  alignItems: AlignItems;
  alignContent?: AlignContent;
  rowGap: GapValue;
  columnGap: GapValue;
}

/** Only equal-fraction presets this checkpoint (rendered as repeat(n, minmax(0, 1fr))) — no custom track editor, per the task's own scope boundary. */
export type GridTrackPreset = 1 | 2 | 3 | 4;

export type GridItemAlignment = "start" | "center" | "end" | "stretch";

export interface GridContainerSettings {
  /** The equal-column preset; an authored template.columns takes precedence over it (BC-17.7.C). */
  columns: GridTrackPreset;
  rows: "auto" | GridTrackPreset;
  rowGap: GapValue;
  columnGap: GapValue;
  /*
   * BC-17.7.A (format 4.3) — advanced Grid, persisted and validated
   * (schemas/gridSchemas.ts); rendered and authored from BC-17.7.C.
   */
  template?: { columns?: TrackList; rows?: TrackList };
  areas?: GridAreas;
  autoFlow?: { direction: "row" | "column"; dense?: true };
  autoRows?: TrackSize[];
  autoColumns?: TrackSize[];
  justifyItems?: GridItemAlignment;
  alignItems?: GridItemAlignment;
  justifyContent?: JustifyContent;
  alignContent?: AlignContent;
  /** Subgrid per axis: that axis takes its tracks from the parent grid (no template for it). */
  subgrid?: { columns?: true; rows?: true };
}

export interface FlowLayoutSettings {
  display: FlowDisplayMode;
  /** Retained even while display isn't "flex", so switching Flex -> Grid -> Flex never discards prior Flex configuration. */
  flex?: FlexContainerSettings;
  /** Retained even while display isn't "grid" — same reasoning as flex. */
  grid?: GridContainerSettings;
}

/** Legacy px number | "auto" (≤ 4.2), or from 4.3 a typed length or a basis keyword (rendered from BC-17.7.C). */
export type FlexBasis = number | "auto" | SizeLength | { keyword: FlexBasisKeyword };
export type AlignSelf = "auto" | "start" | "center" | "end" | "stretch";

export interface FlexChildSettings {
  grow: number;
  shrink: number;
  basis: FlexBasis;
  alignSelf: AlignSelf;
  /** BC-17.7.A: CSS order (integer, ±1000); rendered from BC-17.7.C. */
  order?: number;
}

export interface GridChildSettings {
  columnStart: number | "auto";
  columnSpan: number;
  rowStart: number | "auto";
  rowSpan: number;
  /*
   * BC-17.7.A (format 4.3), rendered from BC-17.7.C. One owner per edge:
   * an explicit end line requires the neutral span 1 (span 1 = no explicit
   * span), and a named area requires automatic start, span 1 and no end
   * lines (grid-area then places the item) — enforced by the schema.
   */
  columnEnd?: number;
  rowEnd?: number;
  area?: string;
  justifySelf?: "auto" | GridItemAlignment;
  alignSelf?: "auto" | GridItemAlignment;
  order?: number;
}

export const DEFAULT_FLEX_SETTINGS: FlexContainerSettings = {
  direction: "row",
  wrap: "nowrap",
  justifyContent: "start",
  alignItems: "stretch",
  rowGap: 0,
  columnGap: 0,
};

export const DEFAULT_GRID_SETTINGS: GridContainerSettings = {
  columns: 2,
  rows: "auto",
  rowGap: 16,
  columnGap: 16,
};

const DEFAULT_FLOW_LAYOUT: FlowLayoutSettings = { display: "block" };

export const DEFAULT_FLEX_CHILD_SETTINGS: FlexChildSettings = {
  grow: 0,
  shrink: 1,
  basis: "auto",
  alignSelf: "auto",
};

export const DEFAULT_GRID_CHILD_SETTINGS: GridChildSettings = {
  columnStart: "auto",
  columnSpan: 1,
  rowStart: "auto",
  rowSpan: 1,
};

/**
 * A node with no flowLayout at all is "legacy" (predates Checkpoint
 * 3.5) — see resolveFlowLayoutStyle, which renders those via the
 * original hardcoded classes rather than this default. This getter is
 * for nodes that *do* have a flowLayout (even a partial one, e.g. only
 * `{ display: "flex" }`), filling in safe defaults for whichever
 * sub-settings weren't set yet.
 */
export function getFlowLayoutSettings(node: { flowLayout?: FlowLayoutSettings }): FlowLayoutSettings {
  return node.flowLayout ?? DEFAULT_FLOW_LAYOUT;
}

export function getFlexContainerSettings(node: { flowLayout?: FlowLayoutSettings }): FlexContainerSettings {
  return node.flowLayout?.flex ?? DEFAULT_FLEX_SETTINGS;
}

export function getGridContainerSettings(node: { flowLayout?: FlowLayoutSettings }): GridContainerSettings {
  return node.flowLayout?.grid ?? DEFAULT_GRID_SETTINGS;
}

export function getFlexChildSettings(node: { flexChild?: FlexChildSettings }): FlexChildSettings {
  return node.flexChild ?? DEFAULT_FLEX_CHILD_SETTINGS;
}

export function getGridChildSettings(node: { gridChild?: GridChildSettings }): GridChildSettings {
  return node.gridChild ?? DEFAULT_GRID_CHILD_SETTINGS;
}

/**
 * BC-17.7.C — a Grid container's own item alignment, as its children's
 * style context needs it (justify-items / align-items decide whether an
 * unresized grid item keeps its 100% track fill). Undefined when the
 * container is not a Flow Grid or sets neither (the stretch default).
 */
export interface ParentGridItemAlignment {
  justify?: GridItemAlignment;
  align?: GridItemAlignment;
}

export function parentGridItemAlignmentOf(parent: {
  layoutMode?: "flow" | "free";
  flowLayout?: FlowLayoutSettings;
}): ParentGridItemAlignment | undefined {
  if (parent.layoutMode === "free" || parent.flowLayout?.display !== "grid") return undefined;
  const grid = parent.flowLayout.grid;
  if (!grid?.justifyItems && !grid?.alignItems) return undefined;
  return {
    ...(grid.justifyItems ? { justify: grid.justifyItems } : {}),
    ...(grid.alignItems ? { align: grid.alignItems } : {}),
  };
}

/** A stable key of a ParentGridItemAlignment for the incremental compiler's cache keys ("" for none). */
export function parentGridItemAlignmentKey(alignment: ParentGridItemAlignment | undefined): string {
  return alignment ? `${alignment.justify ?? ""}/${alignment.align ?? ""}` : "";
}
