import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import { createSelection } from "@/features/editor/types/selection";
import {
  canonicalConditionKey,
  type StyleCondition,
  type StyleTargetId,
} from "@/features/editor/types/styleRules";
import type { TextShadowList } from "@/features/editor/types/typographyExtensions";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import { InspectorContent } from "@/features/inspector/components/InspectorContent";
import { useInspectorPreferencesStore } from "@/features/inspector/stores/useInspectorPreferencesStore";

/*
 * BC-17.7.B.1.1 (B1-QA-05) — the CONTINUOUS text-shadow controls (offset X/Y
 * and blur number fields, the colour text field) on the real Inspector, in
 * Default, a Hover state and ::before. They use the shared edit session
 * (useInspectorEditSession): live writes inside one merged transaction;
 * Escape restores exactly (the snapshot's own document object — values,
 * ids, order, enabled flags, history, Redo, nothing unsaved); Enter / blur /
 * a selection change / an unmount commit ONE Undo entry; a context switch
 * (state, target, Preview, project) leaves no stale write behind. None of
 * these controls captures the pointer (the native colour picker commits
 * once on change), so pointer cancel / lost capture don't apply to them.
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
beforeEach(() => {
  window.localStorage.clear();
  useInspectorPreferencesStore.setState({
    expanded: {},
    logical: {},
    hydrated: false,
  });
});
afterEach(() => useEditorStore.setState(initialState, true));

const px = (value: number) => ({ value, unit: "px" as const });
const SHADOWS: TextShadowList = [
  {
    id: "s1",
    enabled: true,
    offsetX: px(1),
    offsetY: px(1),
    blur: px(2),
    color: "#000000",
  },
  {
    id: "s2",
    enabled: false,
    offsetX: px(3),
    offsetY: px(3),
    color: "#ff0000",
  },
];
const HOVER: StyleCondition = { self: ["hover"] };

type Context = {
  name: string;
  condition: StyleCondition | null;
  target: StyleTargetId;
};
const CONTEXTS: Context[] = [
  { name: "Default", condition: null, target: "element" },
  { name: "Hover", condition: HOVER, target: "element" },
  { name: "::before", condition: null, target: "before" },
];

function elementFor(context: Context): EditorElementNode {
  if (context.condition === null && context.target === "element")
    return {
      id: "p",
      tag: "p",
      text: "x",
      typography: { textShadow: SHADOWS },
    };
  return {
    id: "p",
    tag: "p",
    text: "x",
    styleRules: [
      {
        id: "r",
        target: context.target,
        condition: context.condition ?? {},
        ...(context.target === "before"
          ? { content: { kind: "empty" as const } }
          : {}),
        groups: { typography: { textShadow: SHADOWS } },
      },
    ],
  };
}

/** The edited context's shadow list. */
function shadowsIn(context: Context): TextShadowList | undefined {
  const node = findNodeById(store().document, "p");
  if (context.condition === null && context.target === "element")
    return node?.typography?.textShadow;
  return node?.styleRules?.find(
    (rule) =>
      rule.target === context.target &&
      canonicalConditionKey(rule.condition) ===
        canonicalConditionKey(context.condition ?? {}),
  )?.groups.typography?.textShadow;
}

function show(context: Context) {
  store().replaceDocument({
    id: "page-root",
    tag: "page",
    children: [elementFor(context), { id: "other", tag: "p", text: "o" }],
  });
  useEditorStore.setState({ selection: createSelection(["p"], "p") });
  act(() => {
    if (context.condition) store().setStylingCondition(context.condition);
    if (context.target !== "element") store().setStylingTarget(context.target);
  });
  // A Redo step that an interrupted edit must keep: an unrelated edit, then Undo.
  act(() => store().setElementTypography("other", { color: "#123456" }));
  act(() => store().undo());
  const view = render(<InspectorContent />);
  const header = screen
    .getAllByRole("button", { name: "Text shadow" })
    .find((button) => button.hasAttribute("aria-expanded"));
  if (!header) throw new Error("no Text shadow subsection");
  fireEvent.click(header);
  return { view, header };
}
const offsetX = () => screen.getByLabelText("Text shadow offset x");
const colour = () => screen.getByLabelText("Text shadow colour");
function typeLive(input: HTMLElement, value: string) {
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value } });
}

describe.each(CONTEXTS)(
  "B1-QA-05 continuous text-shadow controls — $name",
  (context) => {
    it("live drafts write without history; Escape restores the exact document (ids, order, enabled flags), history and Redo", () => {
      show(context);
      const before = store().document;
      const past = store().past;
      const future = store().future;
      typeLive(offsetX(), "7");
      typeLive(offsetX(), "9");
      expect(shadowsIn(context)?.[0].offsetX).toEqual(px(9));
      expect(store().past).toBe(past);
      fireEvent.keyDown(offsetX(), { key: "Escape" });
      expect(store().document).toBe(before);
      expect(shadowsIn(context)).toEqual(SHADOWS);
      expect(store().past).toBe(past);
      expect(store().future).toBe(future);
      expect(store().transactionSnapshot).toBeNull();
    });

    it("several live drafts then Enter: ONE Undo entry; Undo and Redo restore both exactly", () => {
      show(context);
      const pastLength = store().past.length;
      typeLive(offsetX(), "5");
      typeLive(offsetX(), "6");
      fireEvent.keyDown(offsetX(), { key: "Enter" });
      expect(store().past).toHaveLength(pastLength + 1);
      expect(shadowsIn(context)).toEqual([
        { ...SHADOWS[0], offsetX: px(6) },
        SHADOWS[1],
      ]);
      act(() => store().undo());
      expect(shadowsIn(context)).toEqual(SHADOWS);
      act(() => store().redo());
      expect(shadowsIn(context)?.[0].offsetX).toEqual(px(6));
    });

    it("colour: a live valid colour, then Escape restores; a committed colour is one entry", () => {
      show(context);
      const before = store().document;
      typeLive(colour(), "#00ff00");
      expect(shadowsIn(context)?.[0].color).toBe("#00ff00");
      fireEvent.keyDown(colour(), { key: "Escape" });
      expect(store().document).toBe(before);
      const pastLength = store().past.length;
      typeLive(colour(), "#0000ff");
      fireEvent.keyDown(colour(), { key: "Enter" });
      expect(store().past).toHaveLength(pastLength + 1);
      expect(shadowsIn(context)?.map((entry) => entry.id)).toEqual([
        "s1",
        "s2",
      ]);
    });

    it("collapsing the subsection mid-edit commits the edit as one entry (the shared session's unmount contract); nothing stays open", () => {
      const { header } = show(context);
      const pastLength = store().past.length;
      typeLive(offsetX(), "4");
      fireEvent.click(header);
      expect(store().transactionSnapshot).toBeNull();
      expect(store().past).toHaveLength(pastLength + 1);
      expect(shadowsIn(context)?.[0].offsetX).toEqual(px(4));
    });

    it("a selection change mid-edit commits it to the edited element only; the new selection is never written", () => {
      show(context);
      const pastLength = store().past.length;
      typeLive(offsetX(), "8");
      act(() => store().selectOnly("other"));
      expect(store().transactionSnapshot).toBeNull();
      expect(store().past).toHaveLength(pastLength + 1);
      expect(shadowsIn(context)?.[0].offsetX).toEqual(px(8));
      expect(
        findNodeById(store().document, "other")?.typography,
      ).toBeUndefined();
    });

    it("entering Preview mid-edit leaves no open transaction and no unrecorded value", () => {
      show(context);
      const before = store().document;
      typeLive(offsetX(), "3");
      act(() => store().enterPreview());
      expect(store().transactionSnapshot).toBeNull();
      const after = shadowsIn(context)?.[0].offsetX;
      // Either restored exactly, or recorded as one Undo entry — never a live value outside history.
      if (store().document === before) expect(after).toEqual(px(1));
      else {
        expect(after).toEqual(px(3));
        act(() => store().undo());
        expect(shadowsIn(context)).toEqual(SHADOWS);
      }
    });

    it("a project switch mid-edit: the new document is never written by the old edit", () => {
      show(context);
      typeLive(offsetX(), "12");
      act(() =>
        store().replaceDocument({
          id: "page-root",
          tag: "page",
          children: [{ id: "z", tag: "p", text: "z" }],
        }),
      );
      const replaced = store().document;
      fireEvent.keyDown(document.body, { key: "Escape" });
      fireEvent.blur(document.activeElement ?? document.body);
      expect(store().document).toBe(replaced);
      expect(store().transactionSnapshot).toBeNull();
    });
  },
);

describe("B1-QA-05 context switches mid-edit", () => {
  it("switching the state mid-edit: the edit ends in its own state; nothing lands in the newly edited state", () => {
    show(CONTEXTS[1]);
    typeLive(offsetX(), "11");
    act(() => store().setStylingCondition(null));
    expect(store().transactionSnapshot).toBeNull();
    // Default never received the Hover draft.
    expect(
      findNodeById(store().document, "p")?.typography?.textShadow,
    ).toBeUndefined();
    const hover = shadowsIn(CONTEXTS[1])?.[0].offsetX;
    expect([1, 11]).toContain(hover?.value);
  });

  it("switching the target mid-edit: nothing lands in the element's own typography", () => {
    show(CONTEXTS[2]);
    typeLive(offsetX(), "11");
    act(() => store().setStylingTarget("element"));
    expect(store().transactionSnapshot).toBeNull();
    expect(
      findNodeById(store().document, "p")?.typography?.textShadow,
    ).toBeUndefined();
  });
});
