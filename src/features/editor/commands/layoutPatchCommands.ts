import {
  setFlexChildSettings,
  setFlexContainerSettings,
  setGridChildSettings,
  setGridContainerSettings,
} from "@/features/editor/commands/flowLayoutCommands";
import {
  flexChildSchema,
  flexContainerSettingsSchema,
  gridChildSchema,
  gridContainerSettingsSchema,
} from "@/features/editor/schemas/editorDocumentSchema";
import { layoutSettingsRefusal } from "@/features/editor/rules/layoutSettingsValidation";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  DEFAULT_FLEX_CHILD_SETTINGS,
  DEFAULT_GRID_CHILD_SETTINGS,
  DEFAULT_GRID_SETTINGS,
  getFlexContainerSettings,
  getGridContainerSettings,
  type FlexChildSettings,
  type FlexContainerSettings,
  type GridChildSettings,
  type GridContainerSettings,
} from "@/features/editor/types/flowLayout";
import { clampGridChildPlacement } from "@/features/editor/utils/clampGridChildPlacement";
import { applyGridPreset, type GridLayoutPresetId } from "@/features/editor/utils/gridTemplateEditing";
import { findNodeById, findParentId } from "@/features/editor/utils/findNodeById";

/*
 * BC-17.7.C.1 (C-QA-02) — per-field Flexbox/Grid edits for a multi-
 * selection. A bulk edit changes ONLY the fields the user edited: each
 * destination's own record is the base, the edited fields are merged into
 * it, every other field (and its representation — a preset count, a typed
 * list, entry ids) is kept. `template` and `subgrid` merge per axis, so
 * editing the column tracks never touches the row tracks.
 *
 * Every destination's merged record is validated with the saved-file
 * schema (QA-04) BEFORE anything is written; one invalid destination
 * refuses the whole edit (no partial write, no history). Whole-record
 * replacement stays reserved for the explicit operations whose approved
 * semantics require it (a layout preset's track structure, "Use X's layout
 * on all", a section reset).
 */

/** Grid fields made of independent parts, merged one level deep (template/subgrid axes; auto-flow direction and dense). */
type NestedKey = "template" | "subgrid" | "autoFlow";

/** The fields a patch sets: a nested field lists only the parts it changes (an own part set to undefined removes it). */
export type LayoutPatchSet<T> = { [K in keyof T]?: K extends NestedKey ? Partial<NonNullable<T[K]>> : T[K] };

/** Fields to set (merged into each destination's record) and fields to remove. */
export interface LayoutRecordPatch<T> {
  set?: LayoutPatchSet<T>;
  remove?: readonly (keyof T)[];
}

export type LayoutPatchWrite =
  | { kind: "flexContainer"; patch: LayoutRecordPatch<FlexContainerSettings> }
  | { kind: "gridContainer"; patch: LayoutRecordPatch<GridContainerSettings> }
  | { kind: "flexChild"; patch: LayoutRecordPatch<FlexChildSettings> }
  | { kind: "gridChild"; patch: LayoutRecordPatch<GridChildSettings> };

/** Grid fields that are objects of independent parts: merged one level deep (an own property set to undefined removes that part). */
const NESTED_GRID_FIELDS: ReadonlySet<string> = new Set<NestedKey>(["template", "subgrid", "autoFlow"]);
/** The base a nested part merges into when the destination has none (auto-flow's direction is required). */
const NESTED_BASE: Readonly<Record<string, object>> = { autoFlow: { direction: "row" } };

function stable(value: unknown): string {
  if (value === undefined) return "undefined";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  const entries = Object.entries(value)
    .filter(([, child]) => child !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, child]) => `${JSON.stringify(key)}:${stable(child)}`).join(",")}}`;
}

/** An object's own entries merged into `base`; an own entry whose value is undefined deletes that key. Empty → undefined. */
function mergeAxes(base: object | undefined, patch: object): Record<string, unknown> | undefined {
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete out[key];
    else out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** `base` with `patch` applied — removals first, then the set fields (nested axes merged) — as a plain record. */
function mergeRecord<T extends object>(base: T, patch: LayoutRecordPatch<T>, nested: ReadonlySet<string>): Record<string, unknown> {
  const out: Record<string, unknown> = Object.fromEntries(Object.entries(base));
  for (const key of patch.remove ?? []) delete out[String(key)];
  for (const [key, value] of Object.entries(patch.set ?? {})) {
    if (nested.has(key) && value !== null && typeof value === "object" && !Array.isArray(value)) {
      const current = out[key];
      const merged = mergeAxes(typeof current === "object" && current !== null ? current : NESTED_BASE[key], value);
      if (merged) out[key] = merged;
      else delete out[key];
    } else if (value === undefined) delete out[key];
    else out[key] = value;
  }
  return out;
}

/**
 * The fields of `next` that differ from `current` (structural equality):
 * changed or added fields are set, missing ones removed; a nested grid
 * field (template / subgrid) lists only its changed axes.
 */
export function diffLayoutRecords<T extends object>(current: T, next: T, nested: ReadonlySet<string> = NESTED_GRID_FIELDS): LayoutRecordPatch<T> {
  const set: Record<string, unknown> = {};
  const remove: string[] = [];
  const keys = new Set([...Object.keys(current), ...Object.keys(next)]);
  const currentRecord: Record<string, unknown> = Object.fromEntries(Object.entries(current));
  const nextRecord: Record<string, unknown> = Object.fromEntries(Object.entries(next));
  for (const key of keys) {
    const before = currentRecord[key];
    const after = nextRecord[key];
    if (stable(before) === stable(after)) continue;
    if (after === undefined) {
      remove.push(key);
      continue;
    }
    if (nested.has(key) && typeof after === "object" && after !== null && !Array.isArray(after)) {
      const beforeAxes: Record<string, unknown> = typeof before === "object" && before !== null ? { ...before } : {};
      const afterAxes: Record<string, unknown> = { ...after };
      const axes: Record<string, unknown> = {};
      for (const axis of new Set([...Object.keys(beforeAxes), ...Object.keys(afterAxes)]))
        if (stable(beforeAxes[axis]) !== stable(afterAxes[axis])) axes[axis] = afterAxes[axis];
      set[key] = axes;
      continue;
    }
    set[key] = after;
  }
  return toPatch(current, next, set, remove);
}

/** The untyped diff as a patch of T: every key came from Object.keys of `current` or `next`, which the guard re-checks. */
function toPatch<T extends object>(current: T, next: T, set: Record<string, unknown>, remove: readonly string[], extraKeys: readonly string[] = []): LayoutRecordPatch<T> {
  // `extraKeys`: fields a control explicitly touched (they may be absent from both records, e.g. a removal on the shown element).
  const isOwnKey = (key: string): key is Extract<keyof T, string> => Object.hasOwn(current, key) || Object.hasOwn(next, key) || extraKeys.some((entry) => entry.split(".")[0] === key);
  const patch: LayoutRecordPatch<T> = {};
  if (Object.keys(set).length > 0) patch.set = Object.assign<LayoutPatchSet<T>, Record<string, unknown>>({}, set);
  const typedRemove = remove.filter(isOwnKey);
  if (typedRemove.length > 0) patch.remove = typedRemove;
  return patch;
}

/** Whether the patch changes nothing. */
export function isEmptyLayoutPatch<T extends object>(patch: LayoutRecordPatch<T>): boolean {
  return Object.keys(patch.set ?? {}).length === 0 && (patch.remove?.length ?? 0) === 0;
}

type MergedRecord =
  | { kind: "flexContainer"; record: FlexContainerSettings | null }
  | { kind: "gridContainer"; record: GridContainerSettings | null }
  | { kind: "flexChild"; record: FlexChildSettings | undefined | null }
  | { kind: "gridChild"; record: GridChildSettings | undefined | null };

/** A child record back at its defaults with no extension field is removed (BC-05.2), as the single-element sections do. */
function atDefault(record: object, defaults: object): boolean {
  return stable(record) === stable(defaults);
}

/**
 * The record `write` produces on one destination, typed through the
 * saved-file schema (null: the merged record is invalid — the refusal
 * explains why). A grid item is clamped to its own parent's grid, exactly
 * as a direct write is.
 */
function mergedRecordFor(root: EditorElementNode, id: string, write: LayoutPatchWrite): MergedRecord {
  const node = findNodeById(root, id);
  if (!node) return { kind: write.kind, record: null };
  switch (write.kind) {
    case "flexContainer": {
      const parsed = flexContainerSettingsSchema.safeParse(mergeRecord(getFlexContainerSettings(node), write.patch, NESTED_GRID_FIELDS));
      return { kind: "flexContainer", record: parsed.success ? parsed.data : null };
    }
    case "gridContainer": {
      const parsed = gridContainerSettingsSchema.safeParse(mergeRecord(getGridContainerSettings(node), write.patch, NESTED_GRID_FIELDS));
      return { kind: "gridContainer", record: parsed.success ? parsed.data : null };
    }
    case "flexChild": {
      const parsed = flexChildSchema.safeParse(mergeRecord(node.flexChild ?? DEFAULT_FLEX_CHILD_SETTINGS, write.patch, NESTED_GRID_FIELDS));
      if (!parsed.success) return { kind: "flexChild", record: null };
      return { kind: "flexChild", record: atDefault(parsed.data, DEFAULT_FLEX_CHILD_SETTINGS) ? undefined : parsed.data };
    }
    case "gridChild": {
      const parsed = gridChildSchema.safeParse(mergeRecord(node.gridChild ?? DEFAULT_GRID_CHILD_SETTINGS, write.patch, NESTED_GRID_FIELDS));
      if (!parsed.success) return { kind: "gridChild", record: null };
      const parentId = findParentId(root, id);
      const parent = parentId ? findNodeById(root, parentId) : undefined;
      const clamped = parent ? clampGridChildPlacement(parsed.data, getGridContainerSettings(parent)) : parsed.data;
      return { kind: "gridChild", record: atDefault(clamped, DEFAULT_GRID_CHILD_SETTINGS) ? undefined : clamped };
    }
  }
}

/** The raw merged value of one destination (for the refusal message when it doesn't parse). */
function rawMergedFor(root: EditorElementNode, id: string, write: LayoutPatchWrite): unknown {
  const node = findNodeById(root, id);
  if (!node) return undefined;
  switch (write.kind) {
    case "flexContainer":
      return mergeRecord(getFlexContainerSettings(node), write.patch, NESTED_GRID_FIELDS);
    case "gridContainer":
      return mergeRecord(getGridContainerSettings(node), write.patch, NESTED_GRID_FIELDS);
    case "flexChild":
      return mergeRecord(node.flexChild ?? DEFAULT_FLEX_CHILD_SETTINGS, write.patch, NESTED_GRID_FIELDS);
    case "gridChild":
      return mergeRecord(node.gridChild ?? DEFAULT_GRID_CHILD_SETTINGS, write.patch, NESTED_GRID_FIELDS);
  }
}

/**
 * null when every destination accepts the patch; otherwise the notice
 * (the first refusing destination's reason). Checked before any write.
 */
export function layoutPatchRefusal(root: EditorElementNode, ids: readonly string[], write: LayoutPatchWrite): string | null {
  for (const id of ids) {
    if (!findNodeById(root, id)) continue;
    const merged = mergedRecordFor(root, id, write);
    if (merged.record === null) {
      const refusal = layoutSettingsRefusal(write.kind, rawMergedFor(root, id, write));
      return refusal ?? `That ${write.kind} setting isn't valid. Nothing changed.`;
    }
  }
  return null;
}

/** Applies a validated patch to every destination (call layoutPatchRefusal first). */
export function applyLayoutPatch(root: EditorElementNode, ids: readonly string[], write: LayoutPatchWrite): EditorElementNode {
  let next = root;
  for (const id of ids) {
    if (!findNodeById(next, id)) continue;
    const merged = mergedRecordFor(next, id, write);
    switch (merged.kind) {
      case "flexContainer":
        if (merged.record) next = setFlexContainerSettings(next, id, merged.record);
        break;
      case "gridContainer":
        if (merged.record) next = setGridContainerSettings(next, id, merged.record);
        break;
      case "flexChild":
        if (merged.record !== null) next = setFlexChildSettings(next, id, merged.record);
        break;
      case "gridChild":
        if (merged.record !== null) next = setGridChildSettings(next, id, merged.record);
        break;
    }
  }
  return next;
}

/**
 * C-QA-02 / D6: a single-selection section shown for a uniform multi-
 * selection (InspectorSectionFanOut) computes the WHOLE next record from
 * the element it shows. That record is turned back into the edit: the
 * fields that differ from the shown element's current record. Returns null
 * for keys that aren't a layout record, for a record removal (a section
 * reset: whole removal is the approved semantics) and for an invalid value
 * (the regular path refuses it with its own notice).
 */
export function fanOutLayoutPatch(root: EditorElementNode, shownId: string, key: string, value: unknown, touched?: readonly string[]): LayoutPatchWrite | null {
  const shown = findNodeById(root, shownId);
  if (!shown || value === undefined) return null;
  switch (key) {
    case "flexContainer": {
      const parsed = flexContainerSettingsSchema.safeParse(value);
      return parsed.success ? { kind: "flexContainer", patch: withTouched(diffLayoutRecords(getFlexContainerSettings(shown), parsed.data), parsed.data, touched) } : null;
    }
    case "gridContainer": {
      const parsed = gridContainerSettingsSchema.safeParse(value);
      return parsed.success ? { kind: "gridContainer", patch: withTouched(diffLayoutRecords(getGridContainerSettings(shown), parsed.data), parsed.data, touched) } : null;
    }
    case "flexChild": {
      const parsed = flexChildSchema.safeParse(value);
      return parsed.success ? { kind: "flexChild", patch: withTouched(diffLayoutRecords(shown.flexChild ?? DEFAULT_FLEX_CHILD_SETTINGS, parsed.data), parsed.data, touched) } : null;
    }
    case "gridChild": {
      const parsed = gridChildSchema.safeParse(value);
      return parsed.success ? { kind: "gridChild", patch: withTouched(diffLayoutRecords(shown.gridChild ?? DEFAULT_GRID_CHILD_SETTINGS, parsed.data), parsed.data, touched) } : null;
    }
    default:
      return null;
  }
}

/**
 * C.1.1 (C1-QA-02): the fields the control explicitly wrote are part of the
 * edit even when the shown element already had that value — choosing the
 * primary's existing value must still reach every other element (e.g. a
 * preset count chosen while another grid holds the equivalent typed list).
 * A touched entry is a field name, or "field.part" for a nested field
 * (template.columns, subgrid.rows, autoFlow.dense…); the value written is
 * the one in `next` (absent = removed). Untouched fields stay diff-only, so
 * nothing else is copied from the shown element.
 */
export function withTouched<T extends object>(patch: LayoutRecordPatch<T>, next: T, touched: readonly string[] | undefined): LayoutRecordPatch<T> {
  if (!touched || touched.length === 0) return patch;
  const nextRecord: Record<string, unknown> = Object.fromEntries(Object.entries(next));
  const set: Record<string, unknown> = { ...patch.set };
  const remove = new Set<string>((patch.remove ?? []).map(String));
  for (const entry of touched) {
    const [field, part] = entry.split(".");
    if (part !== undefined) {
      const current = nextRecord[field];
      const nested: Record<string, unknown> = typeof set[field] === "object" && set[field] !== null ? { ...set[field] } : {};
      nested[part] = typeof current === "object" && current !== null ? Object.fromEntries(Object.entries(current))[part] : undefined;
      set[field] = nested;
      remove.delete(field);
      continue;
    }
    if (nextRecord[field] === undefined) {
      delete set[field];
      remove.add(field);
    } else {
      set[field] = nextRecord[field];
      remove.delete(field);
    }
  }
  // BC-17.7.E.1.1: a removal the diff found (e.g. the named area a pasted line placement replaces) is part of the
  // edit too — dropping it would leave an area and lines in one record (refused by the schema).
  const diffRemoved = new Set((patch.remove ?? []).map(String));
  return toPatch(
    next,
    next,
    set,
    [...remove].filter((field) => diffRemoved.has(field) || Object.hasOwn(nextRecord, field) || touched.some((entry) => entry === field)),
    [...touched, ...diffRemoved],
  );
}

/**
 * A layout preset on several grids: the approved preset semantics (replace
 * the track structure — template, areas and subgrid — and keep everything
 * else) as a patch, so each grid keeps its own gaps, flow and alignment.
 */
export function gridPresetPatch(presetId: GridLayoutPresetId): LayoutRecordPatch<GridContainerSettings> {
  const shaped = applyGridPreset(DEFAULT_GRID_SETTINGS, presetId);
  const set: LayoutPatchSet<GridContainerSettings> = { columns: shaped.columns, rows: shaped.rows };
  if (shaped.template) set.template = shaped.template;
  if (shaped.areas) set.areas = shaped.areas;
  return { remove: ["template", "areas", "subgrid"], set };
}
