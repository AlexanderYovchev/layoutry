// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  cascadeGridChild,
  completeRuleFlexChild,
  completeRuleFlowLayout,
  layoutTouchedOf,
  ruleFlexChildFrom,
  ruleFlowLayoutFrom,
  ruleGridChildFrom,
  STATE_DISPLAY_REFUSAL,
  touchedOfRuleGroups,
} from "@/features/editor/commands/ruleLayoutRecords";
import {
  projectNodeForCondition,
  resetRuleLayoutFields,
  ruleLayoutFields,
  snapshotOfRuleGroups,
  stateSnapshotOf,
} from "@/features/editor/commands/stateStylingCommands";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { FlowLayoutSettings } from "@/features/editor/types/flowLayout";

const HOVER = { self: ["hover" as const] };
const grid: FlowLayoutSettings = {
  display: "grid",
  grid: {
    columns: 2,
    rows: "auto",
    rowGap: 0,
    columnGap: 0,
    template: { rows: [{ id: "r", kind: "track", size: { kind: "fr", fr: 1 } }] },
  },
};
const container: EditorElementNode = { id: "g", tag: "div", children: [], flowLayout: grid };

describe("BC-17.7.E rule layout records: completion and write-back", () => {
  it("a state's partial grid is completed from Default, template merged per axis", () => {
    const completed = completeRuleFlowLayout(container, {
      grid: { justifyItems: "center", template: { columns: [{ id: "c", kind: "track", size: { kind: "fr", fr: 2 } }] } },
    });
    expect(completed?.display).toBe("grid");
    expect(completed?.grid?.columns).toBe(2);
    expect(completed?.grid?.justifyItems).toBe("center");
    expect(completed?.grid?.template?.rows).toEqual(grid.grid?.template?.rows);
    expect(completed?.grid?.template?.columns).toHaveLength(1);
  });

  it("write-back keeps only the changed field (one axis of the template), plus touched fields", () => {
    const before = completeRuleFlowLayout(container, undefined);
    const after: FlowLayoutSettings = {
      ...grid,
      grid: { ...grid.grid!, rowGap: 8, template: { ...grid.grid!.template, columns: [{ id: "c", kind: "track", size: { kind: "fr", fr: 3 } }] } },
    };
    const result = ruleFlowLayoutFrom(container, before, after, undefined, { grid: ["columns"] });
    expect(result).toEqual({
      ok: true,
      value: { grid: { rowGap: 8, columns: 2, template: { columns: [{ id: "c", kind: "track", size: { kind: "fr", fr: 3 } }] } } },
    });
  });

  it("a display change or a removed layout is refused", () => {
    const before = completeRuleFlowLayout(container, undefined);
    expect(ruleFlowLayoutFrom(container, before, { display: "flex" }, undefined, undefined)).toEqual({ ok: false, reason: STATE_DISPLAY_REFUSAL });
    expect(ruleFlowLayoutFrom(container, before, undefined, undefined, undefined)).toEqual({ ok: false, reason: STATE_DISPLAY_REFUSAL });
  });

  it("a touched auto-flow part keeps the whole grid-auto-flow value (one CSS property)", () => {
    const before = completeRuleFlowLayout(container, undefined);
    const after: FlowLayoutSettings = { ...grid, grid: { ...grid.grid!, autoFlow: { direction: "row", dense: true } } };
    const result = ruleFlowLayoutFrom(container, before, after, undefined, { grid: ["autoFlow.dense"] });
    expect(result).toEqual({ ok: true, value: { grid: { autoFlow: { direction: "row", dense: true } } } });
  });

  it("Flex / Grid item: undefined Default counts as the model default; Reset removes the state's record", () => {
    const item: EditorElementNode = { id: "i", tag: "div" };
    expect(completeRuleFlexChild(item, { grow: 2 })).toEqual({ grow: 2, shrink: 1, basis: "auto", alignSelf: "auto" });
    expect(ruleFlexChildFrom(undefined, { grow: 2, shrink: 1, basis: "auto", alignSelf: "auto" }, undefined, undefined)).toEqual({ grow: 2 });
    expect(ruleFlexChildFrom({ grow: 2, shrink: 1, basis: "auto", alignSelf: "auto" }, undefined, { grow: 2 }, undefined)).toBeUndefined();
    expect(ruleGridChildFrom(undefined, { columnStart: "auto", columnSpan: 2, rowStart: "auto", rowSpan: 1 }, undefined, undefined)).toEqual({ columnSpan: 2 });
  });

  it("touched helpers name every written field (nested axes as field.part)", () => {
    expect(layoutTouchedOf({ kind: "gridContainer", patch: { set: { template: { columns: [] } }, remove: ["areas"] } })).toEqual({ grid: ["areas", "template.columns"] });
    expect(touchedOfRuleGroups({ flowLayout: { flex: { direction: "column" } }, gridChild: { area: "main" } })).toEqual({ flex: ["direction"], grid: [], flexChild: [], gridChild: ["area"] });
  });
});

describe("BC-17.7.E projection, field resets and clipboard shapes", () => {
  const withRule = (groups: NonNullable<EditorElementNode["styleRules"]>[number]["groups"]): EditorElementNode => ({
    ...container,
    flowOffset: { x: 4, y: 0 },
    styleRules: [{ id: "h", target: "element", condition: HOVER, groups }],
  });

  it("the projected state shows completed layout records and no Default resize shift", () => {
    const projected = projectNodeForCondition(withRule({ flowLayout: { grid: { rowGap: 4 } } }), HOVER);
    expect(projected.flowLayout?.grid?.rowGap).toBe(4);
    expect(projected.flowLayout?.grid?.columns).toBe(2);
    expect(projected.flowOffset).toBeUndefined();
  });

  it("a field reset removes the state's field (and an emptied rule)", () => {
    const node = withRule({ flowLayout: { grid: { rowGap: 4, template: { columns: [] } } } });
    expect(ruleLayoutFields(node, HOVER, "grid")).toEqual(["rowGap", "template", "template.columns"]);
    const page: EditorElementNode = { id: "page-root", tag: "page", children: [node] };
    const once = resetRuleLayoutFields(page, ["g"], HOVER, "grid", ["template.columns"]);
    expect(once.children?.[0].styleRules?.[0].groups).toEqual({ flowLayout: { grid: { rowGap: 4 } } });
    const twice = resetRuleLayoutFields(once, ["g"], HOVER, "grid", ["rowGap"]);
    expect(twice.children?.[0].styleRules).toBeUndefined();
  });

  it("a state's Size snapshot keeps width / height / aspect ratio; a px box travels as a Flow size; a Free source's box is dropped", () => {
    const snapshot = { size: { box: { width: 10, height: 20 }, aspectRatio: { mode: "ratio" as const, width: 1, height: 1 } } };
    expect(stateSnapshotOf(snapshot).size).toEqual({
      flowSize: { width: { value: 10, unit: "px" }, height: { value: 20, unit: "px" } },
      aspectRatio: { mode: "ratio", width: 1, height: 1 },
    });
    expect(stateSnapshotOf(snapshot, { freeChildSource: true }).size).toEqual({ aspectRatio: { mode: "ratio", width: 1, height: 1 } });
    expect(stateSnapshotOf({ layout: { mode: "free", childResizePolicy: "clamp" } })).toEqual({});
  });

  it("a rule's groups as a snapshot carry its size; its partial layout records are pasted separately", () => {
    expect(snapshotOfRuleGroups({ size: { width: { value: 5, unit: "rem" } }, flexChild: { grow: 1 } })).toEqual({
      size: { flowSize: { width: { value: 5, unit: "rem" } } },
    });
  });
});

describe("BC-17.7.E.1.1 E1-QA-03: cascadeGridChild — placement composes field by field", () => {
  const LINES = { columnStart: 1, columnSpan: 1, rowStart: 2, rowSpan: 1 } as const;
  const AREA = { area: "hero", columnStart: "auto", columnSpan: 1, rowStart: "auto", rowSpan: 1 } as const;

  it("a start and a span from different layers both apply; the other axis is untouched", () => {
    const hover = cascadeGridChild(LINES, { columnStart: 2 });
    expect(cascadeGridChild(hover, { columnSpan: 3 })).toEqual({ columnStart: 2, columnSpan: 3, rowStart: 2, rowSpan: 1 });
  });

  it("span and end line are one edge: the higher layer's representation wins; within a record the end line wins", () => {
    expect(cascadeGridChild({ ...LINES, columnEnd: 4 }, { columnSpan: 2 })).toEqual({ columnStart: 1, columnSpan: 2, rowStart: 2, rowSpan: 1 });
    expect(cascadeGridChild({ ...LINES, columnSpan: 3 }, { columnEnd: 5 })).toEqual({ columnStart: 1, columnSpan: 1, columnEnd: 5, rowStart: 2, rowSpan: 1 });
    expect(cascadeGridChild(LINES, { columnSpan: 4, columnEnd: 6 })).toMatchObject({ columnSpan: 1, columnEnd: 6 });
  });

  it("values are never clamped (a span past the explicit grid stays as authored)", () => {
    expect(cascadeGridChild(LINES, { columnStart: 40, columnSpan: 99 })).toMatchObject({ columnStart: 40, columnSpan: 99 });
  });

  it("an explicit Auto start overrides a lower line start; an absent field inherits", () => {
    expect(cascadeGridChild({ ...LINES, columnStart: 3 }, { columnStart: "auto" })).toMatchObject({ columnStart: "auto", rowStart: 2 });
    expect(cascadeGridChild({ ...LINES, columnStart: 3 }, { rowSpan: 2 })).toMatchObject({ columnStart: 3, rowSpan: 2 });
  });

  it("an area places the whole item (neutral lines); lines over an area start from neutral, never from the lines the area replaced", () => {
    expect(cascadeGridChild({ ...LINES, columnEnd: 3 }, { area: "hero" })).toEqual(AREA);
    expect(cascadeGridChild({ ...AREA }, { columnStart: 3 })).toEqual({ columnStart: 3, columnSpan: 1, rowStart: "auto", rowSpan: 1 });
  });

  it("the Lines operation (explicit auto / span 1 on both axes) turns an area below into automatic lines", () => {
    expect(cascadeGridChild({ ...AREA }, { columnStart: "auto", columnSpan: 1, rowStart: "auto", rowSpan: 1 })).toEqual({
      columnStart: "auto",
      columnSpan: 1,
      rowStart: "auto",
      rowSpan: 1,
    });
  });

  it("self alignment and order are separate fields, kept across a placement change", () => {
    expect(cascadeGridChild({ ...LINES, justifySelf: "center" }, { area: "hero", order: 2 })).toMatchObject({ area: "hero", justifySelf: "center", order: 2 });
  });
});
