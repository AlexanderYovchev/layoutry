import { setBackgroundSettings } from "@/features/editor/commands/backgroundCommands";
import { setBorderRadiusSettings } from "@/features/editor/commands/borderRadiusCommands";
import { setBorderSettings } from "@/features/editor/commands/borderCommands";
import { setBoxShadowSettings } from "@/features/editor/commands/boxShadowCommands";
import { setDisplaySettings } from "@/features/editor/commands/displayCommands";
import { setFilterSettings } from "@/features/editor/commands/filterCommands";
import {
  setFlexChildSettings,
  setFlexContainerSettings,
  setFlowDisplayMode,
  setGridChildSettings,
  setGridContainerSettings,
} from "@/features/editor/commands/flowLayoutCommands";
import { convertToFlowLayout, setChildResizePolicyForNode } from "@/features/editor/commands/layoutCommands";
import { setPositionSettings } from "@/features/editor/commands/positionCommands";
import { setElementMargin, setElementPadding } from "@/features/editor/commands/spacingCommands";
import { setElementTransform } from "@/features/editor/commands/transformCommands";
import { setElementTransition } from "@/features/editor/commands/transitionCommands";
import { setTypographySettings } from "@/features/editor/commands/typographyCommands";
import { getBackgroundSettings, type BackgroundSettings } from "@/features/editor/types/background";
import type { BorderSettings } from "@/features/editor/types/border";
import type { BorderRadiusSettings } from "@/features/editor/types/borderRadius";
import type { BoxShadowSettings } from "@/features/editor/types/boxShadow";
import type { DisplaySettings } from "@/features/editor/types/display";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { FilterSettings } from "@/features/editor/types/filters";
import {
  getGridContainerSettings,
  type FlexChildSettings,
  type FlexContainerSettings,
  type FlowDisplayMode,
  type GridChildSettings,
  type GridContainerSettings,
} from "@/features/editor/types/flowLayout";
import type { ChildResizePolicy } from "@/features/editor/types/layout";
import type { OffsetValue, PositionSettings } from "@/features/editor/types/position";
import { offsetSchema } from "@/features/editor/schemas/cssValueSchemas";
import { maxSizeValueSchema, minSizeValueSchema, sizeValueSchema } from "@/features/editor/schemas/extendedStylingSchemas";
import type { EdgeValues } from "@/features/editor/types/spacing";
import type { TransformSettings } from "@/features/editor/types/transform";
import type { TransitionSettings } from "@/features/editor/types/transition";
import type { TypographySettings } from "@/features/editor/types/typography";
import type { CounterOperations } from "@/features/editor/types/counters";
import type { LogicalBorderSides, LogicalCorner, LogicalEdgeValues, LogicalRadii, LogicalSide, LogicalSizeSettings } from "@/features/editor/types/logicalProperties";
import type { BorderSideSettings } from "@/features/editor/types/border";
import type { CssLengthValue } from "@/features/editor/types/typography";
import type { OutlineSettings } from "@/features/editor/types/outline";
import type { ContextCapability } from "@/features/editor/rules/stylingContextPredicates";
import { clampGridChildPlacement } from "@/features/editor/utils/clampGridChildPlacement";
import { findNodeById, findParentId } from "@/features/editor/utils/findNodeById";

/**
 * Multi-selection fan-out of a single-selection Inspector section's writes
 * (BC-10.4). Every single-selection CSS section writes through one or two
 * whole-settings setters (setElementTypography(id, settings), ...). When
 * every selected element has the SAME authored settings for that section,
 * writing the section's next settings to every element is exactly the
 * edit the user made on the shown one — so the multi-selection Inspector
 * reuses the real single-selection editor and sends its writes here.
 *
 * Each key runs the very command the single-selection setter runs, once
 * per element, so validation, normalization and per-element rules (the
 * grid placement clamp) are identical. The store applies the result as
 * one all-or-nothing, guarded write.
 */
export interface SectionSettingsValues {
  typography: TypographySettings | undefined;
  background: BackgroundSettings | undefined;
  /**
   * Everything in Background except the colour (source type, image, size,
   * position, repeat, attachment, gradient), given as a BackgroundSettings
   * whose `color` is ignored; undefined removes all of it. Each element
   * keeps its own colour (BC-10.4 Mixed image/gradient row).
   */
  backgroundSource: BackgroundSettings | undefined;
  border: BorderSettings | undefined;
  borderRadius: BorderRadiusSettings | undefined;
  boxShadow: BoxShadowSettings | undefined;
  filters: FilterSettings | undefined;
  transform: TransformSettings | undefined;
  transition: TransitionSettings | undefined;
  display: DisplaySettings | undefined;
  position: PositionSettings | undefined;
  margin: EdgeValues | undefined;
  padding: EdgeValues | undefined;
  flexChild: FlexChildSettings | undefined;
  gridChild: GridChildSettings | undefined;
  flexContainer: FlexContainerSettings;
  gridContainer: GridContainerSettings;
  flowDisplay: FlowDisplayMode;
  childResizePolicy: ChildResizePolicy;
  convertToFlow: null;
  /** BC-17.4 (P-2): the logical twins, each written whole; undefined removes it. */
  marginLogical: LogicalEdgeValues | undefined;
  paddingLogical: LogicalEdgeValues | undefined;
  logicalSize: LogicalSizeSettings | undefined;
  borderLogical: LogicalBorderSides | undefined;
  radiusLogical: LogicalRadii | undefined;
  /** BC-17.4 (P-4): the element's counter operations (Default state); undefined removes them. */
  counters: CounterOperations | undefined;
  /**
   * BC-17.4.1: ONE logical field, merged into each element's OWN record
   * (its other logical and physical values are kept), so a selection whose
   * logical sections differ can still be edited field by field (BC-10/O11).
   * value undefined removes just that field.
   */
  /** BC-17.5: the outline group, written whole; undefined removes it. */
  outline: OutlineSettings | undefined;
  /** BC-17.5: one outline field merged into each element's own outline (multi-selection safe). */
  outlineField: { field: keyof OutlineSettings; value: OutlineSettings[keyof OutlineSettings] | undefined };
  logicalEdge: { box: "margin" | "padding"; side: LogicalSide; value: number | undefined };
  /** BC-17.7.D: any typed size form for that field (validated per field, QA-07); legacy CssLength values stay readable. */
  logicalSizeField: { field: keyof LogicalSizeSettings; value: LogicalSizeSettings[keyof LogicalSizeSettings] | undefined };
  /** BC-17.7.D: one logical inset (inset-block-start …) merged into the element's own position settings. */
  logicalInsetField: { side: LogicalSide; value: OffsetValue | undefined };
  logicalBorderSideField: { side: LogicalSide; field: keyof BorderSideSettings; value: BorderSideSettings[keyof BorderSideSettings] | undefined };
  logicalCornerField: { corner: LogicalCorner; value: CssLengthValue | undefined };
}

export type SectionSettingsKey = keyof SectionSettingsValues;

type PerNode<K extends SectionSettingsKey> = (root: EditorElementNode, id: string, value: SectionSettingsValues[K]) => EditorElementNode;

/** `node` with `update` applied, found by id; the same root when the id doesn't exist. */
function updateNode(root: EditorElementNode, id: string, update: (node: EditorElementNode) => EditorElementNode): EditorElementNode {
  if (root.id === id) return update(root);
  if (!root.children) return root;
  let changed = false;
  const children = root.children.map((child) => {
    const next = updateNode(child, id, update);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...root, children } : root;
}

/** `value` unless it has no defined field (then undefined): an emptied twin is removed, not stored as {}. */
function nonEmpty<T extends object>(value: T | undefined): T | undefined {
  return value !== undefined && Object.values(value).some((entry) => entry !== undefined) ? value : undefined;
}

const COMMANDS: { [K in SectionSettingsKey]: PerNode<K> } = {
  typography: setTypographySettings,
  background: setBackgroundSettings,
  backgroundSource: (root, id, value) => {
    const node = findNodeById(root, id);
    if (!node) return root;
    const color = getBackgroundSettings(node).color;
    const source: BackgroundSettings = { ...(value ?? {}) };
    delete source.color;
    const next: BackgroundSettings = color === undefined ? source : { ...source, color };
    return setBackgroundSettings(root, id, Object.keys(next).length > 0 ? next : undefined);
  },
  border: setBorderSettings,
  borderRadius: setBorderRadiusSettings,
  boxShadow: setBoxShadowSettings,
  filters: setFilterSettings,
  transform: setElementTransform,
  transition: setElementTransition,
  display: setDisplaySettings,
  position: setPositionSettings,
  margin: setElementMargin,
  padding: setElementPadding,
  flexChild: setFlexChildSettings,
  // The store's single-element setter clamps a grid placement to the
  // parent's tracks; the same clamp, per element (each has its own parent).
  gridChild: (root, id, value) => {
    const parentId = findParentId(root, id);
    const parent = parentId ? findNodeById(root, parentId) : undefined;
    const clamped = value && parent ? clampGridChildPlacement(value, getGridContainerSettings(parent)) : value;
    return setGridChildSettings(root, id, clamped);
  },
  flexContainer: setFlexContainerSettings,
  gridContainer: setGridContainerSettings,
  flowDisplay: setFlowDisplayMode,
  childResizePolicy: setChildResizePolicyForNode,
  convertToFlow: (root, id) => convertToFlowLayout(root, id),
  marginLogical: (root, id, value) =>
    updateNode(root, id, (node) => {
      const spacing = { ...node.spacing };
      const edges = nonEmpty(value);
      if (edges) spacing.marginLogical = edges;
      else delete spacing.marginLogical;
      return { ...node, spacing };
    }),
  paddingLogical: (root, id, value) =>
    updateNode(root, id, (node) => {
      const spacing = { ...node.spacing };
      const edges = nonEmpty(value);
      if (edges) spacing.paddingLogical = edges;
      else delete spacing.paddingLogical;
      return { ...node, spacing };
    }),
  logicalSize: (root, id, value) =>
    updateNode(root, id, (node) => {
      const next = { ...node };
      const size = nonEmpty(value);
      if (size) next.logicalSize = size;
      else delete next.logicalSize;
      return next;
    }),
  borderLogical: (root, id, value) =>
    updateNode(root, id, (node) => {
      const border: BorderSettings = { ...node.border };
      const sides = nonEmpty(value);
      if (sides) border.borderLogical = sides;
      else delete border.borderLogical;
      const next = { ...node };
      if (Object.keys(border).length > 0) next.border = border;
      else delete next.border;
      return next;
    }),
  radiusLogical: (root, id, value) =>
    updateNode(root, id, (node) => {
      const radius: BorderRadiusSettings = { ...node.borderRadius };
      const corners = nonEmpty(value);
      if (corners) radius.radiusLogical = corners;
      else delete radius.radiusLogical;
      const next = { ...node };
      if (Object.keys(radius).length > 0) next.borderRadius = radius;
      else delete next.borderRadius;
      return next;
    }),
  counters: (root, id, value) =>
    updateNode(root, id, (node) => {
      const next = { ...node };
      const operations = value && (["reset", "increment", "set"] as const).some((kind) => (value[kind]?.length ?? 0) > 0) ? value : undefined;
      if (operations) {
        const cleaned: CounterOperations = {};
        for (const kind of ["reset", "increment", "set"] as const) if (operations[kind]?.length) cleaned[kind] = operations[kind];
        next.counters = cleaned;
      } else delete next.counters;
      return next;
    }),
  outline: (root, id, value) =>
    updateNode(root, id, (node) => {
      const next = { ...node };
      const outline = nonEmpty(value);
      if (outline) next.outline = outline;
      else delete next.outline;
      return next;
    }),
  outlineField: (root, id, { field, value }) => {
    const node = findNodeById(root, id);
    if (!node) return root;
    const next: OutlineSettings = { ...node.outline };
    if (value === undefined) delete next[field];
    else Object.assign(next, { [field]: value });
    return COMMANDS.outline(root, id, next);
  },
  logicalEdge: (root, id, { box, side, value }) => {
    const node = findNodeById(root, id);
    if (!node) return root;
    const key = box === "margin" ? "marginLogical" : "paddingLogical";
    const next: LogicalEdgeValues = { ...node.spacing?.[key] };
    if (value === undefined) delete next[side];
    else next[side] = value;
    return COMMANDS[key](root, id, next);
  },
  logicalSizeField: (root, id, { field, value }) => {
    const node = findNodeById(root, id);
    if (!node) return root;
    const next: LogicalSizeSettings = { ...node.logicalSize };
    if (value === undefined) delete next[field];
    else Object.assign(next, { [field]: value });
    return COMMANDS.logicalSize(root, id, next);
  },
  logicalInsetField: (root, id, { side, value }) => {
    const node = findNodeById(root, id);
    if (!node) return root;
    const insets = { ...node.position?.insetLogical };
    if (value === undefined) delete insets[side];
    else insets[side] = value;
    const position: PositionSettings = { ...node.position };
    if (Object.keys(insets).length > 0) position.insetLogical = insets;
    else delete position.insetLogical;
    return COMMANDS.position(root, id, Object.keys(position).length > 0 ? position : undefined);
  },
  logicalBorderSideField: (root, id, { side, field, value }) => {
    const node = findNodeById(root, id);
    if (!node) return root;
    const sideSettings: BorderSideSettings = { ...node.border?.borderLogical?.[side] };
    if (value === undefined) delete sideSettings[field];
    else Object.assign(sideSettings, { [field]: value });
    const next: LogicalBorderSides = { ...node.border?.borderLogical };
    if (Object.keys(sideSettings).length > 0) next[side] = sideSettings;
    else delete next[side];
    return COMMANDS.borderLogical(root, id, next);
  },
  logicalCornerField: (root, id, { corner, value }) => {
    const node = findNodeById(root, id);
    if (!node) return root;
    const next: LogicalRadii = { ...node.borderRadius?.radiusLogical };
    if (value === undefined) delete next[corner];
    else next[corner] = value;
    return COMMANDS.radiusLogical(root, id, next);
  },
};

/**
 * BC-17.4.1: the context predicate a logical write needs on EVERY target
 * (Free layout stays physical), or undefined when none applies. Removals
 * are never restricted, so inactive data can always be discarded.
 */
export function logicalWriteCapability<K extends SectionSettingsKey>(key: K, value: SectionSettingsValues[K]): ContextCapability | undefined {
  if (value === undefined) return undefined;
  switch (key) {
    case "marginLogical":
      return "logicalMargin";
    case "paddingLogical":
      return "logicalPadding";
    case "logicalSize":
      return "logicalSize";
    case "borderLogical":
      return "logicalBorder";
    default:
      break;
  }
  if (typeof value !== "object" || value === null || !("value" in value) || value.value === undefined) return undefined;
  if (key === "logicalEdge" && "box" in value) return value.box === "margin" ? "logicalMargin" : "logicalPadding";
  if (key === "logicalSizeField") return "logicalSize";
  if (key === "logicalInsetField") return "logicalInsets";
  if (key === "logicalBorderSideField") return "logicalBorder";
  return undefined;
}

/**
 * BC-17.7.D: why a single-field write's VALUE is invalid for its property
 * (QA-07, checked before any element is written), or undefined. A logical
 * size is validated against its own field's schema (inline/block: sizes;
 * min-*: no `none`; max-*: no `auto`); new writes use the size units, so
 * a negative or out-of-range length never reaches the document.
 */
export function sectionSettingsValueRefusal<K extends SectionSettingsKey>(key: K, value: SectionSettingsValues[K]): string | undefined {
  if (typeof value !== "object" || value === null || !("value" in value) || value.value === undefined) return undefined;
  if (key === "logicalSizeField" && "field" in value) {
    const field = value.field;
    const schema = field.startsWith("min") ? minSizeValueSchema : field.startsWith("max") ? maxSizeValueSchema : sizeValueSchema;
    if (!schema.safeParse(value.value).success)
      return "Nothing changed: that isn't a valid value for this logical size (a length of 0 to 1,000,000 in a size unit, or a keyword this property accepts).";
  }
  if (key === "logicalInsetField" && !offsetSchema.safeParse(value.value).success)
    return "Nothing changed: that isn't a valid inset (a length or Auto).";
  return undefined;
}

/** The section setting `key` written to every element in `ids` (each once, in order). Same root when nothing changed. */
export function applySectionSettings<K extends SectionSettingsKey>(
  root: EditorElementNode,
  ids: readonly string[],
  key: K,
  value: SectionSettingsValues[K],
): EditorElementNode {
  const command: PerNode<K> = COMMANDS[key];
  const targets = [...new Set(ids)];
  let document = root;
  for (const id of targets) document = command(document, id, value);
  // The single-element commands don't detect a no-op; without this, an
  // unchanged write would push an empty Undo step.
  const unchanged = targets.every((id) => JSON.stringify(findNodeById(document, id)) === JSON.stringify(findNodeById(root, id)));
  return unchanged ? root : document;
}
