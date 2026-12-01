import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import type {
  PseudoContent,
  StyleRule,
} from "@/features/editor/types/styleRules";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import { InspectorGeneratedContentSection } from "@/features/inspector/components/InspectorGeneratedContentSection";

/*
 * BC-17.6.1 QA-08B — structured generated content across a multi-selection:
 * identical AUTHORED structures share one editor; different structures read
 * Mixed even when they happen to render the same number (two counters at
 * the same value are still different configurations); choosing a value
 * replaces the content on every element atomically (one Undo step), keeps
 * every element's other declarations and rule ids, and a style lock blocks
 * the whole write.
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
afterEach(() => useEditorStore.setState(initialState, true));

const steps = { kind: "document" as const, id: "counter-steps" };
const other = { kind: "document" as const, id: "counter-other" };
const counterContent = (ref: typeof steps): PseudoContent => ({
  kind: "parts",
  parts: [
    { kind: "text", text: "Step " },
    {
      kind: "counter",
      counter: ref,
      style: { kind: "predefined", style: "decimal" },
    },
  ],
});
const before = (
  id: string,
  content: PseudoContent,
  groups: StyleRule["groups"] = {},
): StyleRule => ({
  id,
  target: "before",
  condition: {},
  groups,
  content,
});

function setup(children: EditorElementNode[], lock = false) {
  store().replaceDocument({
    id: "page-root",
    tag: "page",
    styleAssets: {
      counters: [
        { id: "counter-steps", name: "Steps" },
        { id: "counter-other", name: "Other" },
      ],
    },
    children: [
      {
        id: "wrap",
        tag: "section",
        ...(lock ? { lockChildStyles: true } : {}),
        children,
      },
    ],
  });
  const ids = children.map((child) => child.id);
  useEditorStore.setState({
    selection: { ids, primaryId: ids[ids.length - 1] },
  });
  store().setStylingTarget("before");
  const nodes = ids
    .map((id) => findNodeById(store().document, id))
    .filter((node): node is EditorElementNode => node !== undefined);
  return render(<InspectorGeneratedContentSection nodes={nodes} />);
}
const mode = () => screen.getByRole("combobox", { name: "Generated content" });

describe("QA-08B generated content across a multi-selection", () => {
  it("identical structures share the editor (no Mixed)", () => {
    setup([
      {
        id: "a",
        tag: "p",
        text: "A",
        styleRules: [before("ra", counterContent(steps))],
      },
      {
        id: "b",
        tag: "p",
        text: "B",
        styleRules: [before("rb", counterContent(steps))],
      },
    ]);
    expect(mode()).toHaveValue("parts");
    expect(screen.queryByText(/different content/)).toBeNull();
  });

  it("different counter definitions are Mixed even when both would show the same number", () => {
    setup([
      {
        id: "a",
        tag: "p",
        text: "A",
        styleRules: [before("ra", counterContent(steps))],
      },
      {
        id: "b",
        tag: "p",
        text: "B",
        styleRules: [before("rb", counterContent(other))],
      },
    ]);
    expect(mode()).toHaveValue("mixed");
    expect(screen.getByText(/different content/)).toBeInTheDocument();
  });

  it("unset vs Empty is Mixed (distinct authored states)", () => {
    setup([
      {
        id: "a",
        tag: "p",
        text: "A",
        styleRules: [before("ra", { kind: "empty" })],
      },
      { id: "b", tag: "p", text: "B" },
    ]);
    expect(mode()).toHaveValue("mixed");
  });

  it("choosing a value replaces content on all, keeps each element's other declarations and rule ids, one Undo step", () => {
    setup([
      {
        id: "a",
        tag: "p",
        text: "A",
        styleRules: [
          before("ra", counterContent(steps), {
            typography: { color: "#111111" },
          }),
        ],
      },
      {
        id: "b",
        tag: "p",
        text: "B",
        styleRules: [
          before("rb", counterContent(other), {
            background: { color: "#222222" },
          }),
        ],
      },
    ]);
    const loaded = store().document;
    fireEvent.change(mode(), { target: { value: "empty" } });
    const ruleOf = (id: string) =>
      findNodeById(store().document, id)?.styleRules?.[0];
    expect(ruleOf("a")).toEqual(
      before("ra", { kind: "empty" }, { typography: { color: "#111111" } }),
    );
    expect(ruleOf("b")).toEqual(
      before("rb", { kind: "empty" }, { background: { color: "#222222" } }),
    );
    expect(store().past).toHaveLength(1);
    store().undo();
    expect(store().document).toBe(loaded);
  });

  it("a style lock on the elements blocks the whole write", () => {
    setup(
      [
        {
          id: "a",
          tag: "p",
          text: "A",
          styleRules: [before("ra", counterContent(steps))],
        },
        { id: "b", tag: "p", text: "B" },
      ],
      true,
    );
    const loaded = store().document;
    fireEvent.change(mode(), { target: { value: "empty" } });
    expect(store().document).toBe(loaded);
  });
});
