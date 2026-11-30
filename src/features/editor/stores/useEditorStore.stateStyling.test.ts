import { afterEach, describe, expect, it } from "vitest";
import {
  selectHasUnsavedChanges,
  selectStylingCondition,
  useEditorStore,
} from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  canonicalConditionKey,
  type StyleCondition,
} from "@/features/editor/types/styleRules";
import { findNodeById } from "@/features/editor/utils/findNodeById";

/*
 * BC-17.5 — state styling through the store: the Inspector's condition,
 * state-aware writes (routed to the condition's own rule), validation at
 * the command boundary, independent rules, empty-rule cleanup, resets,
 * multi-selection atomicity, the CSS clipboard and live gestures.
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
afterEach(() => useEditorStore.setState(initialState, true));

const px = (value: number) => ({ value, unit: "px" as const });
const HOVER: StyleCondition = { self: ["hover"] };

function load(children: EditorElementNode[]) {
  store().replaceDocument({ id: "page-root", tag: "page", children });
}
const node = (id: string) => findNodeById(store().document, id);
const select = (...ids: string[]) =>
  useEditorStore.setState({
    selection: { ids, primaryId: ids[ids.length - 1] ?? null },
  });
const rulesOf = (id: string) => node(id)?.styleRules ?? [];

describe("choosing a state", () => {
  it("never changes the document, history or the dirty flag, and resets with the selection", () => {
    load([
      { id: "b", tag: "button", text: "Go" },
      { id: "c", tag: "button", text: "Stop" },
    ]);
    select("b");
    const before = store().document;
    store().setStylingCondition(HOVER);
    expect(selectStylingCondition(store())).toEqual(HOVER);
    expect(store().document).toBe(before);
    expect(store().past).toHaveLength(0);
    expect(selectHasUnsavedChanges(store())).toBe(false);
    expect(rulesOf("b")).toEqual([]);
    select("c");
    expect(selectStylingCondition(store())).toBeNull();
  });
});

describe("state-aware writes", () => {
  it("a Hover edit creates only the Hover rule; Default and other states stay independent", () => {
    load([
      { id: "b", tag: "button", text: "Go", background: { color: "#2563eb" } },
    ]);
    select("b");
    store().setStylingCondition(HOVER);
    store().setElementBackground("b", { color: "#1d4ed8" });
    expect(node("b")?.background).toEqual({ color: "#2563eb" });
    expect(rulesOf("b")).toHaveLength(1);
    expect(rulesOf("b")[0]).toMatchObject({
      target: "element",
      condition: HOVER,
      groups: { background: { color: "#1d4ed8" } },
    });
    expect(store().past).toHaveLength(1);

    store().setStylingCondition({ self: ["disabled"] });
    store().setElementBackground("b", { color: "#94a3b8" });
    store().setStylingCondition(null);
    store().setElementBackground("b", { color: "#111111" });
    expect(node("b")?.background).toEqual({ color: "#111111" });
    expect(
      rulesOf("b").map((rule) => [
        rule.condition,
        rule.groups.background?.color,
      ]),
    ).toEqual([
      [HOVER, "#1d4ed8"],
      [{ self: ["disabled"] }, "#94a3b8"],
    ]);
    store().undo();
    expect(node("b")?.background).toEqual({ color: "#2563eb" });
  });

  it("editing one field keeps the state's other fields; resetting the last field removes the empty rule", () => {
    load([{ id: "p", tag: "p", text: "x" }]);
    select("p");
    store().setStylingCondition(HOVER);
    store().setElementsTypographyField(["p"], "color", "#ff0000");
    store().setElementsTypographyField(["p"], "fontWeight", 700);
    expect(rulesOf("p")[0].groups.typography).toEqual({
      color: "#ff0000",
      fontWeight: 700,
    });
    const id = rulesOf("p")[0].id;
    store().setElementsTypographyField(["p"], "color", undefined);
    expect(rulesOf("p")[0]).toMatchObject({
      id,
      groups: { typography: { fontWeight: 700 } },
    });
    store().setElementsTypographyField(["p"], "fontWeight", undefined);
    expect(node("p")?.styleRules).toBeUndefined();
  });

  it("a Canvas geometry write while a state is selected still goes to the element (not the state)", () => {
    load([
      {
        id: "free",
        tag: "div",
        layoutMode: "free",
        dimensions: {
          preferredWidth: 400,
          preferredHeight: 300,
          offsetX: 0,
          offsetY: 0,
        },
        children: [
          {
            id: "c",
            tag: "div",
            freeLayout: { x: 0, y: 0, width: 50, height: 50 },
          },
        ],
      },
    ]);
    select("c");
    store().setStylingCondition(HOVER);
    store().setFreeChildGeometry("c", { x: 10, y: 20, width: 50, height: 50 });
    expect(node("c")?.freeLayout).toEqual({
      x: 10,
      y: 20,
      width: 50,
      height: 50,
    });
    expect(node("c")?.styleRules).toBeUndefined();
  });
});

describe("validation at the command boundary", () => {
  it("refuses a state the element can't have, an uncurated compound and a deferred runtime state", () => {
    load([
      { id: "d", tag: "div" },
      { id: "cb", tag: "input", inputType: "checkbox" },
      { id: "b", tag: "button", text: "Go" },
    ]);
    for (const [id, condition] of [
      ["d", { self: ["checked"] }],
      ["cb", { self: ["active", "checked"] }],
      ["b", { self: ["expanded"] }],
    ] as const) {
      select(id);
      store().setStylingCondition({ self: [...condition.self] });
      store().setElementBackground(id, { color: "#ff0000" });
      expect(node(id)?.styleRules, id).toBeUndefined();
      expect(node(id)?.background, id).toBeUndefined();
    }
    expect(store().past).toHaveLength(0);
  });

  it("a curated compound is canonical: Hover + Checked and Checked + Hover are one rule", () => {
    load([{ id: "cb", tag: "input", inputType: "checkbox" }]);
    select("cb");
    store().setStylingCondition({ self: ["checked", "hover"] });
    store().setElementBackground("cb", { color: "#166534" });
    store().setStylingCondition({ self: ["hover", "checked"] });
    store().setElementsBorderAllSidesField(["cb"], "width", px(2));
    expect(rulesOf("cb")).toHaveLength(1);
    expect(canonicalConditionKey(rulesOf("cb")[0].condition)).toBe(
      canonicalConditionKey({ self: ["hover", "checked"] }),
    );
    expect(rulesOf("cb")[0].groups.background).toEqual({ color: "#166534" });
  });

  it("an ancestor state resolves against the tree; an unresolvable scope is refused", () => {
    load([
      {
        id: "card",
        tag: "div",
        children: [{ id: "img", tag: "img", src: "https://example.com/a.png" }],
      },
      { id: "lone", tag: "p", text: "x" },
    ]);
    select("img");
    store().setStylingCondition({
      ancestor: { scope: { kind: "parent" }, atom: "hover" },
    });
    store().setElementTransform("img", { scale: 1.1 });
    expect(rulesOf("img")[0]).toMatchObject({
      condition: { ancestor: { scope: { kind: "parent" }, atom: "hover" } },
      groups: { transform: { scale: 1.1 } },
    });
    select("lone");
    store().setStylingCondition({
      ancestor: { scope: { kind: "component" }, atom: "hover" },
    });
    store().setElementTransform("lone", { scale: 2 });
    expect(node("lone")?.styleRules).toBeUndefined();
  });

  it("Default-only groups (transition, counters) and Free-layout geometry are refused in a state", () => {
    load([
      {
        id: "free",
        tag: "div",
        layoutMode: "free",
        dimensions: {
          preferredWidth: 400,
          preferredHeight: 300,
          offsetX: 0,
          offsetY: 0,
        },
        children: [
          {
            id: "c",
            tag: "div",
            freeLayout: { x: 0, y: 0, width: 50, height: 50 },
          },
        ],
      },
    ]);
    select("free");
    store().setStylingCondition(HOVER);
    store().setElementTransition("free", {
      property: "opacity",
      durationMs: 200,
      timingFunction: "ease",
      delayMs: 0,
    });
    store().setElementPadding("free", { top: 10 });
    select("c");
    store().setStylingCondition(HOVER);
    store().setElementMargin("c", { left: 4 });
    expect(node("free")?.styleRules).toBeUndefined();
    expect(node("c")?.styleRules).toBeUndefined();
    expect(store().past).toHaveLength(0);
    // Colours are fine on both.
    store().setElementBackground("c", { color: "#ff0000" });
    expect(rulesOf("c")).toHaveLength(1);
  });
});

describe("multi-selection", () => {
  it("a bulk field writes each element's own Hover rule (no whole-record copy), atomically, one Undo step", () => {
    load([
      {
        id: "a",
        tag: "button",
        text: "A",
        styleRules: [
          {
            id: "r-a",
            target: "element",
            condition: HOVER,
            groups: {
              background: { color: "#111111" },
              typography: { color: "#ffffff" },
            },
          },
        ],
      },
      { id: "b", tag: "button", text: "B" },
    ]);
    select("a", "b");
    store().setStylingCondition(HOVER);
    store().setElementsBackgroundField(["a", "b"], "color", "#ff0000");
    expect(rulesOf("a")[0]).toMatchObject({
      id: "r-a",
      groups: {
        background: { color: "#ff0000" },
        typography: { color: "#ffffff" },
      },
    });
    expect(rulesOf("b")[0].groups).toEqual({
      background: { color: "#ff0000" },
    });
    expect(store().past).toHaveLength(1);
    store().undo();
    expect(rulesOf("a")[0].groups.background).toEqual({ color: "#111111" });
    expect(node("b")?.styleRules).toBeUndefined();
    store().redo();
    expect(rulesOf("b")[0].groups.background).toEqual({ color: "#ff0000" });
  });

  it("a protected or incompatible member blocks the whole edit", () => {
    load([
      { id: "b", tag: "button", text: "B" },
      { id: "d", tag: "div" },
      {
        id: "lock",
        tag: "section",
        lockChildStyles: true,
        children: [{ id: "c", tag: "button", text: "C" }],
      },
    ]);
    select("b", "d");
    store().setStylingCondition({ self: ["disabled"] });
    store().setElementsBackgroundField(["b", "d"], "color", "#ff0000");
    expect(node("b")?.styleRules).toBeUndefined();
    select("b", "c");
    store().setStylingCondition(HOVER);
    store().setElementsBackgroundField(["b", "c"], "color", "#ff0000");
    expect(node("b")?.styleRules).toBeUndefined();
    expect(store().past).toHaveLength(0);
  });
});

describe("state-specific resets", () => {
  function setup() {
    load([
      {
        id: "b",
        tag: "button",
        text: "Go",
        background: { color: "#2563eb" },
        styleRules: [
          {
            id: "h",
            target: "element",
            condition: HOVER,
            groups: {
              background: { color: "#1d4ed8" },
              typography: { color: "#ffffff" },
            },
          },
          {
            id: "d",
            target: "element",
            condition: { self: ["disabled"] },
            groups: { background: { color: "#94a3b8" } },
          },
        ],
      },
    ]);
  }

  it("a category reset in Hover keeps Hover's other categories, Default and Disabled", () => {
    setup();
    store().resetStyling(["b"], {
      kind: "groups",
      groups: ["background"],
      condition: HOVER,
    });
    expect(rulesOf("b").find((rule) => rule.id === "h")?.groups).toEqual({
      typography: { color: "#ffffff" },
    });
    expect(node("b")?.background).toEqual({ color: "#2563eb" });
    expect(rulesOf("b").find((rule) => rule.id === "d")).toBeDefined();
  });

  it("resetting Hover removes only Hover; target reset removes Default and every Element rule; one Undo step each", () => {
    setup();
    store().resetStyling(["b"], { kind: "state", condition: HOVER });
    expect(rulesOf("b").map((rule) => rule.id)).toEqual(["d"]);
    expect(node("b")?.background).toEqual({ color: "#2563eb" });
    store().resetStyling(["b"], { kind: "target", target: "element" });
    expect(node("b")?.background).toBeUndefined();
    expect(node("b")?.styleRules).toBeUndefined();
    expect(store().past).toHaveLength(2);
    store().undo();
    expect(rulesOf("b").map((rule) => rule.id)).toEqual(["d"]);
  });
});

describe("state-aware CSS clipboard", () => {
  it("a section copied in Hover pastes into each destination's Hover rule, merging, with a fresh id and no duplicate", () => {
    load([
      {
        id: "src",
        tag: "button",
        text: "S",
        styleRules: [
          {
            id: "rs",
            target: "element",
            condition: HOVER,
            groups: { background: { color: "#1d4ed8" } },
          },
        ],
      },
      {
        id: "dst",
        tag: "button",
        text: "D",
        background: { color: "#000000" },
        styleRules: [
          {
            id: "rd",
            target: "element",
            condition: HOVER,
            groups: { typography: { color: "#ffffff" } },
          },
        ],
      },
    ]);
    select("src");
    store().setStylingCondition(HOVER);
    store().copyStyleSection("background");
    expect(store().styleClipboard).toMatchObject({
      condition: HOVER,
      groups: { background: { color: "#1d4ed8" } },
    });
    select("dst");
    store().pasteStyleSection("background");
    expect(node("dst")?.background).toEqual({ color: "#000000" });
    expect(rulesOf("dst")).toEqual([
      {
        id: "rd",
        target: "element",
        condition: HOVER,
        groups: {
          typography: { color: "#ffffff" },
          background: { color: "#1d4ed8" },
        },
      },
    ]);
  });

  it("a whole-element copy carries active state rules; a destination that can't take a state skips it with a notice", () => {
    load([
      {
        id: "src",
        tag: "button",
        text: "S",
        background: { color: "#2563eb" },
        styleRules: [
          {
            id: "h",
            target: "element",
            condition: HOVER,
            groups: { background: { color: "#1d4ed8" } },
          },
          {
            id: "dis",
            target: "element",
            condition: { self: ["disabled"] },
            groups: { background: { color: "#94a3b8" } },
          },
        ],
      },
      { id: "dst", tag: "div" },
    ]);
    select("src");
    store().copyStyle();
    select("dst");
    store().pasteStyle();
    expect(node("dst")?.background).toEqual({ color: "#2563eb" });
    expect(rulesOf("dst").map((rule) => [rule.condition, rule.groups])).toEqual(
      [[HOVER, { background: { color: "#1d4ed8" } }]],
    );
    expect(rulesOf("dst")[0].id).not.toBe("h");
    expect(store().editorNotice?.message).toMatch(/Disabled/);
    expect(store().past).toHaveLength(1);
  });
});

describe("live gestures in a state", () => {
  it("a gradient-stop drag abandoned in Hover restores the Hover rule exactly", () => {
    const gradient = (position: number) => ({
      sourceType: "gradient" as const,
      gradient: {
        type: "linear" as const,
        angle: 90,
        stops: [
          { id: "s1", color: "#000000", position: 0 },
          { id: "s2", color: "#ffffff", position },
        ],
      },
    });
    load([
      {
        id: "b",
        tag: "button",
        text: "Go",
        styleRules: [
          {
            id: "h",
            target: "element",
            condition: HOVER,
            groups: { background: gradient(100) },
          },
        ],
      },
    ]);
    select("b");
    store().setStylingCondition(HOVER);
    const loaded = store().document;
    store().beginTransaction();
    store().setElementBackgroundLive("b", gradient(40));
    expect(rulesOf("b")[0].groups.background).toEqual(gradient(40));
    store().restoreLiveBackgrounds();
    store().cancelTransaction();
    expect(store().document).toBe(loaded);
  });
});
