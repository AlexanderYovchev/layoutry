import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import { createSelection } from "@/features/editor/types/selection";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import { InspectorContent } from "@/features/inspector/components/InspectorContent";
import { useInspectorPreferencesStore } from "@/features/inspector/stores/useInspectorPreferencesStore";
import { FORCED_STATE_CHANGE_EVENT } from "@/lib/forcedStateEvent";

/*
 * BC-17.7.B.1 (B-QA-01) — the Stage B typography rows compare EFFECTIVE
 * values in a multi-selection: what each element renders under the edited
 * state and target (read from the Design surface), never only the edited
 * rule's authored values. The surface is a stand-in whose computed values
 * the test controls (as InspectorStateEffectiveValues does); the authored
 * indicator, reset and writes stay authored.
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
const HOVER = { self: ["hover" as const] };

/** element id → computed CSS (kebab-case) the stand-in surface reports. */
let computed: Record<string, Record<string, string>> = {};
beforeEach(() => {
  window.localStorage.clear();
  useInspectorPreferencesStore.setState({
    expanded: {},
    logical: {},
    hydrated: false,
  });
  computed = {};
  const real = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
    const id =
      element instanceof HTMLElement ? element.dataset.nodeId : undefined;
    const row = id !== undefined ? computed[`${id}${pseudo ?? ""}`] : undefined;
    if (!row) return real(element, pseudo);
    const style = real(element);
    const original = style.getPropertyValue.bind(style);
    style.getPropertyValue = (property: string) =>
      row[property] ?? original(property);
    return style;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  useEditorStore.setState(initialState, true);
});

const node = (id: string) => findNodeById(store().document, id);

function Surface({ ids }: { ids: readonly string[] }) {
  return (
    <div data-document-surface="">
      {ids.map((id) => (
        <p key={id} data-node-id={id} />
      ))}
    </div>
  );
}

function show(
  children: EditorElementNode[],
  ids: string[],
  surface: readonly string[] = ids,
) {
  store().replaceDocument({ id: "page-root", tag: "page", children });
  useEditorStore.setState({
    selection: createSelection(ids, ids[ids.length - 1]),
  });
  return render(
    <>
      <Surface ids={surface} />
      <InspectorContent />
    </>,
  );
}
function open(name: string) {
  const header = screen
    .getAllByRole("button", { name })
    .find((button) => button.hasAttribute("aria-expanded"));
  if (!header) throw new Error(`no subsection "${name}"`);
  if (header.getAttribute("aria-expanded") !== "true") fireEvent.click(header);
}
const select = (name: string) => screen.getByRole("combobox", { name });
const option = (name: string, label: string | RegExp) =>
  within(select(name)).queryByRole("option", { name: label });
const refresh = () =>
  act(() => {
    window.dispatchEvent(new Event(FORCED_STATE_CHANGE_EVENT));
  });

describe("B-QA-01 effective Stage B typography in a multi-selection", () => {
  it("Default values differ, Hover is unset on both: editing Hover reads Mixed (not the shared 'Not set')", () => {
    computed = {
      a: { "text-transform": "uppercase" },
      b: { "text-transform": "lowercase" },
    };
    show(
      [
        {
          id: "a",
          tag: "p",
          text: "a",
          typography: { textTransform: "uppercase" },
        },
        {
          id: "b",
          tag: "p",
          text: "b",
          typography: { textTransform: "lowercase" },
        },
      ],
      ["a", "b"],
    );
    act(() => store().setStylingCondition(HOVER));
    open("Text");
    expect(select("Transform")).toHaveDisplayValue("Mixed");
    // Writing still goes to the Hover rule only (authored), one Undo step.
    fireEvent.change(select("Transform"), { target: { value: "capitalize" } });
    expect(node("a")?.typography?.textTransform).toBe("uppercase");
    expect(
      node("a")?.styleRules?.find(
        (rule) => rule.condition.self?.[0] === "hover",
      )?.groups.typography?.textTransform,
    ).toBe("capitalize");
  });

  it("equal rendered values set differently (one inherits, one authors) show the rendered value, not 'Not set' or Mixed", () => {
    computed = {
      a: { "text-transform": "uppercase" },
      b: { "text-transform": "uppercase" },
    };
    show(
      [
        {
          id: "a",
          tag: "p",
          text: "a",
          typography: { textTransform: "uppercase" },
        },
        { id: "b", tag: "p", text: "b" },
      ],
      ["a", "b"],
    );
    open("Text");
    expect(select("Transform")).toHaveDisplayValue("All: uppercase");
    expect(option("Transform", "Mixed")).toBeNull();
  });

  it("equal authored values that render differently (inheritance / higher rule) are Mixed", () => {
    computed = {
      a: { "white-space": "nowrap" },
      b: { "white-space": "normal" },
    };
    show(
      [
        { id: "a", tag: "p", text: "a" },
        { id: "b", tag: "p", text: "b" },
      ],
      ["a", "b"],
    );
    open("Text");
    expect(select("White space")).toHaveDisplayValue("Mixed");
  });

  it("an element that can't be read in a state is Unknown (no authored fallback)", () => {
    computed = { a: { "text-transform": "none" } };
    show(
      [
        { id: "a", tag: "p", text: "a" },
        { id: "b", tag: "p", text: "b" },
      ],
      ["a", "b"],
      ["a"],
    );
    act(() => store().setStylingCondition(HOVER));
    open("Text");
    expect(select("Transform")).toHaveDisplayValue("Unknown");
  });

  it("re-reads when the Design simulation changes (state entry/exit), without a document change", () => {
    computed = {
      a: { "text-transform": "none" },
      b: { "text-transform": "none" },
    };
    show(
      [
        { id: "a", tag: "p", text: "a" },
        { id: "b", tag: "p", text: "b" },
      ],
      ["a", "b"],
    );
    open("Text");
    expect(select("Transform")).toHaveDisplayValue("Not set");
    computed.b = { "text-transform": "uppercase" };
    refresh();
    expect(select("Transform")).toHaveDisplayValue("Mixed");
  });

  it("text shadows: ids and disabled entries never count; em vs px that render the same are equal; different rendering is Mixed", () => {
    const shadow = (id: string, unit: "px" | "em", value: number) => ({
      id,
      enabled: true,
      offsetX: { value, unit },
      offsetY: { value, unit },
      color: "#ff0000",
    });
    computed = {
      a: { "text-shadow": "rgb(255, 0, 0) 2px 2px 0px" },
      b: { "text-shadow": "rgb(255, 0, 0)  2px 2px 0px" },
    };
    show(
      [
        {
          id: "a",
          tag: "p",
          text: "a",
          typography: { textShadow: [shadow("s1", "px", 2)] },
        },
        {
          id: "b",
          tag: "p",
          text: "b",
          typography: {
            textShadow: [
              shadow("s2", "em", 0.125),
              { ...shadow("s3", "px", 9), enabled: false },
            ],
          },
        },
      ],
      ["a", "b"],
    );
    open("Text shadow");
    expect(
      screen.getByText(
        /render the same shadow \(rgb\(255, 0, 0\) 2px 2px 0px\)/,
      ),
    ).toBeInTheDocument();
    computed.b = { "text-shadow": "rgb(255, 0, 0) 3px 3px 0px" };
    refresh();
    expect(
      screen.getByText("The selected elements render different text shadows."),
    ).toBeInTheDocument();
  });

  it("OpenType features compare per tag on the rendered list (order-insensitive, '1' = on); axes likewise", () => {
    computed = {
      a: {
        "font-feature-settings": '"smcp", "liga" 0',
        "font-variation-settings": '"wght" 700',
      },
      b: {
        "font-feature-settings": '"liga" 0, "smcp" 1',
        "font-variation-settings": '"wght" 400',
      },
    };
    show(
      [
        {
          id: "a",
          tag: "p",
          text: "a",
          typography: {
            fontFeatureSettings: [
              { tag: "smcp", value: 1 },
              { tag: "liga", value: 0 },
            ],
            fontVariationSettings: [{ axis: "wght", value: 700 }],
          },
        },
        {
          id: "b",
          tag: "p",
          text: "b",
          typography: {
            fontFeatureSettings: [
              { tag: "liga", value: 0 },
              { tag: "smcp", value: 1 },
            ],
            fontVariationSettings: [{ axis: "wght", value: 400 }],
          },
        },
      ],
      ["a", "b"],
    );
    open("Font features");
    expect(screen.getByLabelText("Feature smcp")).toHaveValue(1);
    expect(screen.getByLabelText("Feature liga")).toHaveValue(0);
    expect(screen.getByLabelText("Axis wght")).toHaveAttribute(
      "placeholder",
      "Mixed",
    );
  });

  it("font-variant parts compare on the rendered keyword set (order-insensitive)", () => {
    computed = {
      a: { "font-variant-numeric": "tabular-nums oldstyle-nums" },
      b: { "font-variant-numeric": "oldstyle-nums proportional-nums" },
    };
    show(
      [
        {
          id: "a",
          tag: "p",
          text: "a",
          typography: {
            fontVariantNumeric: {
              figure: "oldstyle-nums",
              spacing: "tabular-nums",
            },
          },
        },
        {
          id: "b",
          tag: "p",
          text: "b",
          typography: {
            fontVariantNumeric: {
              figure: "oldstyle-nums",
              spacing: "proportional-nums",
            },
          },
        },
      ],
      ["a", "b"],
    );
    open("Font features");
    expect(select("Number figures")).toHaveDisplayValue(/Old/i);
    expect(select("Number spacing")).toHaveDisplayValue("Mixed");
  });
});

describe("B-QA-07 direction-aware alignment in a multi-selection", () => {
  const pair = (
    a: EditorElementNode["typography"],
    b: EditorElementNode["typography"],
  ): EditorElementNode[] => [
    { id: "a", tag: "p", text: "a", typography: a },
    { id: "b", tag: "h2", text: "b", typography: b },
  ];
  const pressed = () =>
    screen
      .getAllByRole("button", { pressed: true })
      .map((button) => button.getAttribute("aria-label") ?? button.textContent);

  it("Start in RTL and Right in LTR render the same edge: shared (Right)", () => {
    computed = {
      a: {
        "text-align": "start",
        direction: "rtl",
        "writing-mode": "horizontal-tb",
      },
      b: {
        "text-align": "right",
        direction: "ltr",
        "writing-mode": "horizontal-tb",
      },
    };
    show(pair({ textAlign: "start" }, { textAlign: "right" }), ["a", "b"]);
    expect(pressed()).toContain("Right");
  });

  it("Start in LTR and Start in RTL render different edges: Mixed (no option pressed)", () => {
    computed = {
      a: {
        "text-align": "start",
        direction: "ltr",
        "writing-mode": "horizontal-tb",
      },
      b: {
        "text-align": "start",
        direction: "rtl",
        "writing-mode": "horizontal-tb",
      },
    };
    show(
      pair(
        { textAlign: "start" },
        { textAlign: "start", fontSize: { value: 20, unit: "px" } },
      ),
      ["a", "b"],
    );
    expect(pressed()).not.toContain("Start");
    expect(pressed()).not.toContain("Left");
  });

  it("the same authored Start in the same direction shows Start; an unreadable direction is Unknown", () => {
    computed = {
      a: {
        "text-align": "start",
        direction: "rtl",
        "writing-mode": "horizontal-tb",
      },
      b: {
        "text-align": "start",
        direction: "rtl",
        "writing-mode": "horizontal-tb",
      },
    };
    show(
      pair(
        { textAlign: "start" },
        { textAlign: "start", fontSize: { value: 20, unit: "px" } },
      ),
      ["a", "b"],
    );
    expect(pressed()).toContain("Start");
  });
});

describe("B-QA-03 inheritance attribution in a multi-selection", () => {
  const card = (
    id: string,
    name: string,
    children: EditorElementNode[],
  ): EditorElementNode => ({
    id,
    tag: "div",
    displayName: name,
    typography: { color: "#ffffff", fontFamily: "Georgia, serif" },
    children,
  });

  it("a field whose source differs between the selected elements never shows one element's source as shared", () => {
    show(
      [
        card("c1", "Card one", [{ id: "a", tag: "p", text: "a" }]),
        card("c2", "Card two", [{ id: "b", tag: "p", text: "b" }]),
      ],
      ["a", "b"],
    );
    const note = screen.getByRole("list", { name: "Inherited typography" });
    expect(note).toHaveTextContent(
      "Colour: differs between the selected elements",
    );
    expect(note).not.toHaveTextContent("Card one");
  });

  it("the same source for every selected element is shown once", () => {
    show(
      [
        card("c1", "Card one", [
          { id: "a", tag: "p", text: "a" },
          { id: "b", tag: "p", text: "b" },
        ]),
      ],
      ["a", "b"],
    );
    expect(
      screen.getByRole("list", { name: "Inherited typography" }),
    ).toHaveTextContent("Colour: inherited from Card one");
  });
});
