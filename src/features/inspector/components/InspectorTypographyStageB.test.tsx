import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import { createSelection } from "@/features/editor/types/selection";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import { InspectorContent } from "@/features/inspector/components/InspectorContent";
import { useInspectorPreferencesStore } from "@/features/inspector/stores/useInspectorPreferencesStore";

/*
 * BC-17.7.B — the Stage B typography subsections in the real Inspector:
 * collapsed (unmounted) until opened, every control writing through the
 * store (one Undo step), state routing, the Default-only Direction
 * subsection, pseudo-element allow-lists, Mixed in a multi-selection,
 * search opening the matching subsection, the text-shadow list, separate
 * feature / axis lists, and the container inheritance notes.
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

const node = (id: string) => findNodeById(store().document, id);
function show(children: EditorElementNode[], ids: string[]) {
  store().replaceDocument({ id: "page-root", tag: "page", children });
  useEditorStore.setState({
    selection: createSelection(ids, ids[ids.length - 1]),
  });
  return render(<InspectorContent />);
}
/** A subsection header (a toggle with aria-expanded), not any other button with the same name. */
const subsection = (name: string) => {
  const header = screen
    .getAllByRole("button", { name })
    .find((button) => button.hasAttribute("aria-expanded"));
  if (!header) throw new Error(`no subsection "${name}"`);
  return header;
};
const hasSubsection = (name: string) =>
  screen
    .queryAllByRole("button", { name })
    .some((button) => button.hasAttribute("aria-expanded"));
function open(name: string) {
  const header = subsection(name);
  if (header.getAttribute("aria-expanded") !== "true") fireEvent.click(header);
}
const select = (name: string) => screen.getByRole("combobox", { name });

describe("Stage B subsections", () => {
  it("start collapsed with no controls mounted; opening Text edits through the store in one Undo step", () => {
    show([{ id: "p", tag: "p", text: "x" }], ["p"]);
    for (const name of [
      "Text",
      "Decoration",
      "Font features",
      "Text shadow",
      "Direction & writing mode",
    ])
      expect(subsection(name)).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("combobox", { name: "Transform" })).toBeNull();
    open("Text");
    fireEvent.change(select("Transform"), { target: { value: "uppercase" } });
    fireEvent.change(select("Wrap"), { target: { value: "balance" } });
    expect(node("p")?.typography).toEqual({
      textTransform: "uppercase",
      textWrap: "balance",
    });
    expect(store().past).toHaveLength(2);
    fireEvent.change(select("Transform"), { target: { value: "" } });
    expect(node("p")?.typography).toEqual({ textWrap: "balance" });
  });

  it("the ellipsis preset sets overflow, white space and text overflow; a list item explains why its line clamp can't apply", () => {
    show(
      [
        { id: "p", tag: "p", text: "x" },
        {
          id: "ul",
          tag: "ul",
          children: [
            { id: "li", tag: "li", text: "y", typography: { lineClamp: 2 } },
          ],
        },
      ],
      ["p"],
    );
    open("Text");
    fireEvent.click(
      screen.getByRole("button", { name: "Truncate with ellipsis" }),
    );
    expect(node("p")?.typography).toEqual({
      textOverflow: "ellipsis",
      whiteSpace: "nowrap",
    });
    expect(node("p")?.display).toEqual({ overflow: "hidden" });
    expect(store().past).toHaveLength(1);
    act(() =>
      useEditorStore.setState({ selection: createSelection(["li"], "li") }),
    );
    open("Text");
    expect(
      screen.getAllByText(/would remove the list item.s marker/).length,
    ).toBeGreaterThan(0);
  });

  it("in a Hover state: Direction & writing mode isn't offered (Default-only); a Text edit writes only the Hover rule", () => {
    show(
      [
        {
          id: "p",
          tag: "p",
          text: "x",
          typography: { textTransform: "lowercase" },
        },
      ],
      ["p"],
    );
    act(() => store().setStylingCondition({ self: ["hover"] }));
    expect(hasSubsection("Direction & writing mode")).toBe(false);
    open("Text");
    fireEvent.change(select("Transform"), { target: { value: "uppercase" } });
    expect(node("p")?.typography).toEqual({ textTransform: "lowercase" });
    expect(node("p")?.styleRules?.[0].groups.typography).toEqual({
      textTransform: "uppercase",
    });
  });

  it("B-QA-02 / B1-QA-01: a Hover clamp names the state whose display stops it, and says when it can never apply", () => {
    show(
      [
        {
          id: "p",
          tag: "p",
          text: "x",
          styleRules: [
            {
              id: "h",
              target: "element",
              condition: { self: ["hover"] },
              groups: { typography: { lineClamp: 2 } },
            },
            {
              id: "a",
              target: "element",
              condition: { self: ["active"] },
              groups: { display: { display: "inline-block" } },
            },
          ],
        },
      ],
      ["p"],
    );
    act(() => store().setStylingCondition({ self: ["hover"] }));
    open("Text");
    expect(
      screen.getByText(/The clamp isn't applied while Active wins the display/),
    ).toBeInTheDocument();
    // B1-QA-01: a clamp whose own non-block display always wins never applies — said so.
    act(() =>
      store().setElementsSettings(["p"], "display", { display: "inline" }),
    );
    expect(screen.getByText(/This clamp never applies/)).toBeInTheDocument();
    expect(screen.queryByText(/a state line clamp isn't applied/)).toBeNull();
  });

  it("B-QA-05: ::before offers the Stage B rows; block-container fields say they need a block display", () => {
    show([{ id: "p", tag: "p", text: "x" }], ["p"]);
    act(() => store().setStylingTarget("before"));
    open("Text");
    expect(select("Transform")).toBeInTheDocument();
    // Indent, Wrap and Text overflow (three rows) carry the note.
    expect(
      screen.getAllByRole("button", {
        name: /Applies only when this pseudo-element's Display is Block/,
      }),
    ).toHaveLength(3);
    // B1-QA-04: vertical-align is the inverse (inline generated boxes only).
    expect(
      screen.getByRole("button", {
        name: /Applies only while this pseudo-element's Display is Inline/,
      }),
    ).toBeInTheDocument();
    // B.2 (B2-OD-1): line clamp is offered on a generated box, with its Block-only note.
    expect(screen.getByLabelText("Line clamp")).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: /Clamps only while this pseudo-element's winning Display is Block/,
      }),
    ).toBeInTheDocument();
  });

  it("::placeholder shows only its allowed rows (O15): Transform, Word spacing and (B.2) Wrap, not White space", () => {
    show([{ id: "in", tag: "input" }], ["in"]);
    act(() => store().setStylingTarget("placeholder"));
    open("Text");
    expect(select("Transform")).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: "Word spacing kind" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Wrap" })).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "White space" })).toBeNull();
    expect(hasSubsection("Direction & writing mode")).toBe(false);
  });

  it("multi-selection: with no rendered surface the values can't be read (Unknown — B-QA-01; effective cases in InspectorTypographyEffective); one choice sets every element in one Undo step", () => {
    show(
      [
        {
          id: "a",
          tag: "p",
          text: "x",
          typography: { textTransform: "uppercase" },
        },
        { id: "b", tag: "h2", text: "y" },
      ],
      ["a", "b"],
    );
    open("Text");
    expect(
      within(select("Transform")).getByRole("option", { name: "Unknown" }),
    ).toBeInTheDocument();
    fireEvent.change(select("Transform"), { target: { value: "capitalize" } });
    expect(node("a")?.typography?.textTransform).toBe("capitalize");
    expect(node("b")?.typography?.textTransform).toBe("capitalize");
    expect(store().past).toHaveLength(1);
  });

  it("search opens the subsection that holds the matching field (temporarily)", () => {
    show([{ id: "p", tag: "p", text: "x" }], ["p"]);
    fireEvent.change(
      screen.getByRole("searchbox", { name: "Search properties" }),
      { target: { value: "text shadow" } },
    );
    expect(subsection("Text shadow")).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByRole("button", { name: "Add text shadow" }),
    ).toBeInTheDocument();
  });
});

describe("text shadow, font features and variable axes", () => {
  it("adds, disables and removes text shadows (no spread, no inset)", () => {
    show([{ id: "p", tag: "p", text: "x" }], ["p"]);
    open("Text shadow");
    fireEvent.click(screen.getByRole("button", { name: "Add text shadow" }));
    const [first] = node("p")?.typography?.textShadow ?? [];
    expect(first).toMatchObject({
      enabled: true,
      offsetX: { value: 1, unit: "px" },
      offsetY: { value: 1, unit: "px" },
    });
    expect(screen.queryByRole("textbox", { name: /spread/i })).toBeNull();
    expect(screen.queryByRole("switch", { name: /inset/i })).toBeNull();
    fireEvent.click(
      screen.getByRole("switch", { name: "Text shadow 1 enabled" }),
    );
    expect(node("p")?.typography?.textShadow?.[0].enabled).toBe(false);
    fireEvent.click(
      screen.getByRole("button", { name: "Delete Text shadow 1" }),
    );
    expect(node("p")?.typography).toBeUndefined();
  });

  it("QA-05: OpenType features and variable-font axes are separate lists; an invalid custom axis is refused with a message", () => {
    show([{ id: "p", tag: "p", text: "x" }], ["p"]);
    open("Font features");
    fireEvent.change(select("Add OpenType feature"), {
      target: { value: "smcp" },
    });
    fireEvent.change(select("Add variable font axis"), {
      target: { value: "wght" },
    });
    expect(node("p")?.typography).toEqual({
      fontFeatureSettings: [{ tag: "smcp", value: 1 }],
      fontVariationSettings: [{ axis: "wght", value: 0 }],
    });
    const custom = screen.getByRole("textbox", { name: "Custom axis tag" });
    fireEvent.change(custom, { target: { value: "gr;d" } });
    fireEvent.keyDown(custom, { key: "Enter" });
    expect(screen.getByText(/An axis is wght/)).toBeInTheDocument();
    fireEvent.change(custom, { target: { value: "GRAD" } });
    fireEvent.keyDown(custom, { key: "Enter" });
    expect(
      node("p")?.typography?.fontVariationSettings?.map((entry) => entry.axis),
    ).toEqual(["wght", "GRAD"]);
    fireEvent.click(
      screen.getByRole("button", { name: "Remove feature smcp" }),
    );
    expect(node("p")?.typography?.fontFeatureSettings).toBeUndefined();
    expect(node("p")?.typography?.fontVariationSettings).toHaveLength(2);
  });
});

describe("OD-3 inheritance explanations", () => {
  const tree: EditorElementNode[] = [
    {
      id: "card",
      tag: "div",
      displayName: "Card",
      typography: { color: "#ffffff", fontFamily: "Georgia, serif" },
      children: [
        { id: "p", tag: "p", text: "x", typography: { fontFamily: "Arial" } },
      ],
    },
  ];
  it("a container explains what its typography passes on (and that size and weight don't)", () => {
    show(tree, ["card"]);
    expect(
      screen.getByText(/reach the text inside this container/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Font size and weight don.t/)).toBeInTheDocument();
  });
  it("a child lists inherited values with their source, never its own authored ones", () => {
    show(tree, ["p"]);
    const list = screen.getByRole("list", { name: "Inherited typography" });
    expect(within(list).getByText("Colour").parentElement).toHaveTextContent(
      "Colour: inherited from Card",
    );
    expect(within(list).queryByText("Font")).toBeNull();
  });
});
