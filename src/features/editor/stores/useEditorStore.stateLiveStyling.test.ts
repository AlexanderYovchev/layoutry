import { afterEach, describe, expect, it } from "vitest";
import { STATE_GEOMETRY_REASONS, stateGeometryLimits } from "@/features/editor/commands/stateStylingCommands";
import { selectActiveLiveGesture, selectHasUnsavedChanges, useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { StyleRule } from "@/features/editor/types/styleRules";
import { findNodeById } from "@/features/editor/utils/findNodeById";

/*
 * BC-17.5.1 QA-01 — live styling gestures while a state is edited: the
 * live write lands in the state's own rule and is recorded as a
 * "style-rule" slice (the sheet compiles it live — no inline Default
 * slice); cancellation restores exactly; a state switch abandons it; one
 * Undo entry on commit. QA-02 — the store refusals and the shared
 * geometry-limit table agree.
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
afterEach(() => useEditorStore.setState(initialState, true));

const HOVER = { self: ["hover" as const] };
const FOCUS_VISIBLE = { self: ["focus-visible" as const] };
const gradient = (position: number, first = "#000000") => ({
  sourceType: "gradient" as const,
  gradient: {
    type: "linear" as const,
    angle: 90,
    stops: [
      { id: "s1", color: first, position: 0 },
      { id: "s2", color: "#ffffff", position },
    ],
  },
});
const rule = (id: string, condition: StyleRule["condition"], position: number): StyleRule => ({
  id,
  target: "element",
  condition,
  groups: { background: gradient(position, "#ff0000") },
});

function load(extra: Partial<EditorElementNode> = {}, children: EditorElementNode[] = []) {
  store().replaceDocument({
    id: "page-root",
    tag: "page",
    children: [
      {
        id: "b",
        tag: "button",
        text: "Go",
        background: gradient(100),
        styleRules: [rule("h", HOVER, 100), rule("f", FOCUS_VISIBLE, 50)],
        ...extra,
      },
      ...children,
    ],
  });
  useEditorStore.setState({ selection: { ids: ["b"], primaryId: "b" } });
  store().setStylingCondition(HOVER);
}
const node = (id: string) => findNodeById(store().document, id);
const hoverStops = () => node("b")?.styleRules?.find((entry) => entry.id === "h")?.groups.background?.gradient?.stops;

describe("live gradient in a state (QA-01)", () => {
  it("writes the Hover rule live as a style-rule slice; Default and Focus visible stay unchanged; commit = one Undo entry", () => {
    load();
    const before = store().document;
    const defaultBackground = node("b")?.background;
    const focusRule = node("b")?.styleRules?.find((entry) => entry.id === "f");
    store().beginTransaction();
    for (const position of [80, 60, 40]) store().setElementBackgroundLive("b", gradient(position, "#ff0000"));
    expect(selectActiveLiveGesture(store())?.slices).toEqual({ b: "style-rule" });
    expect(hoverStops()?.[1].position).toBe(40);
    expect(node("b")?.background).toBe(defaultBackground);
    expect(node("b")?.styleRules?.find((entry) => entry.id === "f")).toBe(focusRule);
    const past = store().past.length;
    store().commitTransaction();
    expect(store().past).toHaveLength(past + 1);
    expect(selectActiveLiveGesture(store())).toBeNull();
    store().undo();
    expect(store().document).toBe(before);
    store().redo();
    expect(hoverStops()?.[1].position).toBe(40);
  });

  it("Escape / pointer cancel restore the exact Hover rule: same document object, not dirty, redo kept, no history", () => {
    load();
    // A redo entry to preserve.
    store().setElementBackground("b", gradient(70, "#ff0000"));
    store().undo();
    const loaded = store().document;
    const future = store().future.length;
    const past = store().past.length;
    store().beginTransaction();
    store().setElementBackgroundLive("b", gradient(20, "#ff0000"));
    expect(store().document).not.toBe(loaded);
    store().restoreLiveBackgrounds();
    store().cancelTransaction();
    expect(store().document).toBe(loaded);
    expect(store().past).toHaveLength(past);
    expect(store().future).toHaveLength(future);
  });

  it("not dirty after cancelling on a freshly loaded project", () => {
    load();
    store().beginTransaction();
    store().setElementBackgroundLive("b", gradient(20, "#ff0000"));
    expect(selectHasUnsavedChanges(store())).toBe(true);
    store().restoreLiveBackgrounds();
    store().cancelTransaction();
    expect(selectHasUnsavedChanges(store())).toBe(false);
  });

  it("switching the edited state mid-gesture abandons it exactly (no write lands in the new state)", () => {
    load();
    const loaded = store().document;
    store().beginTransaction();
    store().setElementBackgroundLive("b", gradient(30, "#ff0000"));
    store().setStylingCondition(FOCUS_VISIBLE);
    expect(store().document).toBe(loaded);
    expect(store().transactionSnapshot).toBeNull();
    expect(selectActiveLiveGesture(store())).toBeNull();
  });

  it("box-shadow and filter live writes in a state are style-rule slices too; Default stays untouched", () => {
    load();
    store().beginTransaction();
    store().setElementFiltersLive("b", { opacity: 40 });
    expect(selectActiveLiveGesture(store())?.slices).toEqual({ b: "style-rule" });
    expect(node("b")?.filters).toBeUndefined();
    expect(node("b")?.styleRules?.find((entry) => entry.id === "h")?.groups.filters).toEqual({ opacity: 40 });
    store().restoreLiveBackgrounds();
    store().cancelTransaction();
    expect(node("b")?.styleRules?.find((entry) => entry.id === "h")?.groups.filters).toBeUndefined();
  });

  it("in Default the gradient drag keeps the BC-17.3 inline background-image slice", () => {
    load();
    store().setStylingCondition(null);
    store().beginTransaction();
    store().setElementBackgroundLive("b", gradient(10));
    expect(selectActiveLiveGesture(store())?.slices).toEqual({ b: "background-image" });
    store().restoreLiveBackgrounds();
    store().cancelTransaction();
  });

  it("a project replacement mid-gesture leaves no live gesture behind", () => {
    load();
    store().beginTransaction();
    store().setElementBackgroundLive("b", gradient(30, "#ff0000"));
    store().replaceDocument({ id: "page-root", tag: "page", children: [] });
    expect(selectActiveLiveGesture(store())).toBeNull();
    expect(store().stylingCondition).toBeNull();
  });

  it("a uniform fan-out live write gives each element its own Hover rule (ids kept), never another element's record", () => {
    load({}, [{ id: "c", tag: "button", text: "Two", background: gradient(100), styleRules: [rule("hc", HOVER, 100)] }]);
    useEditorStore.setState({ selection: { ids: ["b", "c"], primaryId: "c" } });
    store().setStylingCondition(HOVER);
    store().beginTransaction();
    store().setElementsSettings(["b", "c"], "background", gradient(55, "#ff0000"), { live: true });
    expect(node("b")?.styleRules?.map((entry) => entry.id)).toEqual(["h", "f"]);
    expect(node("c")?.styleRules?.map((entry) => entry.id)).toEqual(["hc"]);
    expect(node("c")?.styleRules?.[0].groups.background?.gradient?.stops[1].position).toBe(55);
    expect(node("b")?.background).toEqual(gradient(100));
    store().commitTransaction();
  });
});

describe("state geometry limits (QA-02)", () => {
  const freeDocument = (): EditorElementNode => ({
    id: "page-root",
    tag: "page",
    children: [
      {
        id: "free",
        tag: "div",
        layoutMode: "free",
        children: [{ id: "child", tag: "button", text: "B", freeLayout: { x: 10, y: 10, width: 80, height: 30 } }],
      },
      { id: "flow", tag: "p", text: "Flow" },
    ],
  });

  // BC-17.7.E: Width/Height and aspect ratio are authorable per state outside Free layout; canvas resize stays Default-only (OD-1).
  it("canvas resize is limited in every state; Width/Height only in Free contexts; Free limits only there; nothing in Default", () => {
    const document = freeDocument();
    const free = findNodeById(document, "free");
    const child = findNodeById(document, "child");
    const flow = findNodeById(document, "flow");
    if (!free || !child || !flow) throw new Error("fixture");
    expect(stateGeometryLimits(flow, document, null)).toEqual({});
    expect(Object.keys(stateGeometryLimits(flow, document, HOVER))).toEqual(["canvasResize"]);
    expect(Object.keys(stateGeometryLimits(child, free, HOVER)).sort()).toEqual(["canvasResize", "margin", "size", "sizeLimits"]);
    expect(Object.keys(stateGeometryLimits(free, document, HOVER)).sort()).toEqual(["borderWidth", "canvasResize", "freeContainerSize", "padding"]);
    // A pseudo-element's own size is a registry capability (::before / ::after boxes), not a Free limit.
    expect(Object.keys(stateGeometryLimits(flow, document, null, "before"))).toEqual(["canvasResize"]);
  });

  it("the store refuses exactly what the table limits, with the same text; a Flow element's limits are allowed", () => {
    store().replaceDocument(freeDocument());
    useEditorStore.setState({ selection: { ids: ["child"], primaryId: "child" } });
    store().setStylingCondition(HOVER);
    const before = store().document;
    store().setElementMargin("child", { top: 4 });
    expect(store().document).toBe(before);
    expect(store().editorNotice?.message).toContain(STATE_GEOMETRY_REASONS.margin);
    store().setSizeConstraints("child", { minWidth: 20 });
    expect(store().document).toBe(before);
    expect(store().editorNotice?.message).toContain(STATE_GEOMETRY_REASONS.sizeLimits);

    useEditorStore.setState({ selection: { ids: ["free"], primaryId: "free" } });
    store().setStylingCondition(HOVER);
    store().setElementPadding("free", { top: 4 });
    expect(store().document).toBe(before);
    expect(store().editorNotice?.message).toContain(STATE_GEOMETRY_REASONS.padding);

    useEditorStore.setState({ selection: { ids: ["flow"], primaryId: "flow" } });
    store().setStylingCondition(HOVER);
    store().setSizeConstraints("flow", { minWidth: 20 });
    expect(findNodeById(store().document, "flow")?.styleRules?.[0].groups.sizeConstraints).toEqual({ minWidth: 20 });
  });
});
