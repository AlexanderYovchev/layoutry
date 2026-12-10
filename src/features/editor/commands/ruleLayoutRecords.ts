import { diffLayoutRecords, withTouched, type LayoutPatchWrite, type LayoutRecordPatch } from "@/features/editor/commands/layoutPatchCommands";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  DEFAULT_FLEX_CHILD_SETTINGS,
  DEFAULT_GRID_CHILD_SETTINGS,
  getFlexContainerSettings,
  getFlowLayoutSettings,
  getGridContainerSettings,
  type FlexChildSettings,
  type FlexContainerSettings,
  type FlowLayoutSettings,
  type GridChildSettings,
  type GridContainerSettings,
} from "@/features/editor/types/flowLayout";
import type { RuleFlowLayout } from "@/features/editor/types/styleRules";

/*
 * BC-17.7.E — the partial layout records of a style rule (flowLayout's
 * flex / grid, flexChild, gridChild; BC-17.5.2 D1, A1-2).
 *
 * A state declares only the fields it overrides. The Inspector's existing
 * Layout, Flex item and Grid item editors work on COMPLETE records, so a
 * state's record is shown completed with the element's Default values
 * (completeRule…), and a write is turned back into the rule's partial
 * record (rule…From): only the fields the edit changed, plus the fields a
 * control explicitly wrote (C.1.1 "touched": choosing the value the state
 * already shows still records it). Nothing else is copied from Default, so
 * a later Default change still reaches every field a state doesn't set.
 *
 * - The display mode (Block / Flex / Grid) is never stored in a rule:
 *   switching it stays Default-only.
 * - Grid template / subgrid merge per axis (separate CSS properties); the
 *   auto flow is one CSS property (grid-auto-flow), so it is kept whole.
 * - Removing an optional field in a state removes the state's own value
 *   (the field falls back to Default) — a rule can't store "unset".
 */

/** Which partial records an explicit write touched ("field" or "field.part", as the layout patch commands use). */
export interface LayoutTouched {
  flex?: readonly string[];
  grid?: readonly string[];
  flexChild?: readonly string[];
  gridChild?: readonly string[];
}

export const STATE_DISPLAY_REFUSAL =
  "Display (Block, Flex or Grid) and the layout mode can only be changed in the Default state. Switch to Default to change them; in a state you can change the Flex or Grid settings themselves.";

/** Per-axis parts merged one level deep (each axis is its own CSS property). */
const AXIS_FIELDS: ReadonlySet<string> = new Set(["template", "subgrid"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The Default grid record with a rule's partial fields over it (template / subgrid per axis). */
function completedGrid(base: GridContainerSettings, partial: Partial<GridContainerSettings>): GridContainerSettings {
  const template = partial.template ? { ...base.template, ...partial.template } : base.template;
  const subgrid = partial.subgrid ? { ...base.subgrid, ...partial.subgrid } : base.subgrid;
  const merged: GridContainerSettings = { ...base, ...partial };
  if (template && Object.keys(template).length > 0) merged.template = template;
  else delete merged.template;
  if (subgrid && Object.keys(subgrid).length > 0) merged.subgrid = subgrid;
  else delete merged.subgrid;
  return merged;
}

/** The element's container layout as a state shows it: its Default display and records, a rule's fields over them. */
export function completeRuleFlowLayout(node: EditorElementNode, rule: RuleFlowLayout | undefined): FlowLayoutSettings | undefined {
  if (!rule) return node.flowLayout;
  const base = getFlowLayoutSettings(node);
  const completed: FlowLayoutSettings = { ...base };
  if (rule.flex) completed.flex = { ...getFlexContainerSettings(node), ...rule.flex };
  if (rule.grid) completed.grid = completedGrid(getGridContainerSettings(node), rule.grid);
  return completed;
}

export function completeRuleFlexChild(node: EditorElementNode, rule: Partial<FlexChildSettings> | undefined): FlexChildSettings | undefined {
  if (!rule) return node.flexChild;
  return { ...(node.flexChild ?? DEFAULT_FLEX_CHILD_SETTINGS), ...rule };
}

export function completeRuleGridChild(node: EditorElementNode, rule: Partial<GridChildSettings> | undefined): GridChildSettings | undefined {
  return cascadeGridChild(node.gridChild, rule);
}

const COLUMN_PLACEMENT_FIELDS = ["columnStart", "columnSpan", "columnEnd"] as const;
const ROW_PLACEMENT_FIELDS = ["rowStart", "rowSpan", "rowEnd"] as const;
/** Every line-placement field (both axes). */
export const GRID_LINE_FIELDS = [...COLUMN_PLACEMENT_FIELDS, ...ROW_PLACEMENT_FIELDS] as const;
/** Every placement field: the lines and the named area. */
export const GRID_PLACEMENT_FIELDS = [...GRID_LINE_FIELDS, "area"] as const;

/** Whether a rule's partial grid item record sets any placement (lines on either axis, or a named area). */
export function authorsGridPlacement(rule: Partial<GridChildSettings> | undefined): boolean {
  return rule !== undefined && GRID_PLACEMENT_FIELDS.some((field) => rule[field] !== undefined);
}

/**
 * BC-17.7.E.1.1 (E1-QA-03, supersedes E.1 policy P) — a rule's partial grid
 * item record over the record below it (Default, or Default with lower rules
 * applied), field by field (D3):
 * - Line fields compose independently across rules: a start line, a span and
 *   an end line from different rules all apply (Hover start 2 + Active span 3
 *   → 2 / span 3), each axis on its own, an explicit "auto" start included.
 * - Span and end line are two representations of the SAME end edge: the
 *   higher rule's one wins (its span removes a lower end line; its end line
 *   sets span 1 beside it, as A1-2 stores it). Within one record an end line
 *   wins over a span.
 * - A named area and lines are exclusive representations of the whole
 *   placement (Stage C A1-2, the validated model): a rule setting an area
 *   places all four edges (its own line fields are inert); a rule setting any
 *   line field places by lines — over an area below it, every line field it
 *   doesn't set starts from neutral (auto / span 1), never from lines the
 *   area had replaced.
 * - justify-self, align-self and order are separate fields.
 * Stored records are never rewritten or clamped; this is the shown / compiled
 * view, shared by the store (projection), the compiler and the Inspector.
 */
export function cascadeGridChild(
  below: GridChildSettings | undefined,
  rule: Partial<GridChildSettings> | undefined,
): GridChildSettings | undefined {
  if (!rule) return below;
  const out: GridChildSettings = { ...(below ?? DEFAULT_GRID_CHILD_SETTINGS) };
  for (const field of ["justifySelf", "alignSelf", "order"] as const)
    if (rule[field] !== undefined) Object.assign(out, { [field]: rule[field] });
  const neutral = () => {
    out.columnStart = DEFAULT_GRID_CHILD_SETTINGS.columnStart;
    out.columnSpan = DEFAULT_GRID_CHILD_SETTINGS.columnSpan;
    out.rowStart = DEFAULT_GRID_CHILD_SETTINGS.rowStart;
    out.rowSpan = DEFAULT_GRID_CHILD_SETTINGS.rowSpan;
    delete out.columnEnd;
    delete out.rowEnd;
  };
  if (rule.area !== undefined) {
    out.area = rule.area;
    neutral();
    return out;
  }
  if (!GRID_LINE_FIELDS.some((field) => rule[field] !== undefined)) return out;
  if (out.area !== undefined) {
    delete out.area;
    neutral();
  }
  for (const [start, span, end] of [COLUMN_PLACEMENT_FIELDS, ROW_PLACEMENT_FIELDS]) {
    const startValue = rule[start];
    if (startValue !== undefined) out[start] = startValue;
    const endValue = rule[end];
    const spanValue = rule[span];
    if (endValue !== undefined) {
      out[end] = endValue;
      out[span] = 1;
    } else if (spanValue !== undefined) {
      out[span] = spanValue;
      delete out[end];
    }
  }
  return out;
}

/** `existing` with a patch applied: removals delete the state's own field, set fields are stored (axes merged). Empty → undefined. */
function applyToPartial<T extends object>(existing: Partial<T> | undefined, patch: LayoutRecordPatch<T>): Partial<T> | undefined {
  const out: Record<string, unknown> = { ...existing };
  for (const key of patch.remove ?? []) delete out[String(key)];
  for (const [key, value] of Object.entries(patch.set ?? {})) {
    if (AXIS_FIELDS.has(key) && isPlainObject(value)) {
      const axes: Record<string, unknown> = isPlainObject(out[key]) ? { ...out[key] } : {};
      for (const [axis, axisValue] of Object.entries(value)) {
        if (axisValue === undefined) delete axes[axis];
        else axes[axis] = axisValue;
      }
      if (Object.keys(axes).length > 0) out[key] = axes;
      else delete out[key];
    } else if (value === undefined) delete out[key];
    else out[key] = value;
  }
  if (Object.keys(out).length === 0) return undefined;
  return Object.assign<Partial<T>, Record<string, unknown>>({}, out);
}

/** A record's write as the state's partial record. */
function partialFrom<T extends object>(before: T, after: T, existing: Partial<T> | undefined, touched: readonly string[] | undefined): Partial<T> | undefined {
  // The auto flow is one CSS property: a touched part of it ("autoFlow.dense") stores the whole value.
  const fields = touched?.map((entry) => (entry.startsWith("autoFlow.") ? "autoFlow" : entry));
  const patch = withTouched(diffLayoutRecords(before, after, AXIS_FIELDS), after, fields);
  if (!patch.set && !patch.remove) return existing;
  return applyToPartial(existing, patch);
}

export type RuleLayoutResult<T> = { ok: true; value: T | undefined } | { ok: false; reason: string };

/**
 * The rule's container layout after a state write: `before` / `after` are
 * the completed records the command saw and produced (projectNodeForCondition).
 * A changed display mode, or a removed layout, is refused.
 */
export function ruleFlowLayoutFrom(
  node: EditorElementNode,
  before: FlowLayoutSettings | undefined,
  after: FlowLayoutSettings | undefined,
  existing: RuleFlowLayout | undefined,
  touched: LayoutTouched | undefined,
): RuleLayoutResult<RuleFlowLayout> {
  const defaultDisplay = getFlowLayoutSettings(node).display;
  const displayBefore = before?.display ?? defaultDisplay;
  const displayAfter = after?.display ?? defaultDisplay;
  if (displayBefore !== displayAfter || (before !== undefined && after === undefined)) return { ok: false, reason: STATE_DISPLAY_REFUSAL };
  const flex = partialFrom<FlexContainerSettings>(
    getFlexContainerSettings({ flowLayout: before }),
    getFlexContainerSettings({ flowLayout: after }),
    existing?.flex,
    touched?.flex,
  );
  const grid = partialFrom<GridContainerSettings>(
    getGridContainerSettings({ flowLayout: before }),
    getGridContainerSettings({ flowLayout: after }),
    existing?.grid,
    touched?.grid,
  );
  if (!flex && !grid) return { ok: true, value: undefined };
  return { ok: true, value: { ...(flex ? { flex } : {}), ...(grid ? { grid } : {}) } };
}

export function ruleFlexChildFrom(
  before: FlexChildSettings | undefined,
  after: FlexChildSettings | undefined,
  existing: Partial<FlexChildSettings> | undefined,
  touched: readonly string[] | undefined,
): Partial<FlexChildSettings> | undefined {
  // A removed record (BC-05.2 "Reset flex item") in a state removes the state's own record (back to Default).
  // BC-17.7.E.1.1: only a whole-record reset (nothing touched) — a touched edit whose result equals the model
  // default (a Default-mode write drops such a record) is the state's own explicit values.
  if (before !== undefined && after === undefined && !touched?.length) return undefined;
  return partialFrom(before ?? DEFAULT_FLEX_CHILD_SETTINGS, after ?? DEFAULT_FLEX_CHILD_SETTINGS, existing, touched);
}

export function ruleGridChildFrom(
  before: GridChildSettings | undefined,
  after: GridChildSettings | undefined,
  existing: Partial<GridChildSettings> | undefined,
  touched: readonly string[] | undefined,
): Partial<GridChildSettings> | undefined {
  if (before !== undefined && after === undefined && !touched?.length) return undefined;
  return partialFrom(before ?? DEFAULT_GRID_CHILD_SETTINGS, after ?? DEFAULT_GRID_CHILD_SETTINGS, existing, touched);
}

/** The touched fields of a layout patch (every set or removed field is an explicit edit; nested parts as "field.part"). */
export function touchedOfPatch<T extends object>(patch: LayoutRecordPatch<T>): string[] {
  const out: string[] = (patch.remove ?? []).map(String);
  for (const [key, value] of Object.entries(patch.set ?? {})) {
    if ((AXIS_FIELDS.has(key) || key === "autoFlow") && isPlainObject(value)) {
      if (key === "autoFlow") out.push(key);
      else for (const part of Object.keys(value)) out.push(`${key}.${part}`);
    } else out.push(key);
  }
  return out;
}

/** The touched fields of a layout section write, per record (BC-17.7.E: what a state keeps even when unchanged). */
export function layoutTouchedOf(write: LayoutPatchWrite): LayoutTouched {
  switch (write.kind) {
    case "flexContainer":
      return { flex: touchedOfPatch(write.patch) };
    case "gridContainer":
      return { grid: touchedOfPatch(write.patch) };
    case "flexChild":
      return { flexChild: touchedOfPatch(write.patch) };
    case "gridChild":
      return { gridChild: touchedOfPatch(write.patch) };
  }
}

/** A node with a rule's partial layout records laid over its own (projected) records — pasting a copied rule. */
export function withRuleLayoutGroups(
  node: EditorElementNode,
  groups: { flowLayout?: RuleFlowLayout; flexChild?: Partial<FlexChildSettings>; gridChild?: Partial<GridChildSettings> },
): EditorElementNode {
  const next: EditorElementNode = { ...node };
  if (groups.flowLayout) {
    const flowLayout = completeRuleFlowLayout(node, groups.flowLayout);
    if (flowLayout) next.flowLayout = flowLayout;
  }
  if (groups.flexChild) next.flexChild = completeRuleFlexChild(node, groups.flexChild);
  if (groups.gridChild) next.gridChild = completeRuleGridChild(node, groups.gridChild);
  return next;
}

/** Every field a rule's partial layout records set (a pasted rule keeps them all, even where equal to Default). */
export function touchedOfRuleGroups(groups: {
  flowLayout?: RuleFlowLayout;
  flexChild?: Partial<FlexChildSettings>;
  gridChild?: Partial<GridChildSettings>;
}): LayoutTouched {
  const fieldsOf = (record: object | undefined): string[] => {
    if (!record) return [];
    const out: string[] = [];
    for (const [key, value] of Object.entries(record)) {
      if (value === undefined) continue;
      if (AXIS_FIELDS.has(key) && isPlainObject(value)) for (const part of Object.keys(value)) out.push(`${key}.${part}`);
      else out.push(key);
    }
    return out;
  };
  return {
    flex: fieldsOf(groups.flowLayout?.flex),
    grid: fieldsOf(groups.flowLayout?.grid),
    flexChild: fieldsOf(groups.flexChild),
    gridChild: fieldsOf(groups.gridChild),
  };
}
