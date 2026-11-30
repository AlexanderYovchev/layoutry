import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import { InspectorMultiNodeSummary } from "@/features/inspector/components/InspectorMultiNodeSummary";
import { InspectorNodeSummary } from "@/features/inspector/components/InspectorNodeSummary";
import { useInspectorPreferencesStore } from "@/features/inspector/stores/useInspectorPreferencesStore";

/*
 * BC-17.5 — state styling in the real Inspector: the state selector, no
 * document change on selection, state-specific writes through the existing
 * sections, lower-precedence value sources, Outline, state-aware search,
 * resets and modified indicators, the inactive ancestor notice, and Mixed
 * state values for a non-uniform multi-selection.
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
const HOVER = { self: ["hover" as const] };

beforeEach(() => {
  window.localStorage.clear();
  useInspectorPreferencesStore.setState({
    expanded: {},
    logical: {},
    hydrated: false,
  });
});
afterEach(() => useEditorStore.setState(initialState, true));

function load(children: EditorElementNode[], select: string[]) {
  store().replaceDocument({
    id: "page-root",
    tag: "page",
    children: [{ id: "wrap", tag: "section", children }],
  });
  useEditorStore.setState({
    selection: { ids: select, primaryId: select[select.length - 1] },
  });
}
const node = (id: string) => findNodeById(store().document, id);

function Single({ id }: { id: string }) {
  const current = useEditorStore((state) => findNodeById(state.document, id));
  return current ? (
    <InspectorNodeSummary
      node={current}
      parentId="wrap"
      parentLayoutMode="flow"
      parentFlowDisplay="block"
    />
  ) : null;
}
function Multi({ ids }: { ids: string[] }) {
  const documentModel = useEditorStore((state) => state.document);
  const nodes = ids
    .map((id) => findNodeById(documentModel, id))
    .filter((entry): entry is EditorElementNode => entry !== undefined);
  return nodes.length > 1 ? <InspectorMultiNodeSummary nodes={nodes} /> : null;
}
const chooseState = (label: string) => {
  const select = screen.getByLabelText("Styling state");
  const option = within(select)
    .getAllByRole("option")
    .find((entry) => entry.textContent === label);
  if (!option) throw new Error(`no state option ${label}`);
  fireEvent.change(select, { target: { value: option.getAttribute("value") } });
};
const commitText = (label: string, value: string) => {
  const field = screen.getByLabelText(label);
  fireEvent.change(field, { target: { value } });
  fireEvent.keyDown(field, { key: "Enter" });
};

describe("state selector", () => {
  it("offers Default, the element's states, curated compounds and ancestor states, and choosing one writes nothing", () => {
    load([{ id: "cb", tag: "input", inputType: "checkbox" }], ["cb"]);
    render(<Single id="cb" />);
    const labels = within(screen.getByLabelText("Styling state"))
      .getAllByRole("option")
      .map((option) => option.textContent);
    expect(labels).toEqual(
      expect.arrayContaining([
        "Default",
        "Hover",
        "Focus visible",
        "Checked",
        "Invalid",
        "Hover + Checked",
        "Focus visible + Checked",
        "Parent hover",
      ]),
    );
    // No fake form semantics: Layoutry never makes a checkbox required, read-only, disabled or (script-only) indeterminate.
    for (const absent of [
      "Required",
      "Read-only",
      "Disabled",
      "Indeterminate",
      "Expanded",
      "Open",
      "Selected",
    ])
      expect(labels).not.toContain(absent);
    const groups = within(screen.getByLabelText("Styling state"))
      .getAllByRole("group")
      .map((group) => group.getAttribute("label"));
    expect(groups).toEqual([
      "States",
      "Combined states",
      "Parent / ancestor states",
    ]);
    const before = store().document;
    chooseState("Checked");
    expect(store().document).toBe(before);
    expect(store().past).toHaveLength(0);
    expect(
      screen.getByRole("status", { name: "" }).textContent ?? "",
    ).toBeTruthy();
    expect(screen.getByText(/Editing/)).toHaveTextContent("Editing Checked");
  });

  it("hides what isn't per-state CSS (content layout, transition, counters) while a state is edited", () => {
    load([{ id: "box", tag: "div", children: [] }], ["box"]);
    render(<Single id="box" />);
    expect(
      document.querySelector('[data-inspector-category="motion"]'),
    ).not.toBeNull();
    chooseState("Hover");
    expect(screen.queryByRole("button", { name: "Content Layout" })).toBeNull();
    expect(
      document.querySelector('[data-inspector-category="motion"]'),
    ).toBeNull();
    expect(
      document.querySelector('[data-inspector-category="counters"]'),
    ).toBeNull();
    expect(screen.queryByLabelText("Width")).toBeNull();
  });
});

describe("state-specific editing", () => {
  it("a Hover edit through the existing Background section writes only the Hover rule; the source note shows Default's values", () => {
    load(
      [
        {
          id: "b",
          tag: "button",
          text: "Go",
          background: { color: "#2563eb" },
          typography: { color: "#ffffff" },
        },
      ],
      ["b"],
    );
    render(<Single id="b" />);
    chooseState("Hover");
    const fill = document.querySelector<HTMLElement>(
      '[data-inspector-category="fill"]',
    );
    if (!fill) throw new Error("no Fill & Background category");
    expect(
      within(fill).getByRole("note", { name: "Values not set in Hover" }),
    ).toHaveTextContent(/Background color: #2563eb/);
    commitText("Background color", "#1d4ed8");
    expect(node("b")?.background).toEqual({ color: "#2563eb" });
    expect(node("b")?.styleRules?.[0]).toMatchObject({
      condition: HOVER,
      groups: { background: { color: "#1d4ed8" } },
    });
    expect(
      document.querySelector(
        '[data-inspector-category="fill"] [data-category-modified="all"]',
      ),
    ).not.toBeNull();
    // Back in Default the section shows Default again.
    chooseState("Default");
    expect(screen.getByLabelText("Background color")).toHaveValue("#2563eb");
  });

  it("an authored value a higher state overrides is flagged; Reset Hover styling removes only Hover", () => {
    load(
      [
        {
          id: "b",
          tag: "button",
          text: "Go",
          styleRules: [
            {
              id: "h",
              target: "element",
              condition: HOVER,
              groups: { background: { color: "#1d4ed8" } },
            },
            {
              id: "d",
              target: "element",
              condition: { self: ["disabled"] },
              groups: { background: { color: "#94a3b8" } },
            },
          ],
        },
      ],
      ["b"],
    );
    render(<Single id="b" />);
    chooseState("Hover");
    expect(
      screen.getByRole("note", { name: "Values not set in Hover" }),
    ).toHaveTextContent("Background color — Disabled overrides this when it applies");
    fireEvent.click(
      screen.getByRole("button", { name: "Reset Hover styling" }),
    );
    expect(node("b")?.styleRules?.map((rule) => rule.id)).toEqual(["d"]);
    expect(store().past).toHaveLength(1);
  });

  it("Outline in Focus visible: authorable, with guidance; Default keeps the native focus ring until a value is set", () => {
    load([{ id: "b", tag: "button", text: "Go" }], ["b"]);
    render(<Single id="b" />);
    expect(
      screen.getByText(/the browser's own focus ring is kept/),
    ).toBeInTheDocument();
    chooseState("Focus visible");
    commitText("Outline width", "2");
    fireEvent.change(screen.getByLabelText("Outline style"), {
      target: { value: "solid" },
    });
    expect(node("b")?.outline).toBeUndefined();
    expect(node("b")?.styleRules?.[0]).toMatchObject({
      condition: { self: ["focus-visible"] },
      groups: { outline: { width: { value: 2, unit: "px" }, style: "solid" } },
    });
    expect(store().past).toHaveLength(2);
  });

  it("search respects the state: outline is found in Focus visible; content layout is explained, not shown", () => {
    load([{ id: "box", tag: "div", children: [] }], ["box"]);
    render(<Single id="box" />);
    chooseState("Hover");
    fireEvent.change(
      screen.getByRole("searchbox", { name: "Search properties" }),
      { target: { value: "outline" } },
    );
    expect(screen.getByLabelText("Outline width")).toBeInTheDocument();
    fireEvent.change(
      screen.getByRole("searchbox", { name: "Search properties" }),
      { target: { value: "justify content" } },
    );
    expect(
      screen.getByRole("list", {
        name: "Matching properties not available here",
      }),
    ).toHaveTextContent(/can’t be saved per state yet/);
  });

  it("a category reset in a state clears that state's category only", () => {
    load(
      [
        {
          id: "b",
          tag: "button",
          text: "Go",
          background: { color: "#000000" },
          styleRules: [
            {
              id: "h",
              target: "element",
              condition: HOVER,
              groups: {
                background: { color: "#111111" },
                typography: { color: "#ffffff" },
              },
            },
          ],
        },
      ],
      ["b"],
    );
    render(<Single id="b" />);
    chooseState("Hover");
    fireEvent.click(
      screen.getByRole("button", { name: "Reset Fill & Background" }),
    );
    expect(node("b")?.styleRules?.[0].groups).toEqual({
      typography: { color: "#ffffff" },
    });
    expect(node("b")?.background).toEqual({ color: "#000000" });
  });
});

describe("inactive ancestor styling", () => {
  it("an ancestor rule that no longer resolves is kept and explained", () => {
    store().replaceDocument({
      id: "page-root",
      tag: "page",
      children: [
        {
          id: "p",
          tag: "p",
          text: "x",
          styleRules: [
            {
              id: "r",
              target: "element",
              condition: {
                ancestor: { scope: { kind: "component" }, atom: "hover" },
              },
              groups: { typography: { color: "#ff0000" } },
            },
          ],
        },
      ],
    });
    useEditorStore.setState({ selection: { ids: ["p"], primaryId: "p" } });
    render(
      (() => {
        const current = node("p");
        return current ? (
          <InspectorNodeSummary
            node={current}
            parentId="page-root"
            parentLayoutMode="flow"
            parentFlowDisplay="block"
          />
        ) : null;
      })(),
    );
    expect(
      screen.getByRole("status", { name: "Inactive styling" }),
    ).toHaveTextContent(/No component .* contains this element now/); // BC-17.5.2: a Component rule says why
    expect(node("p")?.styleRules).toHaveLength(1);
  });
});

describe("multi-selection in a state", () => {
  it("different Hover backgrounds, no Canvas to read: Unknown (never the authored fallback, O11); typing one value writes each element's own Hover rule, one Undo step", () => {
    load(
      [
        {
          id: "a",
          tag: "button",
          text: "A",
          styleRules: [
            {
              id: "ra",
              target: "element",
              condition: HOVER,
              groups: {
                background: { color: "#111111" },
                typography: { color: "#ffffff" },
              },
            },
          ],
        },
        {
          id: "b",
          tag: "button",
          text: "B",
          styleRules: [
            {
              id: "rb",
              target: "element",
              condition: HOVER,
              groups: { background: { color: "#222222" } },
            },
          ],
        },
      ],
      ["a", "b"],
    );
    act(() => store().setStylingCondition(HOVER));
    render(<Multi ids={["a", "b"]} />);
    const field = screen.getByLabelText("Background color");
    // BC-17.5.1: nothing is rendered here, so the effective values can't be read (Mixed with a Canvas: InspectorStateEffectiveValues.test).
    expect(field).toHaveAttribute("placeholder", "Unknown");
    commitText("Background color", "#ff0000");
    expect(node("a")?.styleRules?.[0]).toMatchObject({
      id: "ra",
      groups: {
        background: { color: "#ff0000" },
        typography: { color: "#ffffff" },
      },
    });
    expect(node("b")?.styleRules?.[0]).toMatchObject({
      id: "rb",
      groups: { background: { color: "#ff0000" } },
    });
    expect(node("a")?.background).toBeUndefined();
    expect(store().past).toHaveLength(1);
  });
});
