import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import { InspectorMultiNodeSummary } from "@/features/inspector/components/InspectorMultiNodeSummary";
import { InspectorNodeSummary } from "@/features/inspector/components/InspectorNodeSummary";
import { useInspectorPreferencesStore } from "@/features/inspector/stores/useInspectorPreferencesStore";

/*
 * BC-17.4 — the unified Inspector frame through the real sections, store
 * and history: category order and applicability, remembered expansion,
 * lazy mounting, search, unavailable-property explanations, modified
 * indicators and resets, the Logical sides disclosure, counters, Language
 * & direction, keyboard use and multi-selection effective Mixed values.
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

function load(children: EditorElementNode[]) {
  store().replaceDocument({
    id: "page-root",
    tag: "page",
    children: [{ id: "root-section", tag: "section", children }],
  });
}

/** Re-renders with the live node, as InspectorContent does. */
function Live({ id }: { id: string }) {
  const node = useEditorStore((state) => findNodeById(state.document, id));
  if (!node) return null;
  return (
    <InspectorNodeSummary
      node={node}
      parentId="root-section"
      parentLayoutMode="flow"
      parentFlowDisplay="block"
    />
  );
}

/** Cheap interactions (one event each): a full Inspector re-render per userEvent keystroke is what made these slow under load. */
const type = (element: HTMLElement, text: string) =>
  fireEvent.change(element, { target: { value: text } });
const enter = (element: HTMLElement) =>
  fireEvent.keyDown(element, { key: "Enter" });
const click = (element: HTMLElement) => fireEvent.click(element);

const categoryHeader = (name: string) => screen.getByRole("button", { name });
const categoryNames = () =>
  Array.from(document.querySelectorAll("[data-inspector-category]")).map(
    (section) => section.getAttribute("data-inspector-category"),
  );

describe("frame organization", () => {
  it("shows component properties apart from styling, and only applicable categories in the approved order", () => {
    load([{ id: "p", tag: "p", text: "Hello" }]);
    render(<Live id="p" />);
    expect(
      screen.getByRole("heading", { name: "Component properties" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Styling" }),
    ).toBeInTheDocument();
    expect(categoryNames()).toEqual([
      "layout",
      "size",
      "spacing",
      "typography",
      "fill",
      "borders",
      "effects",
      "transform",
      "motion",
      "counters",
    ]);
    // Shape & Mask is container-only; Advanced has no implemented control yet; Flex/Grid item don't apply under a block parent.
    expect(screen.queryByRole("button", { name: "Advanced" })).toBeNull();
    expect(screen.queryByText("Flex item")).toBeNull();
    // BC-17.6: Element and the paragraph's pseudo-element targets (text: before, after, selection, first line, first letter).
    expect(
      within(screen.getByLabelText("Styling target"))
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual([
      "Element",
      "Before (::before)",
      "After (::after)",
      "Selection (::selection)",
      "First Line (::first-line)",
      "First Letter (::first-letter)",
    ]);
    expect(
      within(screen.getByLabelText("Styling state"))
        .getAllByRole("option")
        .map((option) => option.textContent)
        .slice(0, 3),
    ).toEqual(["Default", "Hover", "Active"]);
    // BC-17.5: a paragraph's own states and its ancestors' states; never states it can't have, never deferred runtime states.
    const states = within(screen.getByLabelText("Styling state"))
      .getAllByRole("option")
      .map((option) => option.textContent);
    expect(states).toContain("Parent hover");
    expect(states).not.toContain("Checked");
    expect(states).not.toContain("Expanded");
  });

  it("an image has no Typography category (inapplicable), and search explains why", async () => {
    load([{ id: "img", tag: "img", src: "https://example.com/a.png" }]);
    render(<Live id="img" />);
    expect(screen.queryByRole("button", { name: "Typography" })).toBeNull();
    type(
      screen.getByRole("searchbox", { name: "Search properties" }),
      "font size",
    );
    expect(
      screen.getByRole("list", {
        name: "Matching properties not available here",
      }),
    ).toHaveTextContent(/no text of their own/);
  });
});

describe("expansion: remembered, lazy, never a document change", () => {
  it("Counters & Content starts collapsed and isn't mounted until opened", async () => {
    load([{ id: "p", tag: "p", text: "Hello" }]);
    render(<Live id="p" />);
    expect(
      screen.queryByRole("group", { name: "Project counters" }),
    ).toBeNull();
    click(categoryHeader("Counters & Content"));
    expect(
      screen.getByRole("group", { name: "Project counters" }),
    ).toBeInTheDocument();
  });

  it("collapsing a category mid-edit commits the edit and leaves no open transaction", async () => {
    load([{ id: "p", tag: "p", text: "Hello" }]);
    render(<Live id="p" />);
    const field = screen.getByLabelText("Font size");
    field.focus();
    type(field, "33");
    expect(store().transactionSnapshot).not.toBeNull();
    fireEvent.click(categoryHeader("Typography"));
    expect(store().transactionSnapshot).toBeNull();
    expect(findNodeById(store().document, "p")?.typography?.fontSize).toEqual({
      value: 33,
      unit: "px",
    });
    store().undo();
    expect(
      findNodeById(store().document, "p")?.typography?.fontSize,
    ).toBeUndefined();
  });
});

// Frame mechanics with probe subsections: InspectorStylingFrame.test.tsx.
describe("property search", () => {
  it("a logical query opens the Logical sides disclosure for the search only", async () => {
    load([{ id: "p", tag: "p", text: "Hello" }]);
    render(<Live id="p" />);
    type(
      screen.getByRole("searchbox", { name: "Search properties" }),
      "margin-inline-start",
    );
    expect(screen.getByLabelText("Margin inline start")).toBeInTheDocument();
    expect(
      useInspectorPreferencesStore.getState().logical.spacing,
    ).toBeUndefined();
  });
});

describe("modified indicators and resets", () => {
  it("marks categories with authored styling and resets one category in one Undo step", async () => {
    load([
      {
        id: "p",
        tag: "p",
        text: "Hello",
        typography: { color: "#ff0000" },
        spacing: { margin: { top: 2 } },
      },
    ]);
    render(<Live id="p" />);
    expect(
      document.querySelector(
        '[data-inspector-category="typography"] [data-category-modified="all"]',
      ),
    ).not.toBeNull();
    expect(
      document.querySelector(
        '[data-inspector-category="fill"] [data-category-modified]',
      ),
    ).toBeNull();
    click(screen.getByRole("button", { name: "Reset Typography" }));
    expect(findNodeById(store().document, "p")?.typography).toBeUndefined();
    expect(findNodeById(store().document, "p")?.spacing).toEqual({
      margin: { top: 2 },
    });
    expect(store().past).toHaveLength(1);
  });

  it("keeps the BC-11 section CSS menus reachable, and a multi-group category gets its own", () => {
    load([{ id: "p", tag: "p", text: "Hello" }]);
    render(<Live id="p" />);
    expect(
      screen.getByRole("button", { name: "Typography CSS actions" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Background CSS actions" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Border & Corners CSS actions" }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: "Spacing CSS actions" }),
    ).toHaveLength(1);
  });
});

describe("Logical sides", () => {
  it("opening the disclosure changes no data; typing a logical value writes only the logical twin", async () => {
    load([
      { id: "p", tag: "p", text: "Hello", spacing: { margin: { left: 4 } } },
    ]);
    render(<Live id="p" />);
    const before = store().document;
    const toggles = screen.getAllByRole("button", { name: "Logical sides" });
    click(toggles[1]); // Size is first in category order, Spacing second
    expect(store().document).toBe(before);
    const field = screen.getByLabelText("Margin inline start");
    type(field, "9");
    enter(field);
    expect(findNodeById(store().document, "p")?.spacing).toEqual({
      margin: { left: 4 },
      marginLogical: { inlineStart: 9 },
    });
    expect(
      screen.getByRole("list", { name: "Physical and logical collisions" }),
    ).toHaveTextContent("Margin left is overridden by margin inline start");
  });

  it("authored logical values open the disclosure automatically", () => {
    load([
      {
        id: "p",
        tag: "p",
        text: "Hello",
        spacing: { paddingLogical: { blockEnd: 3 } },
      },
    ]);
    render(<Live id="p" />);
    expect(
      screen.getByText("Shown because this section has logical values."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Padding block end")).toHaveValue(3);
  });

  it("Free-layout children don't get logical margins: the limitation is stated", async () => {
    store().replaceDocument({
      id: "page-root",
      tag: "page",
      children: [
        {
          id: "free",
          tag: "div",
          layoutMode: "free",
          children: [
            {
              id: "c",
              tag: "div",
              freeLayout: { x: 0, y: 0, width: 50, height: 50 },
            },
          ],
        },
      ],
    });
    const node = findNodeById(store().document, "c");
    if (!node) throw new Error("missing node");
    render(
      <InspectorNodeSummary
        node={node}
        parentId="free"
        parentLayoutMode="free"
        parentFlowDisplay="block"
      />,
    );
    click(screen.getAllByRole("button", { name: "Logical sides" })[1]);
    expect(screen.getAllByRole("note")[0]).toHaveTextContent(
      /Free-layout child/,
    );
  });
});

describe("Counters & Content", () => {
  it("creates a counter, adds an increment to the element, and edits its integer value", async () => {
    load([{ id: "p", tag: "p", text: "Hello" }]);
    render(<Live id="p" />);
    click(categoryHeader("Counters & Content"));
    const name = screen.getByLabelText("New counter name");
    type(name, "Steps");
    enter(name);
    const [definition] = store().document.styleAssets?.counters ?? [];
    expect(definition.name).toBe("Steps");
    click(screen.getByRole("button", { name: "Add increment" }));
    expect(findNodeById(store().document, "p")?.counters).toEqual({
      increment: [
        { counter: { kind: "document", id: definition.id }, value: 1 },
      ],
    });
    const value = screen.getByLabelText("Increment Steps value");
    type(value, "-2");
    enter(value);
    expect(
      findNodeById(store().document, "p")?.counters?.increment?.[0].value,
    ).toBe(-2);
    // A duplicate name is refused with a message.
    type(screen.getByLabelText("New counter name"), "steps");
    enter(screen.getByLabelText("New counter name"));
    expect(screen.getByRole("alert")).toHaveTextContent(
      'A counter named "Steps" already exists.',
    );
  });

  it("deleting a used counter asks first, with the usage count", async () => {
    store().replaceDocument({
      id: "page-root",
      tag: "page",
      styleAssets: { counters: [{ id: "c1", name: "Steps" }] },
      children: [
        {
          id: "root-section",
          tag: "section",
          children: [
            {
              id: "p",
              tag: "p",
              text: "x",
              counters: {
                reset: [{ counter: { kind: "document", id: "c1" } }],
              },
            },
          ],
        },
      ],
    });
    render(<Live id="p" />);
    click(categoryHeader("Counters & Content"));
    click(screen.getByRole("button", { name: "Delete counter Steps" }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent(
      "used by 1 element",
    );
    click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Delete",
      }),
    );
    expect(store().document.styleAssets).toBeUndefined();
    expect(findNodeById(store().document, "p")?.counters).toBeUndefined();
  });
});

describe("Language & direction", () => {
  it("writes the dir attribute (never CSS direction) and shows the inherited direction", async () => {
    load([{ id: "p", tag: "p", text: "Hello" }]);
    render(<Live id="p" />);
    const select = screen.getByLabelText("Text direction (dir)");
    expect(select).toHaveDisplayValue("Inherit (left to right)");
    fireEvent.change(select, { target: { value: "rtl" } });
    const node = findNodeById(store().document, "p");
    expect(node?.dir).toBe("rtl");
    expect(node?.typography).toBeUndefined();
    expect(store().past).toHaveLength(1);
  });
});

describe("multi-selection effective Mixed values (O11)", () => {
  it("a physical margin and an equivalent logical margin read as the same effective value, not Mixed", () => {
    load([
      {
        id: "a",
        tag: "p",
        text: "A",
        spacing: { margin: { top: 10, right: 10, bottom: 10, left: 10 } },
      },
      {
        id: "b",
        tag: "p",
        text: "B",
        spacing: {
          marginLogical: {
            blockStart: 10,
            blockEnd: 10,
            inlineStart: 10,
            inlineEnd: 10,
          },
        },
      },
    ]);
    const nodes = ["a", "b"]
      .map((id) => findNodeById(store().document, id))
      .filter((node): node is EditorElementNode => node !== undefined);
    act(() =>
      useEditorStore.setState({
        selection: { ids: ["a", "b"], primaryId: "b" },
      }),
    );
    render(<InspectorMultiNodeSummary nodes={nodes} />);
    expect(screen.getByLabelText("Margin")).toHaveValue(10);
  });

  it("dir=auto with a logical inline margin is shown as unknown, never as a guessed value", () => {
    load([
      {
        id: "a",
        tag: "p",
        text: "A",
        spacing: { margin: { top: 1, right: 1, bottom: 1, left: 1 } },
      },
      {
        id: "b",
        tag: "p",
        text: "B",
        dir: "auto",
        spacing: { marginLogical: { inlineStart: 1 } },
      },
    ]);
    const nodes = ["a", "b"]
      .map((id) => findNodeById(store().document, id))
      .filter((node): node is EditorElementNode => node !== undefined);
    render(<InspectorMultiNodeSummary nodes={nodes} />);
    // Empty (no number claimed) rather than 1 or 0.
    expect(screen.getByLabelText("Margin")).toHaveValue(null);
  });
});
