// @vitest-environment node
import { describe, expect, it } from "vitest";
import { applyInCondition } from "@/features/editor/commands/stateStylingCommands";
import { computeInactiveStyling } from "@/features/editor/rules/inactiveStyling";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  PERSISTED_ONLY_GROUP_STAGES,
  PROJECTED_STYLE_GROUP_KEYS,
  STYLE_RULE_GROUP_KEYS,
  type StyleCondition,
  type StyleRule,
} from "@/features/editor/types/styleRules";

/*
 * BC-17.7.A.1 (A-QA-05) — conditional authoring restrictions at the store
 * boundary (applyInCondition: every state-routed Inspector/store write).
 * Whatever a caller tries, in a non-Default condition:
 * - Default-only operations stay refused: layout mode (Free/Flow), the
 *   content-layout display mode, direction / unicode-bidi / writing mode /
 *   text orientation, counter operations, transitions (BC-17.11);
 * - every format 4.3 element field and rule group not yet at its stage
 *   (columns, scroll incl. scroll-behavior, border image) is refused: no
 *   condition can author it before its stage (F/G) — a partial group
 *   existing in the model does not make it authorable;
 * - BC-17.7.E: Width/Height, the Flex/Grid container settings and the
 *   Flex/Grid item ARE authorable per state, stored as the rule's partial
 *   records (only what the state changes); an element property written
 *   from a state is refused (E-R1), never applied to Default;
 * - pseudo-element allow-lists stay authoritative (a typography field
 *   outside ::placeholder's allow-list is refused);
 * - Free-layout geometry stays Default-only.
 * Stored 4.3 groups in rules are kept and reported "awaiting-stage"
 * (category 3), distinct from contextually inactive data (category 2).
 */

const HOVER: StyleCondition = { self: ["hover"] };
type Mutate = (node: EditorElementNode) => EditorElementNode;
function edit(
  root: EditorElementNode,
  id: string,
  change: Mutate,
): EditorElementNode {
  if (root.id === id) return change(root);
  if (!root.children) return root;
  return {
    ...root,
    children: root.children.map((child) => edit(child, id, change)),
  };
}
const page = (...children: EditorElementNode[]): EditorElementNode => ({
  id: "page-root",
  tag: "page",
  children,
});
const box: EditorElementNode = {
  id: "box",
  tag: "div",
  children: [],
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
};
function attempt(
  document: EditorElementNode,
  id: string,
  change: Mutate,
  condition: StyleCondition | null = HOVER,
  target: "element" | "placeholder" = "element",
) {
  return applyInCondition(
    document,
    [id],
    condition,
    (doc) => edit(doc, id, change),
    target,
  );
}
const refusedIn = (document: EditorElementNode, id: string, change: Mutate) => {
  const result = attempt(document, id, change);
  return result.status === "refused"
    ? result.message
    : `not refused: ${result.status}`;
};

describe("A-QA-05: Default-only styling fields are refused per state (the state-write boundary)", () => {
  const document = page(box);
  const cases: [string, Mutate][] = [
    ["direction", (node) => ({ ...node, typography: { direction: "rtl" } })],
    [
      "unicode-bidi",
      (node) => ({ ...node, typography: { unicodeBidi: "isolate" } }),
    ],
    [
      "writing mode",
      (node) => ({ ...node, typography: { writingMode: "vertical-rl" } }),
    ],
    [
      "text orientation",
      (node) => ({ ...node, typography: { textOrientation: "upright" } }),
    ],
    [
      "counter operations",
      (node) => ({
        ...node,
        counters: { reset: [{ counter: { kind: "document", id: "c1" } }] },
      }),
    ],
    [
      "transitions (BC-17.11)",
      (node) => ({
        ...node,
        transition: {
          property: "opacity",
          durationMs: 200,
          timingFunction: "ease",
          delayMs: 0,
        },
      }),
    ],
  ];
  for (const [label, change] of cases)
    it(label, () => {
      expect(refusedIn(document, "box", change)).not.toMatch(/^not refused/);
    });
});

describe("A-QA-05: element properties (Default-only, and every 4.3 capability before its stage) never become per-state data", () => {
  const document = page(box);
  const cases: [string, Mutate][] = [
    ["layout mode Free/Flow", (node) => ({ ...node, layoutMode: "free" })],
    [
      "the content-layout display mode (including Normal Flow)",
      (node) => ({ ...node, flowLayout: { display: "normal" } }),
    ],
    ["Flow offset", (node) => ({ ...node, flowOffset: { x: 4, y: 0 } })],
    ["resize proportion lock", (node) => ({ ...node, aspectRatioLocked: true })],
    [
      "multi-column (BC-17.7.F)",
      (node) => ({ ...node, columns: { count: 2 } }),
    ],
    [
      "scroll-behavior (Default-only by design) and snap (BC-17.7.G)",
      (node) => ({
        ...node,
        scroll: {
          behavior: "smooth",
          snapType: { axis: "x", strictness: "mandatory" },
        },
      }),
    ],
    [
      "scrollbar vendor-part size (Default-only by design)",
      (node) => ({ ...node, scroll: { scrollbar: { webkit: { size: 8 } } } }),
    ],
    [
      "border image (BC-17.7.G)",
      (node) => ({ ...node, borderImage: { boxDecorationBreak: "clone" } }),
    ],
  ];
  for (const [label, change] of cases)
    it(label, () => {
      const result = attempt(document, "box", change);
      // BC-17.7.E (E-R1): never stored in a state rule AND never applied to
      // Default from a state — the write is refused with a reason.
      expect(result.status).toBe("refused");
    });

  it("a projected group's 4.3 field on the Element target is stored per state (conditionally authorable, persisted-only until BC-17.7.B)", () => {
    const result = attempt(
      page({ id: "t", tag: "p", text: "x" }),
      "t",
      (node) => ({ ...node, typography: { textWrap: "balance" } }),
    );
    expect(result.status).toBe("applied");
  });

  // Baseline discrepancy (BC-17.7.E): textWrap joined ::placeholder's allow-list in BC-17.7.B, so this
  // case failed at f9a3a6c; white-space is offered on a text area's placeholder only, never an input's.
  it("pseudo-element allow-lists stay authoritative: a typography field outside the allow-list is refused on ::placeholder", () => {
    const result = attempt(
      page({ id: "in", tag: "input" }),
      "in",
      (node) => ({ ...node, typography: { whiteSpace: "nowrap" } }),
      null,
      "placeholder",
    );
    expect(result.status).toBe("refused");
  });

  it("Free-layout geometry stays Default-only (BC-13): a Free child's size limits can't change per state", () => {
    const free: EditorElementNode = {
      id: "free",
      tag: "div",
      layoutMode: "free",
      children: [
        {
          id: "kid",
          tag: "div",
          children: [],
          freeLayout: { x: 0, y: 0, width: 50, height: 50 },
        },
      ],
    };
    expect(
      refusedIn(page(free), "kid", (node) => ({
        ...node,
        sizeConstraints: { maxWidth: 40 },
      })),
    ).not.toMatch(/^not refused/);
  });
});

describe("BC-17.7.E: conditional sizing and layout are stored per state as partial records", () => {
  const flexParent = (child: EditorElementNode): EditorElementNode => ({
    ...box,
    id: "parent",
    children: [child],
  });
  const stateGroups = (result: ReturnType<typeof attempt>, id: string) => {
    if (result.status !== "applied") throw new Error(`not applied: ${result.status}`);
    const find = (node: EditorElementNode): EditorElementNode | undefined =>
      node.id === id ? node : node.children?.map(find).find(Boolean);
    return find(result.document)?.styleRules?.[0]?.groups;
  };

  it("Width/Height: only the edited axis, in its own unit", () => {
    const result = attempt(page(box), "box", (node) => ({ ...node, size: { width: { value: 50, unit: "%" } } }));
    expect(stateGroups(result, "box")).toEqual({ size: { width: { value: 50, unit: "%" } } });
  });

  it("Flex container: only the changed field, never the display mode or Default copies", () => {
    const result = attempt(page(box), "box", (node) => ({
      ...node,
      flowLayout: { display: "flex", flex: { direction: "column", wrap: "nowrap", justifyContent: "start", alignItems: "stretch", rowGap: 0, columnGap: 0 } },
    }));
    expect(stateGroups(result, "box")).toEqual({ flowLayout: { flex: { direction: "column" } } });
  });

  it("Flex item and Grid item: only the changed fields", () => {
    const flexItem = attempt(page(flexParent({ id: "kid", tag: "div" })), "kid", (node) => ({
      ...node,
      flexChild: { grow: 1, shrink: 1, basis: "auto", alignSelf: "auto" },
    }));
    expect(stateGroups(flexItem, "kid")).toEqual({ flexChild: { grow: 1 } });
    const gridItem = attempt(page({ id: "kid", tag: "div" }), "kid", (node) => ({
      ...node,
      gridChild: { columnStart: "auto", columnSpan: 1, rowStart: "auto", rowSpan: 1, columnEnd: 3 },
    }));
    expect(stateGroups(gridItem, "kid")).toEqual({ gridChild: { columnEnd: 3 } });
  });

  it("switching Block/Flex/Grid (or Normal Flow) is refused in a state", () => {
    expect(refusedIn(page(box), "box", (node) => ({ ...node, flowLayout: { display: "grid" } }))).toMatch(/Default/);
  });

  it("a Free child's and a Free container's Width/Height stay Default-only (BC-13 containment)", () => {
    const free: EditorElementNode = {
      id: "free",
      tag: "div",
      layoutMode: "free",
      children: [{ id: "kid", tag: "div", children: [], freeLayout: { x: 0, y: 0, width: 50, height: 50 } }],
    };
    const width = (node: EditorElementNode): EditorElementNode => ({ ...node, size: { width: { value: 20, unit: "px" } } });
    expect(refusedIn(page(free), "kid", width)).not.toMatch(/^not refused/);
    expect(refusedIn(page(free), "free", width)).not.toMatch(/^not refused/);
  });
});

describe("A-QA-05: stored data keeps its category (never discarded)", () => {
  const rule = (groups: StyleRule["groups"]): StyleRule => ({
    id: "r1",
    target: "element",
    condition: HOVER,
    groups,
  });

  it("every 4.3 rule group reports awaiting-stage with its stage (category 3), not 'not applicable'", () => {
    for (const [group, stage] of Object.entries(PERSISTED_ONLY_GROUP_STAGES)) {
      const groups: StyleRule["groups"] =
        group === "size"
          ? { size: { width: { value: 1, unit: "px" } } }
          : group === "aspectRatio"
            ? { aspectRatio: { mode: "ratio", width: 16, height: 9 } }
            : group === "flowLayout"
              ? { flowLayout: { flex: { direction: "column" } } }
              : group === "flexChild"
                ? { flexChild: { grow: 1 } }
                : group === "gridChild"
                  ? { gridChild: { columnEnd: 2 } }
                  : group === "columns"
                    ? { columns: { count: 2 } }
                    : group === "scroll"
                      ? { scroll: { snapStop: "always" } }
                      : { borderImage: { boxDecorationBreak: "clone" } };
      const node: EditorElementNode = { ...box, styleRules: [rule(groups)] };
      const fields = computeInactiveStyling(node, [page()]).fields.filter(
        (field) => field.group === group,
      );
      expect(fields, group).toHaveLength(1);
      expect(fields[0].reason, group).toBe("awaiting-stage");
      expect(fields[0].message, group).toContain(stage);
    }
  });

  it("the projected/persisted-only split covers every rule group exactly once", () => {
    const projected: readonly string[] = PROJECTED_STYLE_GROUP_KEYS;
    const awaiting = Object.keys(PERSISTED_ONLY_GROUP_STAGES);
    expect([...projected, ...awaiting].sort()).toEqual(
      [...STYLE_RULE_GROUP_KEYS].sort(),
    );
    expect(projected.filter((key) => awaiting.includes(key))).toEqual([]);
  });

  it("a stored Default-only field in a state stays a context limitation (category 4), kept as written", () => {
    const node: EditorElementNode = {
      ...box,
      styleRules: [
        rule({
          typography: { writingMode: "vertical-rl", textWrap: "balance" },
        }),
      ],
    };
    const fields = computeInactiveStyling(node, [page()]).fields;
    expect(fields.find((field) => field.field === "writingMode")?.reason).toBe(
      "context-limitation",
    );
    expect(node.styleRules?.[0].groups.typography).toEqual({
      writingMode: "vertical-rl",
      textWrap: "balance",
    });
  });
});
