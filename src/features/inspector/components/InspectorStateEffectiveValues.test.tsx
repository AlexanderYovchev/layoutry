import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import { InspectorBulkBackgroundSection } from "@/features/inspector/components/InspectorBulkBackgroundSection";
import { InspectorNodeSummary } from "@/features/inspector/components/InspectorNodeSummary";
import { useInspectorPreferencesStore } from "@/features/inspector/stores/useInspectorPreferencesStore";
import { FORCED_STATE_CHANGE_EVENT } from "@/lib/forcedStateEvent";

/*
 * BC-17.5.1 — QA-03 measured effective values in a state (re-read after
 * the simulation changes; no authored fallback for an unreadable element)
 * and QA-02 agreement between the sections, search and the store for the
 * geometry a state can't hold.
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
const HOVER = { self: ["hover" as const] };

beforeEach(() => {
  window.localStorage.clear();
  useInspectorPreferencesStore.setState({ expanded: {}, logical: {}, hydrated: false });
});
afterEach(() => useEditorStore.setState(initialState, true));

const hoverRule = (color: string) => ({ id: `r${color}`, target: "element" as const, condition: HOVER, groups: { background: { color } } });

function load(children: EditorElementNode[], select: string[], container: Partial<EditorElementNode> = {}) {
  store().replaceDocument({ id: "page-root", tag: "page", children: [{ id: "wrap", tag: "section", ...container, children }] });
  useEditorStore.setState({ selection: { ids: select, primaryId: select[select.length - 1] } });
  store().setStylingCondition(HOVER);
}

/** A stand-in Design surface whose computed background colours the test controls. */
function Surface({ colors }: { colors: Record<string, string> }) {
  return (
    <div data-document-surface="">
      {Object.entries(colors).map(([id, color]) => (
        <div key={id} data-node-id={id} style={{ backgroundColor: color }} />
      ))}
    </div>
  );
}

describe("measured effective values in a state (QA-03)", () => {
  const nodes: EditorElementNode[] = [
    { id: "a", tag: "button", text: "A", styleRules: [hoverRule("#ff0000")] },
    { id: "b", tag: "button", text: "B", styleRules: [hoverRule("rgb(255, 0, 0)")] },
  ];

  it("B: different authored text, identical effective colour → shared; re-read when the simulation changes → Mixed", () => {
    load(nodes, ["a", "b"]);
    const { rerender } = render(
      <>
        <Surface colors={{ a: "rgb(255, 0, 0)", b: "rgb(255, 0, 0)" }} />
        <InspectorBulkBackgroundSection nodes={nodes} />
      </>,
    );
    expect(screen.getByLabelText("Background color")).toHaveValue("#ff0000");
    // The simulation changes computed values without a document change: the event triggers the re-read.
    rerender(
      <>
        <Surface colors={{ a: "rgb(255, 0, 0)", b: "rgb(0, 0, 255)" }} />
        <InspectorBulkBackgroundSection nodes={nodes} />
      </>,
    );
    act(() => {
      window.dispatchEvent(new Event(FORCED_STATE_CHANGE_EVENT));
    });
    expect(screen.getByLabelText("Background color")).toHaveAttribute("placeholder", "Mixed");
  });

  it("I: an element that can't be read in a state is Unknown — the authored Hover value is not used as a fallback", () => {
    load(nodes, ["a", "b"]);
    render(
      <>
        <Surface colors={{ a: "rgb(255, 0, 0)" }} />
        <InspectorBulkBackgroundSection nodes={nodes} />
      </>,
    );
    expect(screen.getByLabelText("Background color")).toHaveAttribute("placeholder", "Unknown");
  });
});

describe("state geometry limits in the Inspector (QA-02)", () => {
  function Single({ id, parentLayoutMode }: { id: string; parentLayoutMode: "free" | "flow" }) {
    const current = useEditorStore((state) => findNodeById(state.document, id));
    return current ? <InspectorNodeSummary node={current} parentId="wrap" parentLayoutMode={parentLayoutMode} parentFlowDisplay="block" /> : null;
  }
  const search = (query: string) => fireEvent.change(screen.getByRole("searchbox", { name: "Search properties" }), { target: { value: query } });

  it("a Free child in Hover: margin and size limits are replaced by the store's reason, and search says the same", () => {
    load([{ id: "c", tag: "button", text: "C", freeLayout: { x: 0, y: 0, width: 80, height: 30 } }], ["c"], { layoutMode: "free" });
    render(<Single id="c" parentLayoutMode="free" />);
    search("margin");
    expect(screen.getByRole("list", { name: "Matching properties not available here" })).toHaveTextContent("A Free-layout child is placed by its own geometry");
    search("");
    const spacing = document.querySelector("[data-inspector-category=\"spacing\"] [aria-expanded]");
    if (!spacing) throw new Error("no Spacing category toggle");
    if (spacing.getAttribute("aria-expanded") !== "true") fireEvent.click(spacing);
    expect(screen.getByRole("note", { name: "Margin not available in this state" })).toHaveTextContent("A Free-layout child is placed by its own geometry");
    search("min width");
    const unavailable = screen.getByRole("list", { name: "Matching properties not available here" });
    expect(within(unavailable).getByText(/Min width/)).toBeInTheDocument();
    expect(unavailable).toHaveTextContent("position and size are owned by its geometry");
  });

  // BC-17.7.E: a Flow element's Width/Height are per-state (the format limitation is gone); only canvas resize stays Default-only.
  it("a Flow element in Hover: Width/Height and its size limits are editable; the resize lock reads the OD-1 hint", () => {
    load([{ id: "p", tag: "p", text: "Flow" }], ["p"]);
    render(<Single id="p" parentLayoutMode="flow" />);
    search("width");
    expect(screen.getByLabelText("Width")).toBeInTheDocument();
    expect(screen.getByLabelText("Min Width")).toBeInTheDocument();
    search("lock resize proportions");
    const unavailable = screen.getByRole("list", { name: "Matching properties not available here" });
    expect(unavailable).toHaveTextContent("Resize in Default, or set this state's size in the Inspector");
  });
});
