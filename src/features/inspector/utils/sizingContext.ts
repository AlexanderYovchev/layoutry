import type { EditorElementNode } from "@/features/editor/types/document";
import { evaluateContextCapability } from "@/features/editor/rules/stylingContextPredicates";
import { getLayoutMode } from "@/features/editor/types/layout";
import { getSizeConstraints } from "@/features/editor/types/sizeConstraints";
import { isSizeLength, type AnySizeValue } from "@/features/editor/types/sizing";
import { UNMEASURABLE_ROW, type MeasuredStyles } from "@/features/inspector/utils/effectiveCss";

/*
 * BC-17.7.D.1.1 (D1-QA-01 / D1-QA-04) — the sizing CONTEXT of a measured
 * element, for comparing percentages by effective value.
 *
 * A measured px size doesn't establish CSS definiteness. Three-engine
 * geometry probe (docs/reports/BC-17.7.D.1.1-evidence/probes/): a
 * percentage gap or min/max limit lays out exactly like its px twin (the
 * percentage resolved against the final reference box) when the reference
 * box's inline size is DEFINITE, i.e. it doesn't depend on its content:
 * - a fixed length (px, rem, em, viewport units), in any context;
 * - a percentage, auto or stretch on an in-flow, non-floated, block-level
 *   box whose DOM parent is its document parent, which is a block
 *   container in the same writing-mode orientation with a definite inline
 *   size itself (recursively up to the page sheet, which is definite).
 * It does NOT (DIFFERENT layouts in every engine) in a shrink-to-fit
 * context (fit-content / min / max-content, inline-block / inline-flex /
 * inline-grid, float, absolute), as a flex or grid item, or in an
 * orthogonal flow. A flex item sized by flex: 1 1 0 happened to match in
 * the probe, but item sizing isn't established in general, so every item
 * counts as indefinite unless its own inline size is a fixed length.
 *
 * The result is written onto each measured row (DEFINITE_INLINE_KEY) by
 * annotateSizingContext, from the authored document and the computed
 * rows of the element and its ancestors (one getComputedStyle each, in the
 * same shared pass), so the pure comparison functions stay pure.
 */

/** The row key useRenderedStyles writes the element's DOM parent node id under ("" when a wrapper element sits between them). */
export const DOM_PARENT_KEY = "@dom-parent";
/** The row key annotateSizingContext writes: "true" when the element's own inline size is definite. */
export const DEFINITE_INLINE_KEY = "@definite-inline";

/**
 * BC-17.7.D.1.2 (D11-QA-01): the row key annotateSizingContext writes — the physical axes ("width", "height",
 * space-separated) on which the element's Default styling authors a minimum other than auto (min-width /
 * min-height, or min-inline-size / min-block-size where logical sizing applies, mapped by the element's computed
 * writing mode). Chromium and WebKit report an automatic minimum as "0px" on a box that isn't a flex or grid
 * item, so a computed 0 there is a real 0 only when it is authored (three-engine probe).
 */
export const MIN_AUTHORED_KEY = "@min-authored";

/** The computed properties the sizing context reads (merged into every Size / Layout measurement). */
export const SIZING_CONTEXT_PROPERTIES: readonly string[] = ["display", "position", "float", "writing-mode", "overflow-x", "overflow-y", "aspect-ratio", "flex-direction"];

type Row = Readonly<Record<string, string>>;

const word = (row: Row | undefined, key: string) => (row?.[key] ?? "").trim().toLowerCase();
export const isHorizontalMode = (mode: string) => mode.trim().toLowerCase().startsWith("horizontal");

/** Displays whose box lays out its in-flow children in block flow (a percentage there resolves against its content box). */
const BLOCK_CONTAINERS = new Set(["block", "flow-root", "list-item", "inline-block", "flow-root list-item", "block flow", "block flow-root", "inline flow-root"]);
/** Block-level displays that stretch to their container's inline size when their own inline size is auto. */
const STRETCHING = new Set(["block", "flow-root", "list-item", "flex", "grid", "flow-root list-item", "block flow", "block flow-root", "block flex", "block grid"]);

/** Whether `row`'s box lays its in-flow children out in block flow or as a flex container (their containing block is its content box). */
export function isContainingBlockForChildren(row: Row | undefined): boolean {
  const display = word(row, "display");
  return BLOCK_CONTAINERS.has(display) || display === "flex" || display === "inline-flex";
}

/** Whether the element is a scroll container (overflow other than visible / clip on either axis): its automatic minimum size is 0. */
export function isScrollContainer(row: Row | undefined): boolean {
  return ["overflow-x", "overflow-y"].some((key) => {
    const value = word(row, key);
    return value !== "" && value !== "visible" && value !== "clip";
  });
}

/** Whether the element is out of flow (absolute / fixed): neither a flex/grid item nor sized by its parent's content box. */
export const isOutOfFlow = (row: Row | undefined) => {
  const position = word(row, "position");
  return position === "absolute" || position === "fixed";
};

/** Whether the element's DOM parent is its document parent (no wrapper element in between). */
export const domParentIs = (row: Row | undefined, parentId: string | undefined) => parentId !== undefined && row?.[DOM_PARENT_KEY] === parentId;

/** The authored value that sizes `node`'s inline axis (the logical inline size where it applies and is set, else the physical twin). */
function authoredInlineSize(node: EditorElementNode, parent: EditorElementNode | undefined, horizontal: boolean): AnySizeValue | undefined {
  const logical = evaluateContextCapability("logicalSize", node, parent).status === "applicable" ? node.logicalSize?.inlineSize : undefined;
  if (logical !== undefined) {
    if ("keyword" in logical) return { keyword: logical.keyword };
    return isSizeLength(logical) ? logical : undefined;
  }
  return node.size?.[horizontal ? "width" : "height"];
}

/** Whether an authored inline limit (min/max, physical or logical) is an intrinsic keyword: the box then sizes from its content. */
function hasIntrinsicInlineLimit(node: EditorElementNode, horizontal: boolean): boolean {
  const constraints = getSizeConstraints(node);
  const physical = horizontal ? [constraints.minWidth, constraints.maxWidth] : [constraints.minHeight, constraints.maxHeight];
  const logical = [node.logicalSize?.minInlineSize, node.logicalSize?.maxInlineSize];
  return [...physical, ...logical].some((value) => typeof value === "object" && value !== null && "keyword" in value && value.keyword !== "none" && value.keyword !== "auto");
}

/** One walk of the document: every node by id and every parent id (cached per document object). */
interface DocumentIndex {
  nodes: ReadonlyMap<string, EditorElementNode>;
  parents: ReadonlyMap<string, string>;
}
const INDEXES = new WeakMap<EditorElementNode, DocumentIndex>();
function indexOf(documentModel: EditorElementNode): DocumentIndex {
  const cached = INDEXES.get(documentModel);
  if (cached) return cached;
  const nodes = new Map<string, EditorElementNode>();
  const parents = new Map<string, string>();
  const stack: EditorElementNode[] = [documentModel];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node) break;
    nodes.set(node.id, node);
    for (const child of node.children ?? []) {
      parents.set(child.id, node.id);
      stack.push(child);
    }
  }
  const index = { nodes, parents };
  INDEXES.set(documentModel, index);
  return index;
}

/** Whether `id`'s own inline size is definite (see the file comment). Unreadable → false (never established). */
/**
 * BC-17.7.E.1 (E-QA-04): the element as the measured surface shows it — its
 * effective node under the condition Design simulates (or its markup states).
 * Identity when no condition styling applies.
 */
export type EffectiveNodeOf = (node: EditorElementNode) => EditorElementNode;
const asAuthored: EffectiveNodeOf = (node) => node;

export function inlineSizeDefinite(
  id: string,
  measured: MeasuredStyles,
  documentModel: EditorElementNode,
  cache = new Map<string, boolean>(),
  effectiveOf: EffectiveNodeOf = asAuthored,
): boolean {
  const known = cache.get(id);
  if (known !== undefined) return known;
  cache.set(id, false); // a cycle can't establish anything
  const result = computeDefinite(id, measured, documentModel, cache, effectiveOf);
  cache.set(id, result);
  return result;
}

function computeDefinite(
  id: string,
  measured: MeasuredStyles,
  documentModel: EditorElementNode,
  cache: Map<string, boolean>,
  effectiveOf: EffectiveNodeOf,
): boolean {
  const index = indexOf(documentModel);
  const authoredNode = index.nodes.get(id);
  if (!authoredNode) return false;
  const node = effectiveOf(authoredNode);
  const parentId = index.parents.get(id);
  // The document root is the page sheet: its width is the frame's, never its content's.
  if (parentId === undefined) return true;
  const row = measured.get(id);
  if (!row || row === UNMEASURABLE_ROW) return false;
  const display = word(row, "display");
  if (display === "" || display === "none" || display === "contents" || display === "inline") return false;
  const parent = index.nodes.get(parentId);
  // A Free child's box is its px X/Y/W/H.
  if (parent && getLayoutMode(parent) === "free") return true;
  const horizontal = isHorizontalMode(word(row, "writing-mode"));
  if (hasIntrinsicInlineLimit(node, horizontal)) return false;
  const authored = authoredInlineSize(node, parent, horizontal);
  if (authored !== undefined && isSizeLength(authored) && authored.unit !== "%") return true;
  if (authored !== undefined && !isSizeLength(authored) && authored.keyword !== "stretch") return false;
  // auto, stretch or a percentage: the parent's content box decides, when the parent is the containing block.
  if (isOutOfFlow(row) || word(row, "float") !== "none" || !STRETCHING.has(display)) return false;
  if (!domParentIs(row, parentId)) return false;
  const parentRow = measured.get(parentId);
  if (!parentRow || parentRow === UNMEASURABLE_ROW) return false;
  const parentDisplay = word(parentRow, "display");
  // A flex or grid item: its size comes from the item sizing algorithm (content-dependent in general).
  if (!BLOCK_CONTAINERS.has(parentDisplay)) return false;
  if (isHorizontalMode(word(parentRow, "writing-mode")) !== horizontal) return false;
  return inlineSizeDefinite(parentId, measured, documentModel, cache, effectiveOf);
}

/**
 * D1-QA-01: whether `id`'s writing mode is known without a measurement to be the initial horizontal-tb —
 * nothing on it or any ancestor authors one (typography.writingMode is the only writing-mode the Canvas
 * prints, Default condition only). Used for an unrendered element's physical ↔ logical limit mapping.
 */
export function documentWritingModeIsDefault(documentModel: EditorElementNode, id: string): boolean {
  const { nodes, parents } = indexOf(documentModel);
  for (let current: string | undefined = id; current !== undefined; current = parents.get(current)) {
    const node = nodes.get(current);
    if (!node) return false;
    if (node.typography?.writingMode !== undefined) return false;
  }
  return true;
}

/** The ancestors of `ids` (parents included, the root included), in no particular order. */
export function ancestorIdsOf(documentModel: EditorElementNode, ids: readonly string[]): string[] {
  const { parents } = indexOf(documentModel);
  const out = new Set<string>();
  for (const id of ids) {
    let current = parents.get(id);
    while (current !== undefined && !out.has(current)) {
      out.add(current);
      current = parents.get(current);
    }
  }
  return [...out];
}

/** The physical axes on which `node` authors a minimum other than auto (see MIN_AUTHORED_KEY). */
function authoredMinimumAxes(node: EditorElementNode, parent: EditorElementNode | undefined, horizontal: boolean): string {
  const set = (value: unknown) => value !== undefined && value !== null && !(typeof value === "object" && "keyword" in value && value.keyword === "auto");
  const constraints = getSizeConstraints(node);
  const logical = evaluateContextCapability("logicalSize", node, parent).status === "applicable" ? node.logicalSize : undefined;
  const inline = set(logical?.minInlineSize);
  const block = set(logical?.minBlockSize);
  const width = set(constraints.minWidth) || (horizontal ? inline : block);
  const height = set(constraints.minHeight) || (horizontal ? block : inline);
  return [width ? "width" : "", height ? "height" : ""].filter(Boolean).join(" ");
}

/** Whether an annotated row authors a minimum other than auto on `axis` (see MIN_AUTHORED_KEY). */
export const minimumAuthored = (row: Row | undefined, axis: "width" | "height") => (row?.[MIN_AUTHORED_KEY] ?? "").split(" ").includes(axis);

/** `measured` with DEFINITE_INLINE_KEY on every readable row (a new map; unmeasurable rows kept as they are). */
export function annotateSizingContext(
  measured: MeasuredStyles | null,
  documentModel: EditorElementNode,
  /** BC-17.7.E.1 (E-QA-04): read the authored sizes of the active condition, as the measurement shows it. */
  effectiveOf: EffectiveNodeOf = asAuthored,
): MeasuredStyles | null {
  if (!measured) return null;
  const cache = new Map<string, boolean>();
  const out = new Map<string, Readonly<Record<string, string>>>();
  for (const [id, row] of measured) {
    if (row === UNMEASURABLE_ROW) {
      out.set(id, row);
      continue;
    }
    const { nodes, parents } = indexOf(documentModel);
    const authoredNode = nodes.get(id);
    const node = authoredNode ? effectiveOf(authoredNode) : undefined;
    const parentId = parents.get(id);
    const minimum = node ? authoredMinimumAxes(node, parentId === undefined ? undefined : nodes.get(parentId), isHorizontalMode(word(row, "writing-mode"))) : "";
    out.set(id, { ...row, [DEFINITE_INLINE_KEY]: String(inlineSizeDefinite(id, measured, documentModel, cache, effectiveOf)), [MIN_AUTHORED_KEY]: minimum });
  }
  return out;
}

/** Whether an annotated row's own inline size is definite. */
export const definiteInline = (row: Row | undefined) => row?.[DEFINITE_INLINE_KEY] === "true";
