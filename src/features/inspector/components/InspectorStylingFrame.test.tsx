import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import { InspectorSection } from "@/features/inspector/components/InspectorSection";
import {
  InspectorStylingFrame,
  type StylingSubsection,
} from "@/features/inspector/components/InspectorStylingFrame";
import {
  INSPECTOR_PREFERENCES_KEY,
  useInspectorPreferencesStore,
} from "@/features/inspector/stores/useInspectorPreferencesStore";
import {
  SUBSECTION_LABELS,
  type InspectorSubsectionId,
} from "@/features/inspector/types/inspectorCategories";
import type { InspectorFieldDescriptor } from "@/features/inspector/utils/inspectorFieldIndex";
import { fieldAvailability } from "@/features/inspector/utils/stylingAvailability";

/*
 * BC-17.4 — the styling frame's mechanics with lightweight probe
 * subsections (the real sections are covered by InspectorUnifiedFrame and
 * their own tests): remembered expansion, lazy mounting, keyboard
 * toggling, temporary search reveal and its explanations.
 */

const initialState = useEditorStore.getState();
const paragraph: EditorElementNode = { id: "p", tag: "p", text: "x" };

beforeEach(() => {
  window.localStorage.clear();
  useInspectorPreferencesStore.setState({
    expanded: {},
    logical: {},
    hydrated: false,
  });
  useEditorStore
    .getState()
    .replaceDocument({ id: "page-root", tag: "page", children: [paragraph] });
});
afterEach(() => useEditorStore.setState(initialState, true));

/** A probe subsection: its own (real) InspectorSection with one field, so mounting is observable. */
function probe(id: InspectorSubsectionId): StylingSubsection {
  return {
    id,
    groups: [],
    render: () => (
      <InspectorSection label={SUBSECTION_LABELS[id]}>
        <input aria-label={`${SUBSECTION_LABELS[id]} probe`} />
      </InspectorSection>
    ),
  };
}

const IDS: InspectorSubsectionId[] = [
  "display",
  "spacing",
  "typography",
  "background",
  "border",
  "borderRadius",
  "boxShadow",
];

function renderFrame() {
  const subsections = IDS.map(probe);
  const shown = new Set(subsections.map((subsection) => subsection.id));
  const entries = [
    { node: paragraph, parent: { id: "page-root", tag: "page" } },
  ];
  return render(
    <InspectorStylingFrame
      nodes={[paragraph]}
      subsections={subsections}
      availabilityOf={(field: InspectorFieldDescriptor) =>
        fieldAvailability(field, entries, shown)
      }
      modifiedOf={() => "none"}
      locked={false}
      wrapBody={(content) => content}
    />,
  );
}

const header = (name: string) => screen.getByRole("button", { name });
const categories = () =>
  Array.from(document.querySelectorAll("[data-inspector-category]")).map(
    (section) => section.getAttribute("data-inspector-category"),
  );

describe("InspectorStylingFrame", () => {
  it("collapsing unmounts the category's controls, is remembered per viewer (survives a remount), and writes nothing to the document", () => {
    const before = useEditorStore.getState().document;
    const { unmount } = renderFrame();
    expect(screen.getByLabelText("Typography probe")).toBeInTheDocument();
    fireEvent.click(header("Typography"));
    expect(header("Typography")).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByLabelText("Typography probe")).toBeNull();
    expect(
      document.getElementById(
        header("Typography").getAttribute("aria-controls") ?? "",
      ),
    ).toHaveAttribute("hidden");
    expect(useEditorStore.getState().document).toBe(before);
    expect(useEditorStore.getState().past).toHaveLength(0);
    expect(
      JSON.parse(
        window.localStorage.getItem(INSPECTOR_PREFERENCES_KEY) ?? "{}",
      ),
    ).toMatchObject({ version: 1, expanded: { typography: false } });
    unmount();
    useInspectorPreferencesStore.setState({
      expanded: {},
      logical: {},
      hydrated: false,
    });
    renderFrame();
    expect(header("Typography")).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByLabelText("Typography probe")).toBeNull();
  });

  it("ignores a stored preference that doesn't parse", () => {
    window.localStorage.setItem(
      INSPECTOR_PREFERENCES_KEY,
      JSON.stringify({ version: 1, expanded: { typography: "no" } }),
    );
    renderFrame();
    expect(header("Typography")).toHaveAttribute("aria-expanded", "true");
  });

  it("is keyboard operable: Enter and Space toggle the header, focus stays on it", async () => {
    renderFrame();
    const effects = header("Effects");
    effects.focus();
    await userEvent.keyboard("{Enter}");
    expect(effects).toHaveAttribute("aria-expanded", "false");
    await userEvent.keyboard(" ");
    expect(effects).toHaveAttribute("aria-expanded", "true");
    expect(effects).toHaveFocus();
  });

  it("search reveals only matching categories, temporarily expanded with only their matching subsections; clearing restores the remembered view", () => {
    renderFrame();
    fireEvent.click(header("Border & Corners"));
    const search = screen.getByRole("searchbox", { name: "Search properties" });
    fireEvent.change(search, { target: { value: "radius" } });
    expect(categories()).toEqual(["borders"]);
    expect(header("Border & Corners")).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByLabelText("Border Radius probe")).toBeInTheDocument();
    expect(screen.queryByLabelText("Border probe")).toBeNull();
    // Collapsing during a search is temporary too.
    fireEvent.click(header("Border & Corners"));
    expect(useInspectorPreferencesStore.getState().expanded.borders).toBe(
      false,
    );
    fireEvent.keyDown(search, { key: "Escape" });
    expect(search).toHaveValue("");
    expect(categories()).toContain("typography");
    expect(header("Border & Corners")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("explains inapplicable and scheduled matches differently from unknown terms, and never mutates the document", () => {
    const before = useEditorStore.getState().document;
    renderFrame();
    const search = screen.getByRole("searchbox", { name: "Search properties" });
    fireEvent.change(search, { target: { value: "flex grow" } });
    expect(screen.getByRole("status")).toHaveTextContent(
      /Doesn't apply: Flex item settings apply only to children of a Flexbox container/,
    );
    fireEvent.change(search, { target: { value: "outline" } });
    expect(
      screen.getByRole("list", { name: "Matching properties coming later" }),
    ).toHaveTextContent(/BC-17.5/);
    fireEvent.change(search, { target: { value: "zzqq" } });
    expect(screen.getByRole("status")).toHaveTextContent(
      'No property matches "zzqq"',
    );
    expect(useEditorStore.getState().document).toBe(before);
  });
});
