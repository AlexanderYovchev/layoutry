import { flowGeometryOf } from "@/features/editor/utils/flowGeometry";
import { isLengthSize } from "@/features/editor/types/sizing";
import { getFlexChildSettings, getGridChildSettings } from "@/features/editor/types/flowLayout";
import type { FlexBasis, FlowDisplayMode, GridChildSettings, ParentGridItemAlignment } from "@/features/editor/types/flowLayout";
import { sizeLengthCss } from "@/features/canvas/utils/gridTrackCss";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { CSSProperties } from "react";

const ALIGN_SELF_CSS: Record<string, CSSProperties["alignSelf"]> = {
  auto: "auto",
  start: "flex-start",
  center: "center",
  end: "flex-end",
  stretch: "stretch",
};

/** BC-17.7.C: every flex-basis form prints (a legacy px number and "auto" exactly as before). */
function flexBasisCss(basis: FlexBasis): CSSProperties["flexBasis"] {
  if (basis === "auto" || typeof basis === "number") return basis;
  return "keyword" in basis ? basis.keyword : sizeLengthCss(basis);
}

/**
 * One grid axis's placement (BC-17.7.C). Without an end line it prints the
 * Checkpoint 3.5 forms unchanged (`span N` / `S / span N`); an end line
 * owns the end edge (span is 1 beside it — A1-2) and prints `S / E`, with
 * `auto` for an automatic start.
 */
function gridAxisCss(start: number | "auto", span: number, end: number | undefined): string {
  if (end !== undefined) return `${start} / ${end}`;
  return start === "auto" ? `span ${span}` : `${start} / span ${span}`;
}

/**
 * Whether an unresized grid item keeps its 100% track fill on one axis: only
 * while it stretches there (its own justify-self/align-self, else its
 * parent's justify-items/align-items, default stretch). An aligned item
 * sizes to its content instead, capped at the track (max 100%) so it still
 * never escapes it.
 */
function stretchesOnAxis(own: GridChildSettings["justifySelf"], inherited: ParentGridItemAlignment["justify"]): boolean {
  const effective = own && own !== "auto" ? own : (inherited ?? "stretch");
  return effective === "stretch";
}

/**
 * A node's own flex-item or grid-item CSS (Checkpoint 3.5) — the
 * sibling of resolveFlowLayoutStyle (which governs a container's
 * arrangement of its children), this governs how one child participates
 * in that arrangement. Returns undefined whenever the immediate parent
 * isn't actually Flex/Grid (a Block or Free parent has no such
 * placement concept), regardless of whether the node happens to carry
 * retained flexChild/gridChild settings from a previous Flex/Grid
 * configuration.
 *
 * `wasManuallyResized` (Checkpoint 1.15.6.1, "Resize Semantics") is
 * true once a node has been dragged via a resize handle at least once
 * (a px Flow size exists — flowGeometryOf(node) — see resizeNode/resizeElement) — the
 * signal this resolver uses to tell "the user set an explicit size for
 * this child" apart from "this child has never been touched, use the
 * container's own default child-fill behavior." Before this flag
 * existed, both branches below silently discarded that authored size on
 * every render: Flex reset flexShrink back to the container's default
 * (1) and Grid unconditionally forced width/height to 100% of the
 * track, so a user dragging a Flex/Grid child narrower or shorter than
 * its siblings/track would watch the drag "snap back" or "fight" the
 * pointer the instant flex-shrink or the 100% grid-fill kicked back in
 * (see this checkpoint's own report, section C — the actual root cause
 * of the reported Nav > Button resize bug once Nav's Content Layout is
 * set to Flex, the realistic navbar configuration). A manual resize is
 * only ever treated as authored intent when the user hasn't ALSO
 * explicitly configured that same axis's flex-shrink via the Flex Child
 * Inspector (flexChild.shrink !== undefined) — an explicit Inspector
 * value always wins, exactly like resolveSizeConstraintsStyle already
 * wins over this resolver's own min-width/min-height:0 default (see
 * that resolver's own doc comment).
 */
export function resolveFlexOrGridChildStyle(
  node: EditorElementNode,
  parentFlowDisplay: FlowDisplayMode,
  /** BC-17.7.C: the parent Grid's item alignment (absent = stretch). */
  parentGridItems?: ParentGridItemAlignment,
): CSSProperties | undefined {
  // BC-17.7.D: the px pair (legacy) counts on both axes; a typed size counts
  // per authored axis, and keeps flex-shrink:0 only while an axis holds a
  // length (matching typedFlowSizeStyle).
  const legacyPair = flowGeometryOf(node) !== undefined;
  const widthAuthored = legacyPair || node.size?.width !== undefined;
  const heightAuthored = legacyPair || node.size?.height !== undefined;
  const explicitLength = legacyPair || isLengthSize(node.size?.width) || isLengthSize(node.size?.height);

  if (parentFlowDisplay === "flex") {
    const flex = getFlexChildSettings(node);
    const hasExplicitShrink = node.flexChild?.shrink !== undefined;
    const style: CSSProperties = {
      flexGrow: flex.grow,
      // A resized child keeps flex-shrink:0 (matching elementDimensionsStyle's
      // own flexShrink:0 for the same node) unless the user has explicitly
      // authored a shrink factor of their own — see this function's own
      // doc comment.
      flexShrink: explicitLength && !hasExplicitShrink ? 0 : flex.shrink,
      // BC-17.7.C: legacy px/auto as before, plus a typed length or an intrinsic keyword.
      flexBasis: flexBasisCss(flex.basis),
      alignSelf: ALIGN_SELF_CSS[flex.alignSelf],
      // Flex items default to min-width/min-height: auto, which refuses
      // to shrink below the item's own content size (e.g. a button's
      // text) no matter what flexShrink says — the classic flexbox
      // overflow trap. Forcing both to 0 is what actually lets
      // flexShrink shrink a child past its content size, which the
      // containment guarantee requires whenever the container itself
      // gets resized smaller than its children's combined natural size.
      minWidth: 0,
      minHeight: 0,
    };
    // BC-17.7.C: visual order only — the Structure panel and the document
    // tree keep source order (and so do keyboard and reading order).
    if (flex.order !== undefined) style.order = flex.order;
    return style;
  }

  if (parentFlowDisplay === "grid") {
    const grid = getGridChildSettings(node);
    const style: CSSProperties = {};
    // BC-17.7.C: a named area places the item on all four edges (A1-2:
    // within one group it is the only placement owner).
    if (grid.area !== undefined) style.gridArea = grid.area;
    else {
      style.gridColumn = gridAxisCss(grid.columnStart, grid.columnSpan, grid.columnEnd);
      style.gridRow = gridAxisCss(grid.rowStart, grid.rowSpan, grid.rowEnd);
    }
    // Same min-width/min-height:0 reasoning as the Flex branch above —
    // but verified live in a real browser (Checkpoint 3.5 containment
    // pass) that it's not sufficient by itself for a grid item: an
    // element like a <button> keeps shrink-to-fit sizing to its own
    // content instead of filling its track (grid's default
    // justify-items/align-items: normal does not resolve to stretch for
    // it the way it does for a plain block box), so the track shrinks
    // correctly but the item still overflows past it. Forcing
    // width/height to 100% is what actually makes the item fill its
    // (already-correctly-sized) track rather than its own content size —
    // this is the one containment guarantee this checkpoint could not
    // have caught without live-browser verification, since jsdom has no
    // real grid track-sizing algorithm. Only the *default* (never
    // resized) case forces 100% — once a user has explicitly resized
    // this grid child, that authored size wins instead (Checkpoint
    // 1.15.6.1 — see this function's own doc comment).
    style.minWidth = 0;
    style.minHeight = 0;
    // BC-17.7.C: an aligned (non-stretch) axis drops the fill so
    // justify/align can position the item; max 100% keeps it contained.
    // BC-17.7.D: per axis — an authored axis keeps its own size.
    if (!widthAuthored) {
      if (stretchesOnAxis(grid.justifySelf, parentGridItems?.justify)) style.width = "100%";
      else style.maxWidth = "100%";
    }
    if (!heightAuthored) {
      if (stretchesOnAxis(grid.alignSelf, parentGridItems?.align)) style.height = "100%";
      else style.maxHeight = "100%";
    }
    if (grid.justifySelf !== undefined) style.justifySelf = grid.justifySelf;
    if (grid.alignSelf !== undefined) style.alignSelf = grid.alignSelf;
    if (grid.order !== undefined) style.order = grid.order;
    return style;
  }

  return undefined;
}
