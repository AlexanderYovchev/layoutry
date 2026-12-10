import type { CSSProperties } from "react";
import { resolveAspectRatioStyle } from "@/features/canvas/utils/resolveAspectRatioStyle";
import { resolveNodeStyleRecipe } from "@/features/canvas/styling/resolveNodeStyleRecipe";
import type { ElementStyleContext } from "@/features/canvas/types/elementStyleRecipe";
import {
  cascadeGridChild,
  completeRuleFlexChild,
  completeRuleFlowLayout,
  completeRuleGridChild,
} from "@/features/editor/commands/ruleLayoutRecords";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { LogicalSizeSettings } from "@/features/editor/types/logicalProperties";
import { parentGridItemAlignmentOf, type GridChildSettings } from "@/features/editor/types/flowLayout";
import { sizeValueCss } from "@/features/editor/types/sizing";
import type { StyleRuleGroups, StyleTargetId } from "@/features/editor/types/styleRules";

/*
 * BC-17.7.E — conditional sizing and layout in a state rule.
 *
 * Width / height, aspect ratio, size limits and the Flex / Grid container
 * and item records don't map one field to one declaration: the existing
 * recipes combine them (an explicit size keeps flex-shrink:0, an unresized
 * grid item fills its track with width:100% unless it is aligned, a typed
 * template wins over its preset…). So a rule is compiled through the SAME
 * recipe as Default: the element's Default recipe, and the recipe of the
 * element with the rule's groups merged over its Default values. The rule
 * prints, for the geometry and layout properties only:
 * - every property its authored fields own (even when equal to Default, so
 *   a later state can't be overridden by an earlier one — D3 per-property
 *   precedence), and
 * - every other property whose value the merge changes (a dependent
 *   declaration such as flex-shrink:0 or the grid fill), with the CSS
 *   initial value when the merge removes one Default prints.
 * Display, position, spacing and every other property stay with their own
 * groups. Nothing is invented: a rule without these groups prints nothing
 * here.
 */

/** The geometry and layout properties a conditional rule may print (recipe property names). */
const INITIAL_VALUES: Readonly<Record<string, string>> = {
  width: "auto",
  height: "auto",
  minWidth: "auto",
  minHeight: "auto",
  maxWidth: "none",
  maxHeight: "none",
  aspectRatio: "auto",
  overflow: "visible",
  flexGrow: "0",
  flexShrink: "1",
  flexBasis: "auto",
  alignSelf: "auto",
  order: "0",
  gridArea: "auto",
  gridColumn: "auto",
  gridRow: "auto",
  justifySelf: "auto",
  flexDirection: "row",
  flexWrap: "nowrap",
  justifyContent: "normal",
  alignItems: "normal",
  alignContent: "normal",
  rowGap: "normal",
  columnGap: "normal",
  gridTemplateColumns: "none",
  gridTemplateRows: "none",
  gridTemplateAreas: "none",
  gridAutoFlow: "row",
  gridAutoRows: "auto",
  gridAutoColumns: "auto",
  justifyItems: "normal",
};
const GEOMETRY_PROPERTIES = Object.keys(INITIAL_VALUES);

/** The properties an authored field owns (printed even when equal to Default). */
const SIZE_FIELD_PROPERTIES: Readonly<Record<string, readonly string[]>> = {
  width: ["width"],
  height: ["height"],
};
const CONSTRAINT_FIELD_PROPERTIES: Readonly<Record<string, readonly string[]>> = {
  minWidth: ["minWidth"],
  maxWidth: ["maxWidth"],
  minHeight: ["minHeight"],
  maxHeight: ["maxHeight"],
};
const FLEX_FIELD_PROPERTIES: Readonly<Record<string, readonly string[]>> = {
  direction: ["flexDirection"],
  wrap: ["flexWrap"],
  justifyContent: ["justifyContent"],
  alignItems: ["alignItems"],
  alignContent: ["alignContent"],
  rowGap: ["rowGap"],
  columnGap: ["columnGap"],
};
const GRID_FIELD_PROPERTIES: Readonly<Record<string, readonly string[]>> = {
  columns: ["gridTemplateColumns"],
  rows: ["gridTemplateRows"],
  template: ["gridTemplateColumns", "gridTemplateRows"],
  subgrid: ["gridTemplateColumns", "gridTemplateRows"],
  areas: ["gridTemplateAreas"],
  autoFlow: ["gridAutoFlow"],
  autoRows: ["gridAutoRows"],
  autoColumns: ["gridAutoColumns"],
  justifyItems: ["justifyItems"],
  alignItems: ["alignItems"],
  justifyContent: ["justifyContent"],
  alignContent: ["alignContent"],
  rowGap: ["rowGap"],
  columnGap: ["columnGap"],
};
const FLEX_CHILD_FIELD_PROPERTIES: Readonly<Record<string, readonly string[]>> = {
  grow: ["flexGrow"],
  shrink: ["flexShrink"],
  basis: ["flexBasis"],
  alignSelf: ["alignSelf"],
  order: ["order"],
};
const GRID_CHILD_FIELD_PROPERTIES: Readonly<Record<string, readonly string[]>> = {
  columnStart: ["gridColumn", "gridArea"],
  columnSpan: ["gridColumn", "gridArea"],
  columnEnd: ["gridColumn", "gridArea"],
  rowStart: ["gridRow", "gridArea"],
  rowSpan: ["gridRow", "gridArea"],
  rowEnd: ["gridRow", "gridArea"],
  area: ["gridArea"],
  justifySelf: ["justifySelf"],
  alignSelf: ["alignSelf"],
  order: ["order"],
};

/** Whether a rule's groups hold conditional sizing or layout (BC-17.7.E). */
export function hasConditionalGeometry(groups: StyleRuleGroups): boolean {
  return (
    groups.size !== undefined ||
    groups.aspectRatio !== undefined ||
    groups.flowLayout !== undefined ||
    groups.flexChild !== undefined ||
    groups.gridChild !== undefined
  );
}

function ownedProperties(groups: StyleRuleGroups): Set<string> {
  const owned = new Set<string>();
  const add = (record: object | undefined, table: Readonly<Record<string, readonly string[]>>) => {
    if (!record) return;
    for (const [field, value] of Object.entries(record))
      if (value !== undefined) for (const property of table[field] ?? []) owned.add(property);
  };
  add(groups.size, SIZE_FIELD_PROPERTIES);
  if (groups.aspectRatio !== undefined) owned.add("aspectRatio");
  add(groups.sizeConstraints, CONSTRAINT_FIELD_PROPERTIES);
  add(groups.flowLayout?.flex, FLEX_FIELD_PROPERTIES);
  add(groups.flowLayout?.grid, GRID_FIELD_PROPERTIES);
  add(groups.flexChild, FLEX_CHILD_FIELD_PROPERTIES);
  add(groups.gridChild, GRID_CHILD_FIELD_PROPERTIES);
  return owned;
}

/** The element with a rule's sizing and layout groups merged over its Default values (what the state renders). */
export function mergedConditionalNode(node: EditorElementNode, groups: StyleRuleGroups): EditorElementNode {
  const merged: EditorElementNode = { ...node };
  if (groups.size) merged.size = { ...node.size, ...groups.size };
  if (groups.aspectRatio) merged.aspectRatio = groups.aspectRatio;
  if (groups.sizeConstraints) merged.sizeConstraints = { ...node.sizeConstraints, ...groups.sizeConstraints };
  const flowLayout = completeRuleFlowLayout(node, groups.flowLayout);
  if (flowLayout) merged.flowLayout = flowLayout;
  const flexChild = completeRuleFlexChild(node, groups.flexChild);
  if (flexChild) merged.flexChild = flexChild;
  const gridChild = completeRuleGridChild(node, groups.gridChild);
  if (gridChild) merged.gridChild = gridChild;
  return merged;
}

/** A recipe value as printable data: React style values are strings or numbers (a bare number is px, or unitless for flex-grow / order…). */
function recipeValue(value: unknown): string | number | undefined {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value !== "") return value;
  return undefined;
}

/** One printed geometry style: recipe property → raw value (a bare number is px or unitless, as for Default). */
export type GeometryStyle = Readonly<Record<string, string | number>>;

/**
 * BC-17.7.E.1 — one condition layer of an element's sizing/layout cascade:
 * one of the element's own rules (`groups`), or one of its parent Grid's
 * rules whose item alignment reaches this element (`parentGroups`, E-QA-03:
 * the child's fill / containment depends on the parent's justify-items and
 * align-items).
 */
export interface GeometryLayer {
  groups?: StyleRuleGroups;
  parentGroups?: StyleRuleGroups;
}

function ownsOverflow(groups: StyleRuleGroups | undefined): boolean {
  return (
    groups?.display?.overflow !== undefined ||
    groups?.display?.overflowX !== undefined ||
    groups?.display?.overflowY !== undefined
  );
}

/** The parent with a parent rule's Flex / Grid container fields merged over it. */
function mergedParentNode(parent: EditorElementNode, groups: StyleRuleGroups): EditorElementNode {
  const flowLayout = completeRuleFlowLayout(parent, groups.flowLayout);
  return flowLayout ? { ...parent, flowLayout } : parent;
}

/**
 * The recipe of the element with the layers applied in cascade order (later
 * layers win per field — D3), and its parent context recomputed when a
 * parent layer changes the parent Grid's item alignment.
 */
function layeredRecipe(
  node: EditorElementNode,
  parent: EditorElementNode | undefined,
  layers: readonly GeometryLayer[],
  context: ElementStyleContext,
): CSSProperties {
  let element = node;
  let parentNode = parent;
  let parentChanged = false;
  for (const layer of layers) {
    if (layer.groups) {
      const below = element.gridChild;
      element = mergedConditionalNode(element, layer.groups);
      // E-QA-05: an axis a layer sets is completed from the element's own Default axis (as its rule prints it).
      if (layer.groups.gridChild) {
        const gridChild = cascadeGridChild(node.gridChild, below, layer.groups.gridChild);
        if (gridChild) element = { ...element, gridChild };
      }
    }
    if (layer.parentGroups && parentNode) {
      parentNode = mergedParentNode(parentNode, layer.parentGroups);
      parentChanged = true;
    }
  }
  let layeredContext = context;
  if (parentChanged && parentNode && context.parentFlowDisplay === "grid") {
    const parentGridItems = parentGridItemAlignmentOf(parentNode);
    layeredContext = {
      parentLayoutMode: context.parentLayoutMode,
      parentFlowDisplay: context.parentFlowDisplay,
      isPreview: context.isPreview,
      ...(parentGridItems ? { parentGridItems } : {}),
    };
  }
  return resolveNodeStyleRecipe(element, layeredContext).style;
}

/**
 * The geometry and layout declarations of one layer. `base` is the
 * element's Default recipe style (computed once per node). Printed: every
 * property the layer's own fields author (D3, even when equal to Default),
 * every other property the layer changes, and the CSS initial value of a
 * property it removes. The layer's own `display` group decides overflow.
 */
export function layerGeometryStyle(
  node: EditorElementNode,
  parent: EditorElementNode | undefined,
  layer: GeometryLayer,
  context: ElementStyleContext,
  base: CSSProperties,
): GeometryStyle {
  const layered = layeredRecipe(node, parent, [layer], context);
  const owned = layer.groups ? ownedProperties(layer.groups) : new Set<string>();
  const ownOverflow = ownsOverflow(layer.groups);
  const style: Record<string, string | number> = {};
  for (const property of GEOMETRY_PROPERTIES) {
    if (property === "overflow" && ownOverflow) continue;
    if (PLACEMENT_PROPERTIES.has(property)) continue;
    const before = recipeValue(Reflect.get(base, property));
    const after = recipeValue(Reflect.get(layered, property));
    if (after !== undefined && (owned.has(property) || String(after) !== String(before))) style[property] = after;
    else if (after === undefined && before !== undefined) style[property] = INITIAL_VALUES[property];
  }
  Object.assign(style, layerPlacement(base, layered, layer.groups?.gridChild));
  return style;
}

/**
 * BC-17.7.E.1 (E-QA-01 / E-QA-03) — the correction a pair of layers needs
 * while BOTH are active. Each layer alone is right; together, the CSS cascade
 * takes each property from the higher layer if it prints it, else from the
 * lower one, else Default — which can keep a dependent declaration the lower
 * layer printed for fields the higher layer replaced (Hover width 320px →
 * flex-shrink:0; Active width auto still kept flex-shrink:0), or a fill the
 * parent's state no longer allows. The expected value of every geometry
 * property is the recipe of Default ⊕ lower ⊕ higher (field-level D3); what
 * differs from the cascade is returned (CSS initial value where the recipe
 * prints nothing). Empty when the cascade already matches.
 */
export function pairCorrectionStyle(
  node: EditorElementNode,
  parent: EditorElementNode | undefined,
  lower: { layer: GeometryLayer; printed: GeometryStyle },
  higher: { layer: GeometryLayer; printed: GeometryStyle },
  context: ElementStyleContext,
  base: CSSProperties,
): GeometryStyle {
  const expected = layeredRecipe(node, parent, [lower.layer, higher.layer], context);
  const skipOverflow = ownsOverflow(lower.layer.groups) || ownsOverflow(higher.layer.groups);
  const text = (property: string, value: string | number | undefined) =>
    value === undefined ? INITIAL_VALUES[property] : String(value);
  const style: Record<string, string | number> = {};
  for (const property of GEOMETRY_PROPERTIES) {
    if (property === "overflow" && skipOverflow) continue;
    if (PLACEMENT_PROPERTIES.has(property)) continue;
    const want = recipeValue(Reflect.get(expected, property));
    const cascaded =
      higher.printed[property] ?? lower.printed[property] ?? recipeValue(Reflect.get(base, property));
    if (text(property, want) !== text(property, cascaded)) style[property] = want ?? INITIAL_VALUES[property];
  }
  // E-QA-05: placement per axis (grid-area is a shorthand over both axes).
  const cascadedAxis = (axis: "gridColumn" | "gridRow") =>
    axisText(higher.printed, axis) ?? axisText(lower.printed, axis) ?? axisText(base, axis) ?? "auto";
  const wantPlacement = placementOf(expected);
  if (
    (axisText(expected, "gridColumn") ?? "auto") !== cascadedAxis("gridColumn") ||
    (axisText(expected, "gridRow") ?? "auto") !== cascadedAxis("gridRow")
  )
    Object.assign(style, wantPlacement.area !== undefined ? { gridArea: wantPlacement.area } : { gridColumn: wantPlacement.column ?? "auto", gridRow: wantPlacement.row ?? "auto" });
  return style;
}

const PLACEMENT_PROPERTIES: ReadonlySet<string> = new Set(["gridArea", "gridColumn", "gridRow"]);

/** A style's grid placement: a named area (all four edges), or one value per axis. */
function placementOf(style: object): { area?: string; column?: string; row?: string } {
  const area = recipeValue(Reflect.get(style, "gridArea"));
  const column = recipeValue(Reflect.get(style, "gridColumn"));
  const row = recipeValue(Reflect.get(style, "gridRow"));
  return {
    ...(area !== undefined ? { area: String(area) } : {}),
    ...(column !== undefined ? { column: String(column) } : {}),
    ...(row !== undefined ? { row: String(row) } : {}),
  };
}

/** What a style places on one axis (its longhand, else its area), undefined when it prints neither. */
function axisText(style: object, axis: "gridColumn" | "gridRow"): string | undefined {
  const placement = placementOf(style);
  const own = axis === "gridColumn" ? placement.column : placement.row;
  if (own !== undefined) return own;
  return placement.area !== undefined ? `area(${placement.area})` : undefined;
}

/**
 * BC-17.7.E.1 (E-QA-05) — one layer's placement declarations. An area prints
 * grid-area alone (it sets all four edges; no longhand reset may follow it).
 * Lines print per axis: an axis the layer sets (D3) or changes; both axes
 * when the item stood in an area below (grid-column + grid-row replace it).
 */
function layerPlacement(
  base: object,
  layered: object,
  rule: Partial<GridChildSettings> | undefined,
): Record<string, string> {
  const before = placementOf(base);
  const after = placementOf(layered);
  if (after.area !== undefined)
    return rule?.area !== undefined || before.area !== after.area ? { gridArea: after.area } : {};
  const out: Record<string, string> = {};
  const fromArea = before.area !== undefined;
  const sets = (fields: readonly (keyof GridChildSettings)[]) => fields.some((field) => rule?.[field] !== undefined);
  if (after.column !== undefined && (fromArea || sets(["columnStart", "columnSpan", "columnEnd"]) || after.column !== before.column))
    out.gridColumn = after.column;
  if (after.row !== undefined && (fromArea || sets(["rowStart", "rowSpan", "rowEnd"]) || after.row !== before.row))
    out.gridRow = after.row;
  return out;
}

/**
 * The geometry and layout declarations of one rule (recipe property names,
 * for validatedDeclarations). `base` is the element's Default recipe style.
 * A generated box (::before / ::after) has no recipe: its own width, height
 * and aspect ratio print as authored.
 */
export function conditionalGeometryStyle(
  node: EditorElementNode,
  groups: StyleRuleGroups,
  target: StyleTargetId,
  context: ElementStyleContext,
  base: CSSProperties,
): CSSProperties {
  if (!hasConditionalGeometry(groups)) return {};
  if (target !== "element") {
    const style: CSSProperties = {};
    if (groups.size?.width !== undefined) style.width = sizeValueCss(groups.size.width);
    if (groups.size?.height !== undefined) style.height = sizeValueCss(groups.size.height);
    return { ...style, ...resolveAspectRatioStyle({ id: node.id, tag: node.tag, aspectRatio: groups.aspectRatio }) };
  }
  return Object.assign<CSSProperties, GeometryStyle>({}, layerGeometryStyle(node, undefined, { groups }, context, base));
}

/** Whether a parent rule changes its Grid's item alignment (what reaches a grid child's geometry). */
export function changesGridItemAlignment(groups: StyleRuleGroups): boolean {
  const grid = groups.flowLayout?.grid;
  return grid?.justifyItems !== undefined || grid?.alignItems !== undefined;
}

const PHYSICAL_SIZE_PROPERTIES = ["width", "height", "minWidth", "maxWidth", "minHeight", "maxHeight"] as const;

/** Whether a printed geometry layer writes a physical size or limit (which, in a later rule, beats a lower rule's logical twin). */
export function printsPhysicalSize(printed: GeometryStyle): boolean {
  return PHYSICAL_SIZE_PROPERTIES.some((property) => printed[property] !== undefined);
}

/**
 * BC-17.7.E.1 (E-QA-01) — physical / logical precedence across rules. The
 * effective element is the field-level merge compiled as Default would
 * compile it, and Default prints the logical sizes AFTER the physical ones
 * (a logical twin wins). A later rule printing a physical size would
 * instead beat a lower layer's logical size in the CSS cascade, so the
 * logical sizes the merged element keeps are printed again after it.
 * `layers` lowest first; returns undefined when nothing needs printing.
 */
export function logicalSizesAfterPhysical(
  printed: GeometryStyle,
  layers: readonly (LogicalSizeSettings | undefined)[],
  /** Fields the rule already prints after its physical sizes (its own logical sizes). */
  alreadyPrinted?: LogicalSizeSettings,
): LogicalSizeSettings | undefined {
  if (!printsPhysicalSize(printed)) return undefined;
  const merged: LogicalSizeSettings = {};
  for (const layer of layers) if (layer) Object.assign(merged, layer);
  for (const key of Object.keys(alreadyPrinted ?? {})) Reflect.deleteProperty(merged, key);
  for (const [key, value] of Object.entries(merged)) if (value === undefined) Reflect.deleteProperty(merged, key);
  return Object.keys(merged).length > 0 ? merged : undefined;
}
