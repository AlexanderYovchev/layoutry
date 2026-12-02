import { afterEach, describe, expect, it } from "vitest";
import { compileDocumentSheet } from "@/features/canvas/styling/documentStyleCompiler";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import { createSelection } from "@/features/editor/types/selection";
import type { StyleCondition } from "@/features/editor/types/styleRules";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import { parseProjectFile } from "@/features/project/utils/parseProjectFile";
import {
  createProjectMetadata,
  serializeProject,
} from "@/features/project/utils/serializeProject";

/*
 * BC-17.7.B — the Stage B typography through the store: Default and state
 * routing (a state edit never touches Default), the Default-only direction
 * family, pseudo-element allow-lists, the ellipsis preset, structured part
 * edits merged per element (QA-05: features and variation axes separate),
 * atomic multi-selection edits, resets, the CSS clipboard (authored values
 * only), duplicate and save/reopen.
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
afterEach(() => useEditorStore.setState(initialState, true));

const px = (value: number) => ({ value, unit: "px" as const });
const HOVER: StyleCondition = { self: ["hover"] };
const node = (id: string) => findNodeById(store().document, id);
const load = (...children: EditorElementNode[]) =>
  store().replaceDocument({ id: "page-root", tag: "page", children });
const select = (...ids: string[]) =>
  useEditorStore.setState({
    selection: createSelection(ids, ids[ids.length - 1]),
  });
function inState(condition: StyleCondition, ...ids: string[]) {
  select(...ids);
  store().setStylingCondition(condition);
}
const hoverRule = (id: string) =>
  node(id)?.styleRules?.find((rule) => rule.condition.self?.[0] === "hover");
function saveAndReopen(): EditorElementNode {
  const parsed = parseProjectFile(
    serializeProject({
      metadata: createProjectMetadata({ id: "project-1", now: new Date(0) }),
      document: store().document,
    }),
  );
  if (!parsed.ok) throw new Error(parsed.error.message);
  return parsed.project.document;
}

describe("Default and state routing", () => {
  it("a Default edit writes the element; a Hover edit writes only the Hover rule, one Undo step each", () => {
    load({ id: "p", tag: "p", text: "x", typography: { color: "#111111" } });
    select("p");
    store().setElementsTypographyField(["p"], "textTransform", "uppercase");
    expect(node("p")?.typography).toEqual({
      color: "#111111",
      textTransform: "uppercase",
    });
    inState(HOVER, "p");
    const past = store().past.length;
    store().setElementsTypographyField(["p"], "textWrap", "balance");
    store().setElementsTypographyField(["p"], "textShadow", [
      {
        id: "s1",
        enabled: true,
        offsetX: px(1),
        offsetY: px(1),
        color: "#000",
      },
    ]);
    expect(node("p")?.typography).toEqual({
      color: "#111111",
      textTransform: "uppercase",
    });
    expect(hoverRule("p")?.groups.typography).toEqual({
      textWrap: "balance",
      textShadow: [
        {
          id: "s1",
          enabled: true,
          offsetX: px(1),
          offsetY: px(1),
          color: "#000",
        },
      ],
    });
    expect(store().past.length).toBe(past + 2);
    store().undo();
    expect(hoverRule("p")?.groups.typography).toEqual({ textWrap: "balance" });
  });

  it("direction, unicode-bidi, writing mode and text orientation are refused in a state (store boundary, not only the Inspector)", () => {
    load({ id: "p", tag: "p", text: "x" });
    inState(HOVER, "p");
    const before = store().document;
    for (const [field, value] of [
      ["direction", "rtl"],
      ["unicodeBidi", "isolate"],
      ["writingMode", "sideways-lr"],
      ["textOrientation", "upright"],
    ] as const) {
      store().setElementsTypographyField(["p"], field, value);
      expect(store().document).toBe(before);
    }
    expect(store().editorNotice?.message).toMatch(/Default state/);
    store().setStylingCondition(null);
    store().setElementsTypographyField(["p"], "writingMode", "sideways-lr");
    expect(node("p")?.typography?.writingMode).toBe("sideways-lr");
  });

  it("pseudo-element allow-lists decide (O15): ::placeholder takes text shadow and transform, not wrapping; ::marker takes no text shadow", () => {
    load(
      { id: "in", tag: "input" },
      { id: "ul", tag: "ul", children: [{ id: "li", tag: "li", text: "x" }] },
    );
    select("in");
    store().setStylingTarget("placeholder");
    store().setElementsTypographyField(["in"], "textTransform", "uppercase");
    store().setElementsTypographyField(["in"], "textShadow", [
      { id: "s", enabled: true, offsetX: px(1), offsetY: px(1), color: "#000" },
    ]);
    const placeholder = node("in")?.styleRules?.find(
      (rule) => rule.target === "placeholder",
    );
    expect(Object.keys(placeholder?.groups.typography ?? {}).sort()).toEqual([
      "textShadow",
      "textTransform",
    ]);
    const before = store().document;
    store().setElementsTypographyField(["in"], "textWrap", "balance");
    expect(store().document).toBe(before);
    select("li");
    store().setStylingTarget("marker");
    const markerBefore = store().document;
    store().setElementsTypographyField(["li"], "textShadow", [
      { id: "s", enabled: true, offsetX: px(1), offsetY: px(1), color: "#000" },
    ]);
    expect(store().document).toBe(markerBefore);
    store().setElementsTypographyField(["li"], "textTransform", "uppercase");
    expect(
      node("li")?.styleRules?.find((rule) => rule.target === "marker")?.groups
        .typography,
    ).toEqual({ textTransform: "uppercase" });
  });
});

describe("the ellipsis preset", () => {
  it("authors text-overflow, white-space and overflow on every target in one Undo step, keeping other styling", () => {
    load(
      { id: "a", tag: "p", text: "x", typography: { color: "#111111" } },
      { id: "b", tag: "h2", text: "y", display: { visibility: "visible" } },
    );
    select("a", "b");
    const before = store().document;
    store().applyTextEllipsisPreset(["a", "b"]);
    expect(node("a")?.typography).toEqual({
      color: "#111111",
      textOverflow: "ellipsis",
      whiteSpace: "nowrap",
    });
    expect(node("a")?.display).toEqual({ overflow: "hidden" });
    expect(node("b")?.display).toEqual({
      visibility: "visible",
      overflow: "hidden",
    });
    store().undo();
    expect(store().document).toBe(before);
  });

  it("in a state it writes that state's rule only", () => {
    load({ id: "a", tag: "p", text: "x" });
    inState(HOVER, "a");
    store().applyTextEllipsisPreset(["a"]);
    expect(node("a")?.typography).toBeUndefined();
    expect(node("a")?.display).toBeUndefined();
    expect(hoverRule("a")?.groups).toEqual({
      typography: { textOverflow: "ellipsis", whiteSpace: "nowrap" },
      display: { overflow: "hidden" },
    });
  });
});

describe("structured part edits (merged into each element's own value)", () => {
  it("emphasis colour on two elements keeps each element's own shape; removing every part unsets the value", () => {
    load(
      {
        id: "a",
        tag: "p",
        text: "x",
        typography: {
          textEmphasis: { style: { fill: "filled", shape: "dot" } },
        },
      },
      {
        id: "b",
        tag: "p",
        text: "y",
        typography: {
          textEmphasis: { style: { fill: "open", shape: "sesame" } },
        },
      },
    );
    select("a", "b");
    store().setElementsTypographyPart(["a", "b"], {
      field: "textEmphasis",
      patch: { color: "#16a34a" },
    });
    expect(node("a")?.typography?.textEmphasis).toEqual({
      style: { fill: "filled", shape: "dot" },
      color: "#16a34a",
    });
    expect(node("b")?.typography?.textEmphasis).toEqual({
      style: { fill: "open", shape: "sesame" },
      color: "#16a34a",
    });
    expect(store().past.length).toBe(1);
    store().setElementsTypographyPart(["a"], {
      field: "textEmphasis",
      patch: { style: undefined, color: undefined },
    });
    expect(node("a")?.typography).toBeUndefined();
  });

  it("QA-05: a feature edit never touches the variation axes and vice versa; each keeps the element's other entries", () => {
    load({
      id: "a",
      tag: "p",
      text: "x",
      typography: {
        fontFeatureSettings: [{ tag: "liga", value: 0 }],
        fontVariationSettings: [{ axis: "wght", value: 400 }],
      },
    });
    select("a");
    store().setElementsTypographyPart(["a"], {
      field: "fontFeatureSettings",
      tag: "smcp",
      value: 1,
    });
    store().setElementsTypographyPart(["a"], {
      field: "fontFeatureSettings",
      tag: "liga",
      value: 1,
    });
    expect(node("a")?.typography?.fontFeatureSettings).toEqual([
      { tag: "liga", value: 1 },
      { tag: "smcp", value: 1 },
    ]);
    expect(node("a")?.typography?.fontVariationSettings).toEqual([
      { axis: "wght", value: 400 },
    ]);
    store().setElementsTypographyPart(["a"], {
      field: "fontVariationSettings",
      axis: "slnt",
      value: -7.5,
    });
    store().setElementsTypographyPart(["a"], {
      field: "fontVariationSettings",
      axis: "wght",
      value: 650.25,
    });
    expect(node("a")?.typography?.fontVariationSettings).toEqual([
      { axis: "wght", value: 650.25 },
      { axis: "slnt", value: -7.5 },
    ]);
    expect(node("a")?.typography?.fontFeatureSettings).toHaveLength(2);
    store().setElementsTypographyField(["a"], "fontFeatureSettings", undefined);
    expect(node("a")?.typography?.fontFeatureSettings).toBeUndefined();
    expect(node("a")?.typography?.fontVariationSettings).toHaveLength(2);
  });

  it("ligature flags replace a ligature keyword; the 16-entry limit is respected", () => {
    load({
      id: "a",
      tag: "p",
      text: "x",
      typography: { fontVariantLigatures: { keyword: "none" } },
    });
    store().setElementsTypographyPart(["a"], {
      field: "fontVariantLigatures",
      patch: { common: true, historical: false },
    });
    expect(node("a")?.typography?.fontVariantLigatures).toEqual({
      common: true,
      historical: false,
    });
    const tags = [
      "liga",
      "clig",
      "dlig",
      "hlig",
      "calt",
      "kern",
      "smcp",
      "c2sc",
      "pcap",
      "onum",
      "lnum",
      "tnum",
      "pnum",
      "frac",
      "zero",
      "ordn",
    ] as const;
    for (const tag of tags)
      store().setElementsTypographyPart(["a"], {
        field: "fontFeatureSettings",
        tag,
        value: 1,
      });
    expect(node("a")?.typography?.fontFeatureSettings).toHaveLength(16);
    store().setElementsTypographyPart(["a"], {
      field: "fontFeatureSettings",
      tag: "swsh",
      value: 1,
    });
    expect(
      node("a")?.typography?.fontFeatureSettings?.some(
        (entry) => entry.tag === "swsh",
      ),
    ).toBe(false);
  });
});

describe("atomic multi-selection, resets and the CSS clipboard", () => {
  it("a protected target refuses the whole edit (nothing written, no history)", () => {
    load(
      { id: "a", tag: "p", text: "x" },
      {
        id: "lock",
        tag: "div",
        lockChildStyles: true,
        children: [{ id: "b", tag: "p", text: "y" }],
      },
    );
    select("a", "b");
    store().setElementsTypographyField(
      ["a", "b"],
      "textTransform",
      "uppercase",
    );
    expect(node("a")?.typography).toBeUndefined();
    expect(store().past).toHaveLength(0);
  });

  it("resets: a field (removes only it), a state's Typography (Default kept), the whole state", () => {
    load({
      id: "p",
      tag: "p",
      text: "x",
      typography: { textWrap: "balance", hyphens: "auto" },
    });
    select("p");
    store().setElementsTypographyField(["p"], "hyphens", undefined);
    expect(node("p")?.typography).toEqual({ textWrap: "balance" });
    inState(HOVER, "p");
    store().setElementsTypographyField(["p"], "textTransform", "uppercase");
    store().resetStyling(["p"], {
      kind: "groups",
      groups: ["typography"],
      condition: HOVER,
    });
    expect(hoverRule("p")).toBeUndefined();
    expect(node("p")?.typography).toEqual({ textWrap: "balance" });
    store().setStylingCondition(null);
    store().resetStyling(["p"], { kind: "groups", groups: ["typography"] });
    expect(node("p")?.typography).toBeUndefined();
  });

  it("CSS clipboard: Typography copies the AUTHORED Stage B fields (never values inherited from a container) and merges into the destination", () => {
    load(
      {
        id: "card",
        tag: "div",
        typography: { color: "#ffffff" },
        children: [
          {
            id: "src",
            tag: "p",
            text: "x",
            typography: {
              textTransform: "uppercase",
              textShadow: [
                {
                  id: "s1",
                  enabled: true,
                  offsetX: px(1),
                  offsetY: px(1),
                  color: "#000",
                },
              ],
              fontFeatureSettings: [{ tag: "smcp", value: 1 }],
              fontVariationSettings: [{ axis: "wght", value: 700 }],
            },
          },
        ],
      },
      {
        id: "dst",
        tag: "p",
        text: "y",
        typography: { letterSpacing: px(2), textTransform: "lowercase" },
      },
    );
    select("src");
    store().copyStyleSection("typography");
    select("dst");
    store().pasteStyleSection("typography");
    expect(node("dst")?.typography).toEqual({
      letterSpacing: px(2),
      textTransform: "uppercase",
      textShadow: [
        {
          id: "s1",
          enabled: true,
          offsetX: px(1),
          offsetY: px(1),
          color: "#000",
        },
      ],
      fontFeatureSettings: [{ tag: "smcp", value: 1 }],
      fontVariationSettings: [{ axis: "wght", value: 700 }],
    });
    expect(node("dst")?.typography?.color).toBeUndefined();
    store().undo();
    expect(node("dst")?.typography).toEqual({
      letterSpacing: px(2),
      textTransform: "lowercase",
    });
  });

  it("duplicate and save/reopen keep every Stage B field; reparenting changes the inheriting container (no inherited value is stored)", () => {
    load(
      {
        id: "dark",
        tag: "div",
        typography: { color: "#ffffff" },
        children: [
          {
            id: "p",
            tag: "p",
            text: "x",
            typography: {
              textWrap: "pretty",
              fontVariationSettings: [{ axis: "GRAD", value: -50 }],
            },
          },
        ],
      },
      {
        id: "light",
        tag: "div",
        typography: { color: "#111111" },
        children: [],
      },
    );
    select("p");
    store().duplicateSelection();
    const copies = (
      findNodeById(store().document, "dark")?.children ?? []
    ).filter((child) => child.typography?.textWrap === "pretty");
    expect(copies).toHaveLength(2);
    expect(saveAndReopen()).toEqual(store().document);
    store().moveElement("p", "light", "inside");
    expect(node("p")?.typography).toEqual({
      textWrap: "pretty",
      fontVariationSettings: [{ axis: "GRAD", value: -50 }],
    });
    const css = compileDocumentSheet(store().document, "preview");
    expect(css).toContain(":where(.ly-n-light *):not(");
    expect(css).toContain(":where(.ly-n-dark *):not(");
  });
});
