import { afterEach, describe, expect, it } from "vitest";
import { counterUsage } from "@/features/editor/commands/counterDefinitionCommands";
import { computeInactiveStyling } from "@/features/editor/rules/inactiveStyling";
import { editorElementNodeSchema } from "@/features/editor/schemas/editorDocumentSchema";
import {
  selectActiveLiveGesture,
  selectHasUnsavedChanges,
  useEditorStore,
} from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import type {
  PseudoContent,
  StyleCondition,
  StyleRule,
  StyleTargetId,
} from "@/features/editor/types/styleRules";
import { findNodeById } from "@/features/editor/utils/findNodeById";

/*
 * BC-17.6.1 — store-level evidence for the QA findings:
 * QA-01 generated ::marker content (typed parts, states, resets, clipboard,
 *   no counter operations on ::marker — O15: they take effect in no engine);
 * QA-03 the live-edit lifecycle of pseudo-element targets (commit, exact
 *   cancel, target/state switches abandon, stale callbacks can't write,
 *   multi-selection fan-out, project replacement, Preview);
 * QA-08A counter deletion with every reference kind, inactive data kept;
 * QA-08C clipboard notices and integrity; QA-08D scoped resets;
 * QA-08E counter operations stay Default-only on every write path.
 * Transitions that can't happen while a pointer is captured are exercised
 * here, at the store boundary (the browser spec covers real gestures).
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
afterEach(() => useEditorStore.setState(initialState, true));

const HOVER: StyleCondition = { self: ["hover"] };
const FOCUS: StyleCondition = { self: ["focus-visible"] };
const PARENT_HOVER: StyleCondition = {
  ancestor: { scope: { kind: "parent" }, atom: "hover" },
};
const steps = { kind: "document" as const, id: "counter-steps" };
const outline = { kind: "document" as const, id: "counter-outline" };
const node = (id: string) => findNodeById(store().document, id);
const ruleOf = (
  id: string,
  target: StyleTargetId,
  condition: StyleCondition = {},
) =>
  node(id)?.styleRules?.find(
    (entry) =>
      entry.target === target &&
      JSON.stringify(entry.condition) === JSON.stringify(condition),
  );
const select = (ids: string[]) =>
  useEditorStore.setState({
    selection: { ids, primaryId: ids[ids.length - 1] },
  });
const rule = (
  id: string,
  target: StyleTargetId,
  condition: StyleCondition,
  groups: StyleRule["groups"],
  content?: PseudoContent,
): StyleRule => ({
  id,
  target,
  condition,
  groups,
  ...(content ? { content } : {}),
});
const numbered = (prefix: string): PseudoContent => ({
  kind: "parts",
  parts: [
    { kind: "text", text: prefix },
    {
      kind: "counter",
      counter: steps,
      style: { kind: "predefined", style: "decimal-leading-zero" },
    },
    { kind: "text", text: " " },
  ],
});
const nested: PseudoContent = {
  kind: "parts",
  parts: [
    {
      kind: "counters",
      counter: outline,
      separator: ".",
      style: { kind: "predefined", style: "decimal" },
    },
    { kind: "text", text: ". " },
  ],
};
const check: PseudoContent = {
  kind: "parts",
  parts: [
    { kind: "glyph", glyph: "check" },
    { kind: "text", text: " " },
  ],
  altText: "",
};
const gradient = (position: number) => ({
  sourceType: "gradient" as const,
  gradient: {
    type: "linear" as const,
    angle: 90,
    stops: [
      { id: "s1", color: "#ff0000", position: 0 },
      { id: "s2", color: "#0000ff", position },
    ],
  },
});

function load(
  children: EditorElementNode[],
  counters = [
    { id: "counter-steps", name: "Steps" },
    { id: "counter-outline", name: "Outline" },
  ],
) {
  store().replaceDocument({
    id: "page-root",
    tag: "page",
    styleAssets: { counters },
    children: [{ id: "wrap", tag: "section", children }],
  });
}
const list = (items: EditorElementNode[]): EditorElementNode => ({
  id: "ul",
  tag: "ul",
  counters: { reset: [{ counter: steps }] },
  children: items,
});
const li = (id: string, extra: Partial<EditorElementNode> = {}) => ({
  id,
  tag: "li",
  text: id,
  ...extra,
});

describe("QA-01 generated ::marker content", () => {
  it("authors text, glyph, counter, nested counters and combinations on ::marker; unset and Empty stay distinct; one Undo each", () => {
    load([list([li("a"), li("b")])]);
    select(["a"]);
    store().setStylingTarget("marker");
    const contents: PseudoContent[] = [
      { kind: "parts", parts: [{ kind: "text", text: "Note: " }] },
      check,
      numbered("Step "),
      nested,
      {
        kind: "parts",
        parts: [
          { kind: "glyph", glyph: "arrow-right" },
          { kind: "text", text: " Chapter " },
          {
            kind: "counter",
            counter: steps,
            style: { kind: "predefined", style: "upper-roman" },
          },
          { kind: "text", text: ")" },
        ],
      },
    ];
    for (const content of contents) {
      const past = store().past.length;
      store().setPseudoContent(["a"], content);
      expect(ruleOf("a", "marker")?.content).toEqual(content);
      expect(store().past).toHaveLength(past + 1);
    }
    store().setPseudoContent(["a"], { kind: "empty" });
    expect(ruleOf("a", "marker")?.content).toEqual({ kind: "empty" });
    store().setPseudoContent(["a"], undefined);
    // Unset: no content left, and no styling either, so no rule remains (native marker).
    expect(ruleOf("a", "marker")).toBeUndefined();
    expect(node("b")?.styleRules).toBeUndefined();
  });

  it("::marker content in compatible states (own Hover, Parent hover) writes only that (target, state) rule", () => {
    load([list([li("a")])]);
    select(["a"]);
    store().setStylingTarget("marker");
    store().setPseudoContent(["a"], check);
    store().setStylingCondition(HOVER);
    store().setPseudoContent(["a"], numbered("Step "));
    store().setStylingCondition(PARENT_HOVER);
    store().setPseudoContent(["a"], nested);
    expect(ruleOf("a", "marker")?.content).toEqual(check);
    expect(ruleOf("a", "marker", HOVER)?.content).toEqual(numbered("Step "));
    expect(ruleOf("a", "marker", PARENT_HOVER)?.content).toEqual(nested);
    expect(node("a")?.styleRules).toHaveLength(3);
  });

  it("::marker takes no counter operations and no box styling (refused at the store, with a reason); typography is fine", () => {
    load([list([li("a")])]);
    select(["a"]);
    store().setStylingTarget("marker");
    const before = store().document;
    store().setElementsSettings(["a"], "counters", {
      increment: [{ counter: steps }],
    });
    expect(store().document).toBe(before);
    expect(store().editorNotice?.message).toMatch(/Marker.*counters/i);
    store().setElementBackground("a", { color: "#000000" });
    expect(store().document).toBe(before);
    store().setElementsSettings(["a"], "typography", { color: "#dc2626" });
    expect(ruleOf("a", "marker")?.groups.typography?.color).toBe("#dc2626");
  });

  it("an older ::marker rule holding counter operations stays stored but inactive (not applied)", () => {
    load([
      list([
        li("a", {
          styleRules: [
            rule(
              "m",
              "marker",
              {},
              { counters: { increment: [{ counter: steps }] } },
            ),
          ],
        }),
      ]),
    ]);
    const inactive = computeInactiveStyling(node("a")!, [
      store().document,
      node("wrap")!,
      node("ul")!,
    ]);
    expect(inactive?.fields.some((field) => field.group === "counters")).toBe(
      true,
    );
    expect(ruleOf("a", "marker")?.groups.counters).toBeDefined();
  });

  it("resetting ::marker content keeps its styling; resetting ::marker keeps ::before/::after; Empty and unset stay distinct", () => {
    load([
      list([
        li("a", {
          styleRules: [
            rule(
              "m",
              "marker",
              {},
              { typography: { color: "#dc2626" } },
              check,
            ),
            rule("b", "before", {}, {}, { kind: "empty" }),
            rule("f", "after", {}, { typography: { color: "#111111" } }, check),
          ],
        }),
      ]),
    ]);
    store().resetStyling(["a"], { kind: "content", target: "marker" });
    expect(ruleOf("a", "marker")).toMatchObject({
      id: "m",
      groups: { typography: { color: "#dc2626" } },
    });
    expect(ruleOf("a", "marker")?.content).toBeUndefined();
    store().resetStyling(["a"], { kind: "target", target: "marker" });
    expect(node("a")?.styleRules?.map((entry) => entry.id)).toEqual(["b", "f"]);
    expect(ruleOf("a", "before")?.content).toEqual({ kind: "empty" });
    store().undo();
    store().undo();
    expect(ruleOf("a", "marker")?.content).toEqual(check);
  });

  it("an inapplicable ::marker rule (the element is no list item any more) is kept, inactive, and applies again when restored", () => {
    load([
      list([
        li("a", {
          styleRules: [rule("m", "marker", {}, {}, numbered("Step "))],
        }),
      ]),
    ]);
    select(["a"]);
    store().setElementsSettings(["a"], "display", { display: "block" });
    const ancestors = [store().document, node("wrap")!, node("ul")!];
    const off = computeInactiveStyling(node("a")!, ancestors);
    expect(off?.rules.map((entry) => entry.ruleId)).toContain("m");
    expect(ruleOf("a", "marker")?.content).toEqual(numbered("Step "));
    store().undo();
    const on = computeInactiveStyling(node("a")!, ancestors);
    expect(on?.rules.map((entry) => entry.ruleId) ?? []).not.toContain("m");
  });
});

describe("QA-01 / QA-08C ::marker content on the CSS clipboard", () => {
  const source = () =>
    li("a", {
      counters: { increment: [{ counter: steps }] },
      styleRules: [
        rule(
          "m",
          "marker",
          {},
          { typography: { fontWeight: 700 } },
          numbered("Step "),
        ),
        rule("mh", "marker", HOVER, {}, check),
      ],
    });

  it("whole copy carries ::marker rules; same document keeps the counter id, new rule ids, one Undo step", () => {
    load([
      list([
        source(),
        li("b", {
          styleRules: [rule("keep", "before", {}, {}, { kind: "empty" })],
        }),
      ]),
    ]);
    select(["a"]);
    store().copyStyle();
    select(["b"]);
    const before = store().document;
    store().pasteStyle();
    expect(ruleOf("b", "marker")?.content).toEqual(numbered("Step "));
    expect(ruleOf("b", "marker", HOVER)?.content).toEqual(check);
    expect(ruleOf("b", "marker")?.id).not.toBe("m");
    expect(ruleOf("b", "before")?.id).toBe("keep");
    expect(store().document.styleAssets?.counters).toHaveLength(2);
    store().undo();
    expect(store().document).toBe(before);
  });

  it("a section copy taken on ::marker in Hover pastes into ::marker in Hover of another list item", () => {
    load([list([source(), li("b")])]);
    select(["a"]);
    store().setStylingTarget("marker");
    store().setStylingCondition(HOVER);
    store().setElementsSettings(["a"], "typography", { color: "#16a34a" });
    store().copyStyleSection("typography");
    select(["b"]);
    store().setStylingTarget("marker");
    store().setStylingCondition(HOVER);
    store().pasteStyleSection("typography");
    expect(ruleOf("b", "marker", HOVER)?.groups.typography?.color).toBe(
      "#16a34a",
    );
    expect(ruleOf("b", "element", HOVER)).toBeUndefined();
  });

  it("another document: the ::marker counter maps by name or is created; Undo removes the created definition", () => {
    load([list([source()])]);
    select(["a"]);
    store().copyStyle();
    useEditorStore.setState({
      documentSessionId: store().documentSessionId + 1,
    });
    store().replaceDocument({
      id: "page-root",
      tag: "page",
      styleAssets: { counters: [{ id: "counter-x", name: "steps" }] },
      children: [{ id: "ul2", tag: "ul", children: [li("dest")] }],
    });
    select(["dest"]);
    const before = store().document;
    store().pasteStyle();
    const part = ruleOf("dest", "marker")?.content;
    expect(
      part?.kind === "parts" && part.parts[1].kind === "counter"
        ? part.parts[1].counter
        : undefined,
    ).toEqual({ kind: "document", id: "counter-x" });
    expect(store().document.styleAssets?.counters).toHaveLength(1);
    store().undo();
    expect(store().document).toBe(before);
    // Without a matching name, the counter is created — and Undo removes it again.
    store().replaceDocument({
      id: "page-root",
      tag: "page",
      children: [{ id: "ul3", tag: "ul", children: [li("dest2")] }],
    });
    select(["dest2"]);
    const empty = store().document;
    store().pasteStyle();
    expect(
      store().document.styleAssets?.counters?.map((entry) => entry.name),
    ).toEqual(["Steps"]);
    expect(store().editorNotice?.message ?? "").toMatch(/Steps/);
    store().undo();
    expect(store().document).toBe(empty);
    expect(store().document.styleAssets?.counters).toBeUndefined();
  });

  it("pasting ::marker content onto an element without a marker skips it with a notice (never moved to ::before)", () => {
    load([list([source()]), { id: "box", tag: "div" }]);
    select(["a"]);
    store().copyStyle();
    select(["box"]);
    store().pasteStyle();
    expect(
      node("box")?.styleRules?.some((entry) => entry.target === "marker") ??
        false,
    ).toBe(false);
    expect(
      node("box")?.styleRules?.some((entry) => entry.content !== undefined) ??
        false,
    ).toBe(false);
    expect(store().editorNotice?.message ?? "").toMatch(/Marker/i);
  });
});

describe("QA-03 live editing lifecycle on pseudo-element targets", () => {
  const button = (): EditorElementNode => ({
    id: "btn",
    tag: "button",
    text: "Go",
    background: { color: "#ffffff" },
    styleRules: [
      rule(
        "bd",
        "before",
        {},
        { background: gradient(100) },
        { kind: "empty" },
      ),
      rule("bh", "before", HOVER, { background: gradient(60) }),
      rule(
        "ad",
        "after",
        {},
        { background: { color: "#00ff00" } },
        { kind: "empty" },
      ),
      rule("eh", "element", HOVER, { background: { color: "#eeeeee" } }),
      rule("bf", "before", FOCUS, { filters: { opacity: 50 } }),
    ],
  });
  const stopOf = (
    id: string,
    target: StyleTargetId,
    condition: StyleCondition = {},
  ) =>
    ruleOf(id, target, condition)?.groups.background?.gradient?.stops[1]
      .position;

  it("a ::before gradient drag writes only ::before Default live (style-rule slice); one Undo entry; Undo/Redo exact", () => {
    load([button()]);
    select(["btn"]);
    store().setStylingTarget("before");
    const loaded = store().document;
    const untouched = ["bh", "ad", "eh", "bf"].map((id) =>
      node("btn")?.styleRules?.find((entry) => entry.id === id),
    );
    store().beginTransaction();
    for (const position of [80, 60, 40])
      store().setElementBackgroundLive("btn", gradient(position));
    expect(selectActiveLiveGesture(store())?.slices).toEqual({
      btn: "style-rule",
    });
    expect(stopOf("btn", "before")).toBe(40);
    expect(node("btn")?.background).toEqual({ color: "#ffffff" });
    expect(
      ["bh", "ad", "eh", "bf"].map((id) =>
        node("btn")?.styleRules?.find((entry) => entry.id === id),
      ),
    ).toEqual(untouched);
    const past = store().past.length;
    store().commitTransaction();
    expect(store().past).toHaveLength(past + 1);
    store().undo();
    expect(store().document).toBe(loaded);
    store().redo();
    expect(stopOf("btn", "before")).toBe(40);
  });

  it("cancel (Escape / pointer cancel / lost capture) restores exactly: same document, not dirty, Redo kept, no history", () => {
    load([button()]);
    select(["btn"]);
    store().setStylingTarget("before");
    store().setElementBackground("btn", gradient(70));
    store().undo();
    const loaded = store().document;
    const [past, future] = [store().past.length, store().future.length];
    store().beginTransaction();
    store().setElementBackgroundLive("btn", gradient(20));
    store().restoreLiveBackgrounds();
    store().cancelTransaction();
    expect(store().document).toBe(loaded);
    expect(store().past).toHaveLength(past);
    expect(store().future).toHaveLength(future);
    expect(selectActiveLiveGesture(store())).toBeNull();
    expect(store().transactionSnapshot).toBeNull();
  });

  it("not dirty after cancelling a pseudo gesture on a freshly loaded project", () => {
    load([button()]);
    select(["btn"]);
    store().setStylingTarget("after");
    store().beginTransaction();
    store().setElementFiltersLive("btn", { opacity: 30 });
    expect(selectHasUnsavedChanges(store())).toBe(true);
    store().restoreLiveBackgrounds();
    store().cancelTransaction();
    expect(selectHasUnsavedChanges(store())).toBe(false);
  });

  it.each([
    ["the target changes", () => store().setStylingTarget("after")],
    ["the state changes", () => store().setStylingCondition(HOVER)],
  ])(
    "%s mid-gesture: abandoned exactly, and a stale live callback can't write into the new rule",
    (_label, change) => {
      load([button()]);
      select(["btn"]);
      store().setStylingTarget("before");
      const loaded = store().document;
      store().beginTransaction();
      store().setElementBackgroundLive("btn", gradient(30));
      change();
      expect(store().document).toBe(loaded);
      expect(store().transactionSnapshot).toBeNull();
      expect(selectActiveLiveGesture(store())).toBeNull();
      // The captured pointer keeps sending moves to the old gesture's callback.
      store().setElementBackgroundLive("btn", gradient(10));
      store().setElementFiltersLive("btn", { opacity: 10 });
      expect(store().document).toBe(loaded);
      store().commitTransaction();
      expect(store().document).toBe(loaded);
      expect(store().past).toHaveLength(0);
    },
  );

  it("a Default Element slider gesture (no slice) is abandoned too when the target changes; nothing lands in ::before", () => {
    load([button()]);
    select(["btn"]);
    const loaded = store().document;
    store().beginTransaction();
    store().setElementFiltersLive("btn", { opacity: 40 });
    expect(node("btn")?.filters).toEqual({ opacity: 40 });
    store().setStylingTarget("before");
    expect(store().document).toBe(loaded);
    expect(store().transactionSnapshot).toBeNull();
    store().setElementFiltersLive("btn", { opacity: 20 });
    expect(ruleOf("btn", "before")?.groups.filters).toBeUndefined();
    expect(store().document).toBe(loaded);
  });

  it("a numeric edit's merging transaction is not abandoned by a target switch (its field commits on blur first)", () => {
    load([button()]);
    select(["btn"]);
    store().beginTransaction({ mergeHistory: true });
    store().mergeTransactionWrite(() =>
      store().setElementFilters("btn", { opacity: 70 }),
    );
    store().setStylingTarget("before");
    expect(node("btn")?.filters).toEqual({ opacity: 70 });
    expect(store().transactionSnapshot).not.toBeNull();
    store().commitTransaction();
  });

  it("selection change mid-gesture follows the approved commit-on-unmount policy: one entry with the ::before write only", () => {
    load([button(), { id: "other", tag: "p", text: "x" }]);
    select(["btn"]);
    store().setStylingTarget("before");
    store().beginTransaction();
    store().setElementBackgroundLive("btn", gradient(25));
    store().setSelection(["other"]);
    // The section unmounts with the selection; the slider/drag commits as its native end would.
    store().commitTransaction();
    expect(stopOf("btn", "before")).toBe(25);
    expect(node("btn")?.background).toEqual({ color: "#ffffff" });
    store().undo();
    expect(stopOf("btn", "before")).toBe(100);
  });

  it("project replacement and Preview entry mid-gesture leave no gesture, transaction or override behind", () => {
    load([button()]);
    select(["btn"]);
    store().setStylingTarget("before");
    store().beginTransaction();
    store().setElementBackgroundLive("btn", gradient(30));
    store().enterPreview();
    expect(selectActiveLiveGesture(store())).toBeNull();
    expect(store().transactionSnapshot).toBeNull();
    expect(stopOf("btn", "before")).toBe(100);
    store().exitPreview();
    store().beginTransaction();
    store().setElementBackgroundLive("btn", gradient(30));
    store().replaceDocument({ id: "page-root", tag: "page", children: [] });
    expect(selectActiveLiveGesture(store())).toBeNull();
    expect(store().transactionSnapshot).toBeNull();
  });

  it("multi-selection live ::before: each element keeps its own rule id, unrelated declarations kept, exact cancel, one Undo entry", () => {
    load([
      {
        id: "x",
        tag: "button",
        text: "X",
        styleRules: [
          rule(
            "x-b",
            "before",
            {},
            { filters: { opacity: 90 }, typography: { color: "#111111" } },
            { kind: "empty" },
          ),
        ],
      },
      {
        id: "y",
        tag: "button",
        text: "Y",
        styleRules: [
          rule("y-b", "before", {}, { filters: { opacity: 30 } }, check),
        ],
      },
    ]);
    select(["x", "y"]);
    store().setStylingTarget("before");
    const loaded = store().document;
    store().beginTransaction();
    store().setElementsSettings(
      ["x", "y"],
      "filters",
      { opacity: 55 },
      { live: true },
    );
    expect(ruleOf("x", "before")?.id).toBe("x-b");
    expect(ruleOf("y", "before")?.id).toBe("y-b");
    expect(ruleOf("x", "before")?.groups.typography?.color).toBe("#111111");
    expect(ruleOf("y", "before")?.content).toEqual(check);
    expect([
      ruleOf("x", "before")?.groups.filters?.opacity,
      ruleOf("y", "before")?.groups.filters?.opacity,
    ]).toEqual([55, 55]);
    store().restoreLiveBackgrounds();
    store().cancelTransaction();
    expect(store().document).toBe(loaded);
    store().beginTransaction();
    store().setElementsSettings(
      ["x", "y"],
      "filters",
      { opacity: 65 },
      { live: true },
    );
    const past = store().past.length;
    store().commitTransaction();
    expect(store().past).toHaveLength(past + 1);
    store().undo();
    expect(store().document).toBe(loaded);
  });

  it("a style-locked element in the selection blocks the whole live write (nothing written, notice)", () => {
    load([
      {
        id: "parent",
        tag: "div",
        lockChildStyles: true,
        children: [{ id: "locked", tag: "button", text: "L" }],
      },
      { id: "free", tag: "button", text: "F" },
    ]);
    select(["locked", "free"]);
    store().setStylingTarget("before");
    const loaded = store().document;
    store().beginTransaction();
    store().setElementsSettings(
      ["locked", "free"],
      "filters",
      { opacity: 10 },
      { live: true },
    );
    expect(store().document).toBe(loaded);
    store().cancelTransaction();
  });
});

describe("QA-08A counter deletion with every reference kind", () => {
  const referencing = (): EditorElementNode[] => [
    {
      id: "ops",
      tag: "section",
      counters: { reset: [{ counter: steps }, { counter: outline }] },
      children: [
        {
          id: "h",
          tag: "h3",
          text: "Plan",
          counters: { increment: [{ counter: steps }] },
          styleRules: [
            rule("h-b", "before", {}, {}, numbered("Step ")),
            rule(
              "h-a",
              "after",
              {},
              { typography: { color: "#111111" } },
              {
                kind: "parts",
                parts: [
                  { kind: "text", text: " (" },
                  {
                    kind: "counter",
                    counter: steps,
                    style: { kind: "predefined", style: "decimal" },
                  },
                  { kind: "text", text: ")" },
                ],
              },
            ),
            rule("h-bh", "before", HOVER, {}, numbered("Now ")),
            rule("h-onlyops", "after", HOVER, {
              typography: { color: "#222222" },
            }),
          ],
        },
        {
          id: "only-ops",
          tag: "div",
          styleRules: [
            rule(
              "oo",
              "before",
              {},
              { counters: { increment: [{ counter: steps }] } },
            ),
          ],
        },
        list([
          li("m", {
            styleRules: [rule("m-m", "marker", {}, {}, numbered("Item "))],
          }),
        ]),
        {
          id: "n",
          tag: "p",
          text: "Nested",
          styleRules: [
            rule(
              "n-b",
              "before",
              {},
              {},
              {
                kind: "parts",
                parts: [
                  ...(nested.kind === "parts" ? nested.parts : []),
                  {
                    kind: "counter",
                    counter: steps,
                    style: { kind: "predefined", style: "decimal" },
                  },
                ],
              },
            ),
          ],
        },
        {
          // Inactive: a ::marker rule on a paragraph (no marker) still references the counter.
          id: "inactive",
          tag: "p",
          text: "Off",
          styleRules: [rule("i-m", "marker", {}, {}, numbered("Off "))],
        },
      ],
    },
  ];

  it("usage counts every element that references it, inactive rules included", () => {
    load(referencing());
    expect(counterUsage(store().document, "counter-steps").sort()).toEqual(
      ["h", "inactive", "m", "n", "only-ops", "ops", "ul"].sort(),
    );
  });

  it("delete removes every reference (operations, content parts, states, marker, nested, inactive) and nothing else; valid; one Undo; Redo", () => {
    load(referencing());
    const before = store().document;
    store().deleteCounterDefinition("counter-steps");
    const document = store().document;
    expect(counterUsage(document, "counter-steps")).toEqual([]);
    expect(document.styleAssets?.counters?.map((entry) => entry.id)).toEqual([
      "counter-outline",
    ]);
    expect(node("ops")?.counters).toEqual({ reset: [{ counter: outline }] });
    expect(node("h")?.counters).toBeUndefined();
    expect(ruleOf("h", "before")?.content).toEqual({
      kind: "parts",
      parts: [
        { kind: "text", text: "Step " },
        { kind: "text", text: " " },
      ],
    });
    expect(ruleOf("h", "after")?.groups.typography?.color).toBe("#111111");
    expect(ruleOf("h", "after", HOVER)?.groups.typography?.color).toBe(
      "#222222",
    );
    // A rule that held nothing but this counter's operations is gone (an empty rule is invalid).
    expect(node("only-ops")?.styleRules).toBeUndefined();
    expect(ruleOf("n", "before")?.content).toEqual(nested);
    expect(ruleOf("inactive", "marker")?.content).toEqual({
      kind: "parts",
      parts: [
        { kind: "text", text: "Off " },
        { kind: "text", text: " " },
      ],
    });
    expect(editorElementNodeSchema.safeParse(document).success).toBe(true);
    expect(store().past).toHaveLength(1);
    store().undo();
    expect(store().document).toBe(before);
    store().redo();
    expect(counterUsage(store().document, "counter-steps")).toEqual([]);
  });

  it("a counter-only content part becomes Empty content (never an empty parts list)", () => {
    load([
      {
        id: "only",
        tag: "p",
        text: "x",
        styleRules: [
          rule(
            "o-b",
            "before",
            {},
            {},
            {
              kind: "parts",
              parts: [
                {
                  kind: "counter",
                  counter: steps,
                  style: { kind: "predefined", style: "decimal" },
                },
              ],
            },
          ),
        ],
      },
    ]);
    store().deleteCounterDefinition("counter-steps");
    expect(ruleOf("only", "before")?.content).toEqual({ kind: "empty" });
    expect(editorElementNodeSchema.safeParse(store().document).success).toBe(
      true,
    );
  });

  it("Remove unused keeps a definition referenced only by inactive data", () => {
    load([
      {
        id: "inactive",
        tag: "p",
        text: "Off",
        styleRules: [rule("i-m", "marker", {}, {}, numbered("Off "))],
      },
    ]);
    store().removeUnusedCounterDefinitions();
    expect(
      store().document.styleAssets?.counters?.map((entry) => entry.id),
    ).toEqual(["counter-steps"]);
  });
});

describe("QA-08D scoped resets", () => {
  const fixture = (): EditorElementNode[] => [
    {
      id: "card",
      tag: "div",
      children: [
        {
          id: "e",
          tag: "button",
          text: "Go",
          background: { color: "#ffffff" },
          typography: { color: "#000000" },
          styleRules: [
            rule(
              "bd",
              "before",
              {},
              {
                typography: { color: "#111111" },
                background: { color: "#222222" },
              },
              check,
            ),
            rule(
              "bh",
              "before",
              HOVER,
              { typography: { color: "#333333" } },
              { kind: "empty" },
            ),
            rule(
              "ad",
              "after",
              {},
              { typography: { color: "#444444" } },
              numbered("No. "),
            ),
            rule("ph", "element", PARENT_HOVER, {
              background: { color: "#555555" },
            }),
            // Inactive: an Element rule in a state the button can't be in.
            rule(
              "off",
              "element",
              { self: ["checked"] },
              { background: { color: "#666666" } },
            ),
          ],
        },
      ],
    },
  ];
  const ids = () => node("e")?.styleRules?.map((entry) => entry.id);

  it.each([
    [
      "a section (Typography) on ::before Default",
      {
        kind: "groups",
        groups: ["typography"],
        condition: null,
        target: "before",
      } as const,
      (expectAfter: () => void) => expectAfter,
    ],
  ])(
    "%s keeps the background, the content and every other rule",
    (_label, scope) => {
      load(fixture());
      store().resetStyling(["e"], scope);
      expect(ruleOf("e", "before")?.groups).toEqual({
        background: { color: "#222222" },
      });
      expect(ruleOf("e", "before")?.content).toEqual(check);
      expect(ids()).toEqual(["bd", "bh", "ad", "ph", "off"]);
      expect(node("e")?.typography).toEqual({ color: "#000000" });
    },
  );

  it("content reset removes only the content declaration; Empty content elsewhere stays Empty", () => {
    load(fixture());
    store().resetStyling(["e"], { kind: "content", target: "after" });
    expect(ruleOf("e", "after")?.content).toBeUndefined();
    expect(ruleOf("e", "after")?.groups.typography?.color).toBe("#444444");
    expect(ruleOf("e", "before", HOVER)?.content).toEqual({ kind: "empty" });
  });

  it("a selected condition reset on ::before removes only ::before Hover", () => {
    load(fixture());
    store().resetStyling(["e"], {
      kind: "state",
      condition: HOVER,
      target: "before",
    });
    expect(ids()).toEqual(["bd", "ad", "ph", "off"]);
  });

  it("a selected target reset removes every ::before rule and nothing else", () => {
    load(fixture());
    store().resetStyling(["e"], { kind: "target", target: "before" });
    expect(ids()).toEqual(["ad", "ph", "off"]);
    expect(node("e")?.background).toEqual({ color: "#ffffff" });
  });

  it("reset all removes every rule (active and inactive) and the base styling; one Undo restores everything", () => {
    load(fixture());
    const before = store().document;
    store().resetStyling(["e"], { kind: "all" });
    expect(node("e")?.styleRules).toBeUndefined();
    expect(node("e")?.background).toBeUndefined();
    expect(node("e")?.text).toBe("Go");
    store().undo();
    expect(store().document).toBe(before);
    store().redo();
    expect(node("e")?.styleRules).toBeUndefined();
  });

  it("an individual property reset on ::before Hover clears that field; an emptied rule with content stays, an emptied rule without content goes", () => {
    load(fixture());
    select(["e"]);
    store().setStylingTarget("before");
    store().setStylingCondition(HOVER);
    store().setElementsSettings(["e"], "typography", {});
    expect(ruleOf("e", "before", HOVER)).toMatchObject({
      id: "bh",
      content: { kind: "empty" },
    });
    expect(ruleOf("e", "before", HOVER)?.groups.typography).toBeUndefined();
    store().setStylingTarget("element");
    store().setStylingCondition(PARENT_HOVER);
    store().setElementsSettings(["e"], "background", undefined);
    expect(ruleOf("e", "element", PARENT_HOVER)).toBeUndefined();
  });
});

describe("QA-08E counter operations stay Default-only on every write path", () => {
  const base = (): EditorElementNode[] => [
    {
      id: "src",
      tag: "div",
      counters: { increment: [{ counter: steps }] },
      styleRules: [
        rule(
          "s-b",
          "before",
          {},
          { counters: { increment: [{ counter: steps }] } },
          numbered("Step "),
        ),
      ],
    },
    { id: "dst", tag: "div" },
    { id: "dst2", tag: "div" },
  ];

  it("direct and multi-selection writes in a state are refused (Element and ::before), with the reason", () => {
    load(base());
    for (const target of ["element", "before"] as const) {
      select(["dst"]);
      store().setStylingTarget(target);
      store().setStylingCondition(HOVER);
      const before = store().document;
      store().setElementsSettings(["dst"], "counters", {
        increment: [{ counter: steps }],
      });
      expect(store().document).toBe(before);
      expect(store().editorNotice?.message).toMatch(/Default state/);
      select(["dst", "dst2"]);
      store().setStylingTarget(target);
      store().setStylingCondition(HOVER);
      store().setElementsSettings(["dst", "dst2"], "counters", {
        increment: [{ counter: steps }],
      });
      expect(store().document).toBe(before);
    }
  });

  it("a live counters write in a state is refused too", () => {
    load(base());
    select(["dst"]);
    store().setStylingCondition(HOVER);
    const before = store().document;
    store().beginTransaction();
    store().setElementsSettings(
      ["dst"],
      "counters",
      { increment: [{ counter: steps }] },
      { live: true },
    );
    expect(store().document).toBe(before);
    store().cancelTransaction();
  });

  it("a Default copy pastes into Default (the clipboard keeps its own state, BC-17.5); it never writes counters into the edited state", () => {
    load(base());
    select(["src"]);
    store().copyStyleSection("counters");
    select(["dst"]);
    store().setStylingCondition(HOVER);
    store().pasteStyleSection("counters");
    expect(node("dst")?.counters).toEqual({ increment: [{ counter: steps }] });
    expect(
      node("dst")?.styleRules?.some(
        (entry) => entry.groups.counters !== undefined,
      ) ?? false,
    ).toBe(false);
  });

  it("a copy taken in a state carries no counter operations, even from stored (inactive) state data: nothing reaches a state rule", () => {
    load([
      {
        id: "src",
        tag: "div",
        styleRules: [
          rule("sh", "element", HOVER, {
            background: { color: "#123456" },
            counters: { increment: [{ counter: steps }] },
          }),
          rule(
            "sbh",
            "before",
            HOVER,
            { counters: { increment: [{ counter: steps }] } },
            numbered("Step "),
          ),
        ],
      },
      { id: "dst", tag: "div" },
    ]);
    for (const target of ["element", "before"] as const) {
      select(["src"]);
      store().setStylingTarget(target);
      store().setStylingCondition(HOVER);
      store().copyStyle();
      select(["dst"]);
      store().setStylingTarget(target);
      store().setStylingCondition(HOVER);
      store().pasteStyle();
      expect(ruleOf("dst", target, HOVER)?.groups.counters).toBeUndefined();
    }
    expect(ruleOf("dst", "before", HOVER)?.content).toEqual(numbered("Step "));
    expect(node("dst")?.counters).toBeUndefined();
    // And a counters section paste of that state copy has nothing to paste.
    select(["src"]);
    store().setStylingTarget("element");
    store().setStylingCondition(HOVER);
    store().copyStyleSection("counters");
    expect(store().styleClipboard?.groups.counters).toBeUndefined();
  });

  it("referencing a counter in a state's generated content is allowed (it doesn't change the counter)", () => {
    load(base());
    select(["dst"]);
    store().setStylingTarget("before");
    store().setStylingCondition(HOVER);
    store().setPseudoContent(["dst"], numbered("Hover "));
    expect(ruleOf("dst", "before", HOVER)?.content).toEqual(numbered("Hover "));
  });
});
