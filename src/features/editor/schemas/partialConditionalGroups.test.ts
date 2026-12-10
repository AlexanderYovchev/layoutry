// @vitest-environment node
import { describe, expect, it } from "vitest";
import { applyInCondition } from "@/features/editor/commands/stateStylingCommands";
import { applySectionSettings } from "@/features/editor/commands/sectionSettingsCommands";
import { resetStyling } from "@/features/editor/commands/styleResetCommands";
import { editorElementNodeSchema } from "@/features/editor/schemas/editorDocumentSchema";
import type { EditorElementNode } from "@/features/editor/types/document";
import type {
  StyleRule,
  StyleRuleGroups,
} from "@/features/editor/types/styleRules";
import { parseProjectFile } from "@/features/project/utils/parseProjectFile";
import {
  createProjectMetadata,
  serializeProject,
} from "@/features/project/utils/serializeProject";

/*
 * BC-17.7.A.1 (A-QA-02) — partial conditional groups.
 *
 * Three levels: (1) each field is validated strictly; (2) a rule is a
 * PARTIAL group — it holds only the fields it overrides, and the
 * one-owner-per-longhand rules apply within that rule only; (3) effective
 * applicability is the per-property cascade of Default + matching rules —
 * a conditional end line over a Default span (or an area over Default
 * start lines, or subgrid over a Default template) is two declarations of
 * the same longhand, resolved by rank, never rejected, never copied, never
 * deleted (findGridChildProblem documents the contract). These rules are
 * persisted-only until BC-17.7.E: state edits and section resets carry
 * them through untouched; deleting a whole state rule removes them.
 */

const hover = { self: ["hover" as const] };
const rule = (
  id: string,
  groups: StyleRuleGroups,
  condition: StyleRule["condition"] = hover,
): StyleRule => ({
  id,
  target: "element",
  condition,
  groups,
});
const gridParent = (
  child: EditorElementNode,
  grid: Record<string, unknown> = {},
): EditorElementNode => ({
  id: "page-root",
  tag: "page",
  children: [
    {
      id: "g",
      tag: "div",
      flowLayout: {
        display: "grid",
        grid: { columns: 3, rows: "auto", rowGap: 0, columnGap: 0, ...grid },
      },
      children: [child],
    },
  ],
});
const item = (
  gridChild: Record<string, unknown> | undefined,
  rules: StyleRule[],
): EditorElementNode => ({
  id: "item",
  tag: "div",
  children: [],
  ...(gridChild
    ? {
        gridChild: {
          columnStart: 1,
          columnSpan: 1,
          rowStart: 1,
          rowSpan: 1,
          ...gridChild,
        },
      }
    : {}),
  ...(rules.length > 0 ? { styleRules: rules } : {}),
});
const valid = (node: unknown) =>
  editorElementNodeSchema.safeParse(node).success;
const metadata = createProjectMetadata({
  name: "Partial",
  now: new Date("2026-12-01T00:00:00.000Z"),
});
function roundTrip(document: EditorElementNode): EditorElementNode {
  const parsed = parseProjectFile(serializeProject({ metadata, document }));
  if (!parsed.ok)
    throw new Error(`${parsed.error.message} @ ${parsed.error.path}`);
  return parsed.project.document;
}

describe("A-QA-02: valid partial conditional groups validate and round-trip on their own", () => {
  const scenarios: [string, EditorElementNode][] = [
    [
      "Default placement + conditional columnEnd",
      gridParent(
        item({ columnStart: 2 }, [rule("r1", { gridChild: { columnEnd: 4 } })]),
      ),
    ],
    [
      "conditional rowEnd",
      gridParent(item({}, [rule("r1", { gridChild: { rowEnd: -1 } })])),
    ],
    [
      "conditional area placement over Default start lines",
      gridParent(
        item({ columnStart: 2, rowStart: 2 }, [
          rule("r1", { gridChild: { area: "hero" } }),
        ]),
      ),
    ],
    [
      "Default span 2 + conditional end line",
      gridParent(
        item({ columnSpan: 2 }, [rule("r1", { gridChild: { columnEnd: 3 } })]),
      ),
    ],
    [
      "conditional span over a Default end line",
      gridParent(
        item({ columnEnd: 3 }, [rule("r1", { gridChild: { columnSpan: 2 } })]),
      ),
    ],
    [
      "conditional explicit span 1 + end line in one rule",
      gridParent(
        item({}, [rule("r1", { gridChild: { columnSpan: 1, columnEnd: 3 } })]),
      ),
    ],
    [
      "Default template + conditional subgrid",
      {
        id: "page-root",
        tag: "page",
        children: [
          {
            id: "g",
            tag: "div",
            flowLayout: {
              display: "grid",
              grid: {
                columns: 2,
                rows: "auto",
                rowGap: 0,
                columnGap: 0,
                template: {
                  columns: [
                    { id: "t1", kind: "track", size: { kind: "fr", fr: 1 } },
                  ],
                },
              },
            },
            styleRules: [
              rule("r1", {
                flowLayout: { grid: { subgrid: { columns: true } } },
              }),
            ],
            children: [],
          },
        ],
      },
    ],
    [
      "conditional template over a Default subgrid",
      {
        id: "page-root",
        tag: "page",
        children: [
          {
            id: "g",
            tag: "div",
            flowLayout: {
              display: "grid",
              grid: {
                columns: 2,
                rows: "auto",
                rowGap: 0,
                columnGap: 0,
                subgrid: { rows: true },
              },
            },
            styleRules: [
              rule("r1", {
                flowLayout: {
                  grid: {
                    template: {
                      rows: [
                        {
                          id: "t1",
                          kind: "track",
                          size: { kind: "keyword", keyword: "auto" },
                        },
                      ],
                    },
                  },
                },
              }),
            ],
            children: [],
          },
        ],
      },
    ],
    [
      "partial nested Flexbox settings (only the direction and a typed gap)",
      {
        id: "page-root",
        tag: "page",
        children: [
          {
            id: "f",
            tag: "div",
            flowLayout: {
              display: "flex",
              flex: {
                direction: "row",
                wrap: "nowrap",
                justifyContent: "start",
                alignItems: "stretch",
                rowGap: 0,
                columnGap: 8,
              },
            },
            styleRules: [
              rule("r1", {
                flowLayout: {
                  flex: {
                    direction: "column",
                    rowGap: { value: 1, unit: "rem" },
                  },
                },
              }),
            ],
            children: [],
          },
        ],
      },
    ],
    [
      "partial nested Grid settings (gap + alignment override only)",
      gridParent(item(undefined, []), {}),
    ],
    [
      "multiple matching conditions overriding different fields, a disabled and a compound condition",
      gridParent(
        item({ columnStart: 1 }, [
          rule("r1", { gridChild: { columnEnd: 3 } }),
          rule("r2", { gridChild: { rowSpan: 2 } }, { self: ["focus"] }),
          rule(
            "r3",
            { gridChild: { justifySelf: "center" } },
            { self: ["focus-visible"] },
          ),
          rule(
            "r4",
            { gridChild: { order: 2 } },
            { self: ["hover", "focus-visible"] },
          ),
          rule(
            "r5",
            { flexChild: { order: -1 } },
            { ancestor: { scope: { kind: "parent" }, atom: "hover" } },
          ),
        ]),
      ),
    ],
  ];
  // The "partial nested Grid" scenario puts its overrides on the container's own rule.
  scenarios[9][1].children![0].styleRules = [
    rule("rg", {
      flowLayout: {
        grid: { rowGap: { value: 4, unit: "px" }, justifyItems: "center" },
      },
    }),
  ];

  for (const [label, document] of scenarios)
    it(label, () => {
      expect(valid(document)).toBe(true);
      // Round-trips exactly: no Default value copied in, no field dropped, rule ids kept.
      expect(roundTrip(document)).toEqual(document);
    });

  it("a disabled-state rule on a button holds a partial Flex item override", () => {
    const document: EditorElementNode = {
      id: "page-root",
      tag: "page",
      children: [
        {
          id: "row",
          tag: "div",
          flowLayout: {
            display: "flex",
            flex: {
              direction: "row",
              wrap: "nowrap",
              justifyContent: "start",
              alignItems: "stretch",
              rowGap: 0,
              columnGap: 0,
            },
          },
          children: [
            {
              id: "b",
              tag: "button",
              text: "Go",
              disabled: true,
              styleRules: [
                rule("rd", { flexChild: { grow: 1 } }, { self: ["disabled"] }),
              ],
            },
          ],
        },
      ],
    };
    expect(roundTrip(document)).toEqual(document);
  });
});

describe("A-QA-02: invalid values and within-rule conflicts are rejected; empty nested groups must be omitted", () => {
  const invalid: [string, StyleRuleGroups | Record<string, unknown>][] = [
    ["grid line 0", { gridChild: { columnEnd: 0 } }],
    [
      "a span > 1 with an end line in the SAME rule",
      { gridChild: { columnSpan: 2, columnEnd: 3 } },
    ],
    [
      "an area with a start line in the same rule",
      { gridChild: { area: "hero", columnStart: 2 } },
    ],
    [
      "subgrid and a template for the same axis in one rule",
      {
        flowLayout: {
          grid: {
            subgrid: { columns: true },
            template: {
              columns: [
                { id: "t", kind: "track", size: { kind: "fr", fr: 1 } },
              ],
            },
          },
        },
      },
    ],
    [
      "an invalid gap inside an otherwise valid partial group",
      {
        flowLayout: {
          flex: { direction: "row", rowGap: { value: -1, unit: "px" } },
        },
      },
    ],
    [
      "an unknown field in a partial group",
      { gridChild: { columnEnd: 2, spanAll: true } },
    ],
    [
      "a display mode in a rule (Default-only)",
      { flowLayout: { display: "grid" } },
    ],
    ["an empty nested Flex group", { flowLayout: { flex: {} } }],
    ["an empty nested Grid group", { flowLayout: { grid: {} } }],
    ["an empty Grid item group", { gridChild: {} }],
    ["an empty Flex item group", { flexChild: {} }],
    ["an empty layout group", { flowLayout: {} }],
  ];
  for (const [label, groups] of invalid)
    it(label, () => {
      const node = {
        id: "n",
        tag: "div",
        children: [],
        styleRules: [{ id: "r1", target: "element", condition: hover, groups }],
      };
      expect(valid(node)).toBe(false);
    });
});

describe("A-QA-02: authored partial data is never silently deleted or completed", () => {
  const withRules = (rules: StyleRule[]) =>
    gridParent(item({ columnStart: 2, columnSpan: 2 }, rules));
  const kept: StyleRuleGroups = {
    gridChild: { columnEnd: 4 },
    size: { width: { value: 50, unit: "%" } },
  };

  it("a state edit of a projected group keeps the rule's persisted-only groups exactly (no Default copied in)", () => {
    const document = withRules([rule("r1", kept)]);
    const result = applyInCondition(document, ["item"], hover, (doc) =>
      applySectionSettings(doc, ["item"], "typography", { color: "#ff0000" }),
    );
    if (result.status !== "applied") throw new Error(result.status);
    const after = result.document.children![0].children![0].styleRules![0];
    expect(after.id).toBe("r1");
    expect(after.groups).toEqual({ ...kept, typography: { color: "#ff0000" } });
  });

  it("a section reset in the state keeps the other sections' groups; resetting the whole state removes the rule (explicit reset ≠ omitted field)", () => {
    const document = withRules([
      rule("r1", { ...kept, typography: { color: "#00ff00" } }),
    ]);
    const sectionReset = resetStyling(document, ["item"], {
      kind: "groups",
      groups: ["typography"],
      condition: hover,
    });
    expect(sectionReset.children![0].children![0].styleRules).toEqual([
      rule("r1", kept),
    ]);
    // BC-17.7.E (E-R2): Size and Grid item are state sections now — their own reset removes their groups.
    const sizeAndItemReset = resetStyling(sectionReset, ["item"], {
      kind: "groups",
      groups: ["size", "gridChild"],
      condition: hover,
    });
    expect(sizeAndItemReset.children![0].children![0].styleRules).toBeUndefined();
    const stateReset = resetStyling(document, ["item"], {
      kind: "state",
      condition: hover,
    });
    expect(stateReset.children![0].children![0].styleRules).toBeUndefined();
  });

  it("a rule whose override is shadowed by Default context stays stored (inactive data is never discarded)", () => {
    // The parent stops being a grid: the conditional Grid placement is kept as written.
    const document = withRules([rule("r1", kept)]);
    const flex = structuredClone(document);
    flex.children![0].flowLayout = { display: "block" };
    expect(roundTrip(flex).children![0].children![0].styleRules).toEqual([
      rule("r1", kept),
    ]);
  });
});
