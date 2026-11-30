import { afterEach, describe, expect, it } from "vitest";
import {
  selectActiveLiveGesture,
  selectStylingCondition,
  selectStylingTarget,
  useEditorStore,
} from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import type {
  PseudoContent,
  StyleRule,
} from "@/features/editor/types/styleRules";
import { findNodeById } from "@/features/editor/utils/findNodeById";

/*
 * BC-17.6 — pseudo-element authoring in the real store: the target is
 * editor UI state (no document change); writes go to each element's own
 * (target, condition) rule; per-target allow-lists and contexts are refused
 * at the boundary; generated content is typed and validated; the drop cap
 * is one Undo step; target resets; the CSS clipboard carries pseudo rules
 * and their counters (same document keeps ids, another maps by name);
 * live pseudo writes are style-rule slices.
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
afterEach(() => useEditorStore.setState(initialState, true));

const node = (id: string) => findNodeById(store().document, id);
const rule = (id: string, target: StyleRule["target"]) =>
  node(id)?.styleRules?.find(
    (entry) =>
      entry.target === target && Object.keys(entry.condition).length === 0,
  );
const select = (ids: string[]) =>
  useEditorStore.setState({
    selection: { ids, primaryId: ids[ids.length - 1] },
  });

function load(
  children: EditorElementNode[],
  counters = [{ id: "counter-steps", name: "Steps" }],
) {
  store().replaceDocument({
    id: "page-root",
    tag: "page",
    styleAssets: { counters },
    children: [{ id: "wrap", tag: "section", children }],
  });
}

const steps = { kind: "document" as const, id: "counter-steps" };
const numbered: PseudoContent = {
  kind: "parts",
  parts: [
    { kind: "text", text: "Step " },
    {
      kind: "counter",
      counter: steps,
      style: { kind: "predefined", style: "decimal-leading-zero" },
    },
  ],
};

describe("target selection (BC-17.6)", () => {
  it("choosing a target writes nothing, keeps the state, and belongs to the selection it was chosen for", () => {
    load([
      { id: "p", tag: "p", text: "Hi" },
      { id: "q", tag: "p", text: "There" },
    ]);
    select(["p"]);
    const before = store().document;
    const past = store().past.length;
    store().setStylingCondition({ self: ["hover"] });
    store().setStylingTarget("before");
    expect(store().document).toBe(before);
    expect(store().past).toHaveLength(past);
    expect(selectStylingTarget(store())).toBe("before");
    expect(selectStylingCondition(store())).toEqual({ self: ["hover"] });
    select(["q"]);
    expect(selectStylingTarget(store())).toBe("element");
    store().replaceDocument({ id: "page-root", tag: "page", children: [] });
    expect(store().stylingCondition).toBeNull();
  });
});

describe("pseudo-element writes", () => {
  it("a Background edit on ::before goes to its own Default rule; the element is untouched; one Undo step", () => {
    load([
      { id: "b", tag: "button", text: "Go", background: { color: "#000000" } },
    ]);
    select(["b"]);
    store().setStylingTarget("before");
    store().setElementBackground("b", { color: "#ff0000" });
    expect(node("b")?.background).toEqual({ color: "#000000" });
    expect(rule("b", "before")?.groups.background).toEqual({
      color: "#ff0000",
    });
    store().undo();
    expect(node("b")?.styleRules).toBeUndefined();
  });

  it("a pseudo-element in a state writes the (target, state) rule only", () => {
    load([{ id: "b", tag: "button", text: "Go" }]);
    select(["b"]);
    store().setStylingTarget("after");
    store().setStylingCondition({ self: ["hover"] });
    store().setElementTransform("b", { translateX: 4 });
    expect(node("b")?.styleRules).toEqual([
      expect.objectContaining({
        target: "after",
        condition: { self: ["hover"] },
        groups: { transform: { translateX: 4 } },
      }),
    ]);
  });

  it("allow-lists are enforced at the store: ::placeholder refuses a background and a font-size write outside its list is fine", () => {
    load([{ id: "i", tag: "input", inputType: "text", placeholder: "Name" }]);
    select(["i"]);
    store().setStylingTarget("placeholder");
    const before = store().document;
    store().setElementBackground("i", { color: "#ff0000" });
    expect(store().document).toBe(before);
    expect(store().editorNotice?.message).toMatch(/Placeholder/);
    store().setElementTypography("i", {
      color: "#64748b",
      textAlign: "center",
    });
    expect(store().document).toBe(before); // textAlign isn't allowed on ::placeholder
    store().setElementTypography("i", { color: "#64748b" });
    expect(rule("i", "placeholder")?.groups.typography).toEqual({
      color: "#64748b",
    });
  });

  it("first-line / first-letter are refused on a Flexbox container (context), and accepted on a paragraph", () => {
    load([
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
            columnGap: 0,
          },
        },
        children: [],
      },
      { id: "p", tag: "p", text: "Para" },
    ]);
    select(["f"]);
    store().setStylingTarget("first-line");
    const before = store().document;
    store().setElementTypography("f", { color: "#ff0000" });
    expect(store().document).toBe(before);
    select(["p"]);
    store().setStylingTarget("first-line");
    store().setElementTypography("p", { color: "#ff0000" });
    expect(rule("p", "first-line")?.groups.typography).toEqual({
      color: "#ff0000",
    });
  });

  it("a live pseudo write is a style-rule slice (compiled live by the sheet, never painted inline)", () => {
    load([{ id: "b", tag: "button", text: "Go" }]);
    select(["b"]);
    store().setStylingTarget("before");
    store().beginTransaction();
    store().setElementFiltersLive("b", { opacity: 40 });
    expect(selectActiveLiveGesture(store())?.slices).toEqual({
      b: "style-rule",
    });
    store().restoreLiveBackgrounds();
    store().cancelTransaction();
    expect(node("b")?.styleRules).toBeUndefined();
  });
});

describe("generated content", () => {
  it("sets, replaces and removes typed content on the (target, state) rule; removing keeps the styling", () => {
    load([{ id: "h", tag: "h2", text: "Title" }]);
    select(["h"]);
    store().setStylingTarget("before");
    store().setPseudoContent(["h"], { kind: "empty" });
    expect(rule("h", "before")).toMatchObject({
      groups: {},
      content: { kind: "empty" },
    });
    store().setElementBackground("h", { color: "#ff0000" });
    store().setPseudoContent(["h"], numbered);
    expect(rule("h", "before")?.content).toEqual(numbered);
    store().setPseudoContent(["h"], undefined);
    expect(rule("h", "before")?.content).toBeUndefined();
    expect(rule("h", "before")?.groups.background).toEqual({
      color: "#ff0000",
    });
  });

  it("refuses invalid content (raw text over 200 characters, unknown counter, non-content target)", () => {
    load([{ id: "h", tag: "h2", text: "Title" }]);
    select(["h"]);
    store().setStylingTarget("before");
    const before = store().document;
    store().setPseudoContent(["h"], {
      kind: "parts",
      parts: [{ kind: "text", text: "x".repeat(201) }],
    });
    store().setPseudoContent(["h"], {
      kind: "parts",
      parts: [
        {
          kind: "counter",
          counter: { kind: "document", id: "missing" },
          style: { kind: "predefined", style: "decimal" },
        },
      ],
    });
    store().setStylingTarget("selection");
    store().setPseudoContent(["h"], { kind: "empty" });
    expect(store().document).toBe(before);
  });
});

describe("drop cap", () => {
  it("switching modes is one Undo step each and keeps the fields exclusive", () => {
    load([{ id: "p", tag: "p", text: "Once upon a time" }]);
    select(["p"]);
    store().setStylingTarget("first-letter");
    store().setDropCap(["p"], {
      mode: "initial-letter",
      value: { lines: 3, sink: 2 },
    });
    expect(rule("p", "first-letter")?.groups).toEqual({
      typography: { initialLetter: { lines: 3, sink: 2 } },
    });
    store().setDropCap(["p"], { mode: "float", side: "inline-start" });
    expect(rule("p", "first-letter")?.groups).toEqual({
      display: { float: "inline-start" },
    });
    store().undo();
    expect(rule("p", "first-letter")?.groups).toEqual({
      typography: { initialLetter: { lines: 3, sink: 2 } },
    });
    store().setDropCap(["p"], { mode: "inline" });
    expect(node("p")?.styleRules).toBeUndefined();
  });

  it("a float is refused on ::before (element float arrives in BC-17.7)", () => {
    load([{ id: "p", tag: "p", text: "Text" }]);
    select(["p"]);
    store().setStylingTarget("before");
    const before = store().document;
    store().setElementDisplay("p", { float: "left" });
    expect(store().document).toBe(before);
  });
});

describe("resets", () => {
  it("target reset removes only that target's rules; content reset keeps the styling", () => {
    load([
      {
        id: "b",
        tag: "button",
        text: "Go",
        styleRules: [
          {
            id: "r1",
            target: "before",
            condition: {},
            groups: { background: { color: "#000000" } },
            content: { kind: "empty" },
          },
          {
            id: "r2",
            target: "after",
            condition: {},
            groups: {},
            content: { kind: "empty" },
          },
          {
            id: "r3",
            target: "element",
            condition: { self: ["hover"] },
            groups: { background: { color: "#111111" } },
          },
        ],
      },
    ]);
    store().resetStyling(["b"], { kind: "content", target: "before" });
    expect(rule("b", "before")).toMatchObject({
      id: "r1",
      groups: { background: { color: "#000000" } },
    });
    expect(rule("b", "before")?.content).toBeUndefined();
    store().resetStyling(["b"], { kind: "target", target: "after" });
    expect(node("b")?.styleRules?.map((entry) => entry.id)).toEqual([
      "r1",
      "r3",
    ]);
    store().resetStyling(["b"], {
      kind: "state",
      condition: {},
      target: "before",
    });
    expect(node("b")?.styleRules?.map((entry) => entry.id)).toEqual(["r3"]);
  });
});

describe("CSS clipboard with pseudo-elements and counters", () => {
  const source = (): EditorElementNode => ({
    id: "step",
    tag: "div",
    counters: { increment: [{ counter: steps }] },
    styleRules: [
      {
        id: "s-b",
        target: "before",
        condition: {},
        groups: { typography: { fontWeight: 700 } },
        content: numbered,
      },
    ],
  });

  it("same document: the pseudo rule and its content paste with the SAME counter (the sequence continues)", () => {
    load([source(), { id: "other", tag: "div" }]);
    select(["step"]);
    store().copyStyle();
    select(["other"]);
    store().pasteStyle();
    const pasted = rule("other", "before");
    expect(pasted?.content).toEqual(numbered);
    expect(pasted?.id).not.toBe("s-b");
    expect(store().document.styleAssets?.counters).toHaveLength(1);
  });

  it("another document: maps by name when the name exists, creates it otherwise; one Undo step restores both", () => {
    load([source()]);
    select(["step"]);
    store().copyStyle();
    // A different document without a "Steps" counter.
    useEditorStore.setState({
      documentSessionId: store().documentSessionId + 1,
    });
    store().replaceDocument({
      id: "page-root",
      tag: "page",
      children: [
        { id: "wrap", tag: "section", children: [{ id: "dest", tag: "div" }] },
      ],
    });
    select(["dest"]);
    const before = store().document;
    store().pasteStyle();
    const counters = store().document.styleAssets?.counters ?? [];
    expect(counters.map((definition) => definition.name)).toEqual(["Steps"]);
    const part = rule("dest", "before")?.content;
    expect(
      part?.kind === "parts" && part.parts[1].kind === "counter"
        ? part.parts[1].counter
        : undefined,
    ).toEqual({ kind: "document", id: counters[0].id });
    store().undo();
    expect(store().document).toBe(before);
  });

  it("never copies component identity onto the destination", () => {
    load([
      { ...source(), tag: "div", component: "card" },
      { id: "plain", tag: "div" },
    ]);
    select(["step"]);
    store().copyStyle();
    select(["plain"]);
    store().pasteStyle();
    expect(node("plain")?.component).toBeUndefined();
  });
});
