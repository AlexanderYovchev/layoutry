import type { CSSProperties } from "react";
import { resolveAspectRatioStyle } from "@/features/canvas/utils/resolveAspectRatioStyle";
import { resolveNodeStyleRecipe } from "@/features/canvas/styling/resolveNodeStyleRecipe";
import type { ElementStyleContext } from "@/features/canvas/types/elementStyleRecipe";
import {
  completeRuleFlexChild,
  completeRuleFlowLayout,
  completeRuleGridChild,
} from "@/features/editor/commands/ruleLayoutRecords";
import type { EditorElementNode } from "@/features/editor/types/document";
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

/**
 * The geometry and layout declarations of one rule (recipe property names,
 * for validatedDeclarations). `base` is the element's Default recipe style
 * (computed once per node). The rule's own `display` group decides
 * overflow (resolveDisplayStyle prints it), so overflow is left to it then.
 */
export function conditionalGeometryStyle(
  node: EditorElementNode,
  groups: StyleRuleGroups,
  target: StyleTargetId,
  context: ElementStyleContext,
  base: CSSProperties,
): CSSProperties {
  if (!hasConditionalGeometry(groups)) return {};
  // A generated box (::before / ::after) has no recipe: its own width, height and aspect ratio print as authored.
  if (target !== "element") {
    const style: CSSProperties = {};
    if (groups.size?.width !== undefined) style.width = sizeValueCss(groups.size.width);
    if (groups.size?.height !== undefined) style.height = sizeValueCss(groups.size.height);
    return { ...style, ...resolveAspectRatioStyle({ id: node.id, tag: node.tag, aspectRatio: groups.aspectRatio }) };
  }
  const mergedStyle: CSSProperties = resolveNodeStyleRecipe(mergedConditionalNode(node, groups), context).style;
  const owned = ownedProperties(groups);
  const ownOverflow =
    groups.display?.overflow !== undefined ||
    groups.display?.overflowX !== undefined ||
    groups.display?.overflowY !== undefined;
  // The raw recipe value is kept (not stringified): serializeStyleObject adds px to a bare number exactly as for Default.
  const style: Record<string, string | number> = {};
  for (const property of GEOMETRY_PROPERTIES) {
    if (property === "overflow" && ownOverflow) continue;
    const before = recipeValue(Reflect.get(base, property));
    const after = recipeValue(Reflect.get(mergedStyle, property));
    if (after !== undefined && (owned.has(property) || String(after) !== String(before))) style[property] = after;
    else if (after === undefined && before !== undefined) style[property] = INITIAL_VALUES[property];
  }
  return Object.assign<CSSProperties, Record<string, string | number>>({}, style);
}
