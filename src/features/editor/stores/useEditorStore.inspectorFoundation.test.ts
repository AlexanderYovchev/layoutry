import { afterEach, describe, expect, it } from "vitest";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import { findNodeById } from "@/features/editor/utils/findNodeById";

/*
 * BC-17.4 — the store actions behind the unified Inspector: resets,
 * logical conversion, counters, dir, accessibility fields, and the CSS
 * clipboard's logical fields and counter integrity. Each user action is
 * one history entry (or nothing), guarded by style protection where it is
 * styling.
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
afterEach(() => useEditorStore.setState(initialState, true));

function load(
  children: EditorElementNode[],
  extra: Partial<EditorElementNode> = {},
) {
  store().replaceDocument({ id: "page-root", tag: "page", children, ...extra });
}
const node = (id: string) => findNodeById(store().document, id);
const select = (...ids: string[]) =>
  useEditorStore.setState({
    selection: { ids, primaryId: ids[ids.length - 1] ?? null },
  });

describe("resetStyling", () => {
  it("is one Undo step, restored exactly on Undo and redone on Redo", () => {
    load([
      {
        id: "a",
        tag: "p",
        text: "x",
        typography: { color: "#ff0000" },
        spacing: { margin: { top: 4 } },
      },
    ]);
    const before = store().document;
    store().resetStyling(["a"], { kind: "all" });
    expect(node("a")?.typography).toBeUndefined();
    expect(store().past).toHaveLength(1);
    store().undo();
    expect(store().document).toEqual(before);
    store().redo();
    expect(node("a")?.typography).toBeUndefined();
  });

  it("a style lock on any element blocks the whole reset (no partial change)", () => {
    load([
      { id: "a", tag: "p", text: "x", typography: { color: "#ff0000" } },
      {
        id: "locked",
        tag: "section",
        lockChildStyles: true,
        children: [
          { id: "b", tag: "p", text: "y", typography: { color: "#00ff00" } },
        ],
      },
    ]);
    store().resetStyling(["a", "b"], { kind: "all" });
    expect(node("a")?.typography).toEqual({ color: "#ff0000" });
    expect(store().past).toHaveLength(0);
    expect(store().editorNotice).not.toBeNull();
  });
});

describe("convertLogicalSection", () => {
  it("converts atomically for every element and undoes in one step", () => {
    load([
      { id: "a", tag: "p", text: "x", spacing: { margin: { left: 3 } } },
      {
        id: "b",
        tag: "p",
        text: "x",
        dir: "rtl",
        spacing: { margin: { left: 3 } },
      },
    ]);
    store().convertLogicalSection(["a", "b"], "spacing", "toLogical");
    expect(node("a")?.spacing).toEqual({ marginLogical: { inlineStart: 3 } });
    expect(node("b")?.spacing).toEqual({ marginLogical: { inlineEnd: 3 } });
    expect(store().past).toHaveLength(1);
    store().undo();
    expect(node("a")?.spacing).toEqual({ margin: { left: 3 } });
  });

  it("a refusal changes nothing and explains why", () => {
    load([
      {
        id: "a",
        tag: "p",
        text: "x",
        dir: "auto",
        spacing: { margin: { left: 3 } },
      },
    ]);
    const before = store().document;
    store().convertLogicalSection(["a"], "spacing", "toLogical");
    expect(store().document).toBe(before);
    expect(store().editorNotice?.message).toMatch(/dir=auto/);
  });
});

describe("logical twins through the shared settings writer", () => {
  it("writes margin-inline-start for the whole selection in one step; physical edits keep the logical twins", () => {
    load([
      {
        id: "a",
        tag: "div",
        borderRadius: {
          radiusLogical: { startStart: { value: 5, unit: "px" } },
        },
      },
      { id: "b", tag: "div" },
    ]);
    store().setElementsSettings(["a", "b"], "marginLogical", {
      inlineStart: 12,
    });
    expect(node("a")?.spacing?.marginLogical).toEqual({ inlineStart: 12 });
    expect(node("b")?.spacing?.marginLogical).toEqual({ inlineStart: 12 });
    expect(store().past).toHaveLength(1);
    store().setElementsBorderRadiusAllCorners(["a"], { value: 2, unit: "px" });
    expect(node("a")?.borderRadius?.radiusLogical).toEqual({
      startStart: { value: 5, unit: "px" },
    });
    store().setElementMargin("a", { top: 1 });
    expect(node("a")?.spacing).toEqual({
      margin: { top: 1 },
      marginLogical: { inlineStart: 12 },
    });
  });
});

describe("counter definitions and operations", () => {
  it("create / rename / delete are each one Undo step; delete removes references; rename keeps them", () => {
    load([{ id: "a", tag: "p", text: "x" }]);
    const created = store().createCounterDefinition("Steps");
    if (!("id" in created)) throw new Error(created.message);
    store().setElementsSettings(["a"], "counters", {
      increment: [{ counter: { kind: "document", id: created.id }, value: 2 }],
    });
    expect(store().renameCounterDefinition(created.id, "Chapters")).toBeNull();
    expect(node("a")?.counters?.increment?.[0].counter).toEqual({
      kind: "document",
      id: created.id,
    });
    expect(store().past).toHaveLength(3);
    store().deleteCounterDefinition(created.id);
    expect(store().document.styleAssets).toBeUndefined();
    expect(node("a")?.counters).toBeUndefined();
    store().undo();
    expect(node("a")?.counters?.increment?.[0].value).toBe(2);
    expect(store().document.styleAssets?.counters).toEqual([
      { id: created.id, name: "Chapters" },
    ]);
  });

  it("invalid and duplicate names change nothing", () => {
    load([], { styleAssets: { counters: [{ id: "c1", name: "Steps" }] } });
    const before = store().document;
    expect("message" in store().createCounterDefinition(" steps ")).toBe(true);
    expect(store().renameCounterDefinition("c1", "")).not.toBeNull();
    expect(store().document).toBe(before);
  });

  it("deleting a counter used by a style-locked element is refused", () => {
    load(
      [
        {
          id: "lock",
          tag: "section",
          lockChildStyles: true,
          children: [
            {
              id: "a",
              tag: "p",
              text: "x",
              counters: {
                reset: [{ counter: { kind: "document", id: "c1" } }],
              },
            },
          ],
        },
      ],
      {
        styleAssets: { counters: [{ id: "c1", name: "Steps" }] },
      },
    );
    store().deleteCounterDefinition("c1");
    expect(store().document.styleAssets?.counters).toHaveLength(1);
  });
});

describe("CSS clipboard: counters and logical fields (BC-11 integrity)", () => {
  const steps = { counters: [{ id: "c1", name: "Steps" }] };

  it("same document: the copied counter operations keep their definition", () => {
    load(
      [
        {
          id: "src",
          tag: "p",
          text: "x",
          counters: {
            increment: [{ counter: { kind: "document", id: "c1" } }],
          },
          spacing: { marginLogical: { blockEnd: 6 } },
        },
        { id: "dst", tag: "p", text: "y", spacing: { margin: { top: 1 } } },
      ],
      { styleAssets: steps },
    );
    select("src");
    store().copyStyle();
    select("dst");
    store().pasteStyle();
    expect(node("dst")?.counters).toEqual({
      increment: [{ counter: { kind: "document", id: "c1" } }],
    });
    expect(node("dst")?.spacing).toEqual({
      margin: { top: 1 },
      marginLogical: { blockEnd: 6 },
    });
    expect(store().document.styleAssets?.counters).toEqual(steps.counters);
  });

  it("a deleted definition is recreated with its id; a foreign paste maps by name or creates — never a dangling reference", () => {
    load(
      [
        {
          id: "src",
          tag: "p",
          text: "x",
          counters: { reset: [{ counter: { kind: "document", id: "c1" } }] },
        },
        { id: "dst", tag: "p", text: "y" },
      ],
      { styleAssets: steps },
    );
    select("src");
    store().copyStyleSection("counters");
    store().deleteCounterDefinition("c1");
    select("dst");
    store().pasteStyleSection("counters");
    expect(store().document.styleAssets?.counters).toEqual([
      { id: "c1", name: "Steps" },
    ]);
    expect(node("dst")?.counters?.reset?.[0].counter).toEqual({
      kind: "document",
      id: "c1",
    });

    // Foreign: another opened document (a new session token) with a same-named counter.
    const clipboard = store().styleClipboard;
    load([{ id: "other", tag: "p", text: "z" }], {
      styleAssets: { counters: [{ id: "x9", name: "steps" }] },
    });
    useEditorStore.setState({
      styleClipboard: clipboard,
      documentSessionId: store().documentSessionId + 1,
    });
    select("other");
    store().pasteStyleSection("counters");
    expect(node("other")?.counters?.reset?.[0].counter).toEqual({
      kind: "document",
      id: "x9",
    });
    expect(store().editorNotice?.message).toMatch(/existing counter "steps"/);
  });

  it("logical sides a destination's context can't take are skipped and named, not silently dropped", () => {
    load([
      {
        id: "src",
        tag: "div",
        spacing: { paddingLogical: { inlineStart: 4 } },
      },
      { id: "free", tag: "div", layoutMode: "free" },
    ]);
    select("src");
    store().copyStyleSection("spacing");
    select("free");
    store().pasteStyleSection("spacing");
    expect(node("free")?.spacing).toBeUndefined();
    expect(store().editorNotice?.message).toBe(
      "No compatible CSS settings to paste.",
    );
  });
});

describe("dir and accessibility fields (component properties, not styling)", () => {
  it("dir is one Undo step and is not blocked by a style lock", () => {
    load([
      {
        id: "lock",
        tag: "section",
        lockChildStyles: true,
        children: [{ id: "a", tag: "p", text: "x" }],
      },
    ]);
    store().setElementDir("a", "rtl");
    expect(node("a")?.dir).toBe("rtl");
    expect(store().past).toHaveLength(1);
    store().setElementDir("a", undefined);
    expect(node("a")?.dir).toBeUndefined();
  });

  it("dir never travels with the CSS clipboard", () => {
    load([
      {
        id: "src",
        tag: "p",
        text: "x",
        dir: "rtl",
        typography: { color: "#ff0000" },
      },
      { id: "dst", tag: "p", text: "y" },
    ]);
    select("src");
    store().copyStyle();
    select("dst");
    store().pasteStyle();
    expect(node("dst")?.typography).toEqual({ color: "#ff0000" });
    expect(node("dst")?.dir).toBeUndefined();
  });

  it("accessibility fields only go where the tag allows, and Pagination-managed links stay managed", () => {
    load([
      { id: "p", tag: "p", text: "x" },
      { id: "btn", tag: "button", text: "Go" },
      {
        id: "pg",
        tag: "nav",
        component: "pagination",
        children: [{ id: "link", tag: "a", text: "1", href: "#" }],
      },
    ]);
    store().setElementAriaLabel("p", "Nope");
    expect(node("p")?.ariaLabel).toBeUndefined();
    store().setElementAriaLabel("btn", "Submit order");
    store().setElementDisabled("btn", true);
    expect(node("btn")).toMatchObject({
      ariaLabel: "Submit order",
      disabled: true,
    });
    store().setElementAriaCurrent("link", "page");
    expect(node("link")?.ariaCurrent).toBeUndefined();
  });
});
