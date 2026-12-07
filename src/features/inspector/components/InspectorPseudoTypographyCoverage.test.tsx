import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import { createSelection } from "@/features/editor/types/selection";
import type { StyleTargetId } from "@/features/editor/types/styleRules";
import { InspectorContent } from "@/features/inspector/components/InspectorContent";
import { useInspectorPreferencesStore } from "@/features/inspector/stores/useInspectorPreferencesStore";

/*
 * BC-17.7.B.2 (B2-OD-1) — the newly enabled pseudo-element typography in the
 * real Inspector: the existing shared rows appear on each target (no
 * pseudo-specific duplicates), carry their compatibility notes, are found by
 * property search, and excluded combinations stay absent.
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

function show(child: EditorElementNode, id: string, target: StyleTargetId) {
  store().replaceDocument({ id: "page-root", tag: "page", children: [child] });
  useEditorStore.setState({ selection: createSelection([id], id) });
  act(() => store().setStylingTarget(target));
  render(<InspectorContent />);
}
function open(name: string) {
  const header = screen
    .getAllByRole("button", { name })
    .find((button) => button.hasAttribute("aria-expanded"));
  if (!header) throw new Error(`no subsection "${name}"`);
  if (header.getAttribute("aria-expanded") !== "true") fireEvent.click(header);
}
const hasSubsection = (name: string) =>
  screen
    .queryAllByRole("button", { name })
    .some((button) => button.hasAttribute("aria-expanded"));
const LIST: EditorElementNode = {
  id: "ul",
  tag: "ul",
  children: [{ id: "li", tag: "li", text: "x" }],
};

describe("B2-OD-1 rows on each pseudo-element", () => {
  it("::first-line: decoration thickness / underline offset and font features appear; white space doesn't", () => {
    show({ id: "p", tag: "p", text: "x" }, "p", "first-line");
    open("Decoration");
    expect(
      screen.getByRole("combobox", { name: "Decoration thickness kind" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: "Underline offset kind" }),
    ).toBeInTheDocument();
    open("Font features");
    expect(
      screen.getByRole("combobox", { name: "Kerning" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: /Safari \(WebKit\) on Windows showed no kerning change/,
      }),
    ).toBeInTheDocument();
    open("Text");
    expect(screen.queryByRole("combobox", { name: "White space" })).toBeNull();
  });

  it("::marker: the Text shadow subsection now exists, with the marker-text note; Default-only direction is offered in Default", () => {
    show(LIST, "li", "marker");
    expect(hasSubsection("Text shadow")).toBe(true);
    open("Text shadow");
    expect(screen.getByText(/Shows on marker TEXT/)).toBeInTheDocument();
    expect(hasSubsection("Direction & writing mode")).toBe(true);
    act(() => store().setStylingCondition({ self: ["hover"] }));
    expect(hasSubsection("Direction & writing mode")).toBe(false);
  });

  it("::placeholder: Wrap, Emphasis (Firefox note) and the variable axes appear", () => {
    show({ id: "in", tag: "input" }, "in", "placeholder");
    open("Text");
    expect(screen.getByRole("combobox", { name: "Wrap" })).toBeInTheDocument();
    open("Decoration");
    expect(
      screen.getAllByRole("button", {
        name: /Firefox doesn't draw emphasis marks on placeholder text/,
      }).length,
    ).toBeGreaterThan(0);
    open("Font features");
    expect(
      screen.getByRole("list", { name: "Variable font axes" }),
    ).toBeInTheDocument();
  });

  it("::selection: thickness and underline offset appear, underline position doesn't", () => {
    show({ id: "p", tag: "p", text: "x" }, "p", "selection");
    open("Decoration");
    expect(
      screen.getByRole("combobox", { name: "Decoration thickness kind" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: "Underline offset kind" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("combobox", { name: "Underline position" }),
    ).toBeNull();
  });

  it("property search finds a newly enabled field on the target (::first-letter numbers)", () => {
    show({ id: "p", tag: "p", text: "x" }, "p", "first-letter");
    fireEvent.change(
      screen.getByRole("searchbox", { name: "Search properties" }),
      { target: { value: "number" } },
    );
    expect(
      screen.getByRole("combobox", { name: "Number figures" }),
    ).toBeInTheDocument();
  });
});

describe("B2-OD-1 effective values on a pseudo-element", () => {
  it("::first-line capitals in a multi-selection compare what each first line renders (read from the pseudo-element)", () => {
    const calls: (string | null | undefined)[] = [];
    const real = window.getComputedStyle.bind(window);
    const spy = vi
      .spyOn(window, "getComputedStyle")
      .mockImplementation((element, pseudoElement) => {
        const style = real(element);
        const id =
          element instanceof HTMLElement ? element.dataset.nodeId : undefined;
        if (id) {
          calls.push(pseudoElement);
          const original = style.getPropertyValue.bind(style);
          style.getPropertyValue = (property: string) =>
            property === "font-variant-caps" && pseudoElement === "::first-line"
              ? id === "a"
                ? "small-caps"
                : "normal"
              : original(property);
        }
        return style;
      });
    store().replaceDocument({
      id: "page-root",
      tag: "page",
      children: [
        { id: "a", tag: "p", text: "a" },
        { id: "b", tag: "p", text: "b" },
      ],
    });
    useEditorStore.setState({ selection: createSelection(["a", "b"], "b") });
    act(() => store().setStylingTarget("first-line"));
    render(
      <>
        <div data-document-surface="">
          <p data-node-id="a" />
          <p data-node-id="b" />
        </div>
        <InspectorContent />
      </>,
    );
    open("Font features");
    expect(
      screen.getByRole("combobox", { name: "Capitals" }),
    ).toHaveDisplayValue("Mixed");
    expect(calls).toContain("::first-line");
    spy.mockRestore();
  });
});

describe("B2-QA-03 text-area placeholder rows", () => {
  it("a text area's placeholder shows White space", () => {
    show({ id: "ta", tag: "textarea" }, "ta", "placeholder");
    open("Text");
    expect(
      screen.getByRole("combobox", { name: "White space" }),
    ).toBeInTheDocument();
  });
  it("an input's placeholder has no White space row", () => {
    show({ id: "in", tag: "input" }, "in", "placeholder");
    open("Text");
    expect(screen.queryByRole("combobox", { name: "White space" })).toBeNull();
  });
});
