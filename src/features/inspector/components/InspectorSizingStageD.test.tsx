import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import { InspectorMultiNodeSummary } from "@/features/inspector/components/InspectorMultiNodeSummary";
import { InspectorLogicalInsetFields, InspectorLogicalSizeFields } from "@/features/inspector/components/InspectorLogicalFields";
import { useInspectorPreferencesStore } from "@/features/inspector/stores/useInspectorPreferencesStore";

/*
 * BC-17.7.D — the Inspector side of advanced sizing: bulk Width/Height per
 * axis (BC-10/O11 — BC-17.7.D.1: EFFECTIVE Shared/Mixed read off a
 * stand-in Canvas, superseding D3's declared values; one write per axis on every
 * element, other axis kept, one Undo step), the Free-child refusal, typed
 * logical sizes and the logical insets.
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();

beforeEach(() => {
  window.localStorage.clear();
  useInspectorPreferencesStore.setState({ expanded: {}, logical: { spacing: true, size: true, borders: true, insets: true }, hydrated: false });
});
afterEach(() => useEditorStore.setState(initialState, true));

function load(children: EditorElementNode[]) {
  store().replaceDocument({ id: "page-root", tag: "page", children });
}
const node = (id: string) => findNodeById(store().document, id);

function Live({ ids }: { ids: string[] }) {
  const documentModel = useEditorStore((state) => state.document);
  const nodes = ids.map((id) => findNodeById(documentModel, id)).filter((entry): entry is EditorElementNode => entry !== undefined);
  return nodes.length > 1 ? <InspectorMultiNodeSummary nodes={nodes} /> : null;
}
/** A stand-in Canvas: each element's "rendered" computed styles (jsdom reports inline styles as computed values). */
function Canvas({ styles }: { styles: Record<string, Record<string, string>> }) {
  return (
    <div data-document-surface="">
      {Object.entries(styles).map(([id, style]) => (
        <div key={id} data-node-id={id} style={style} />
      ))}
    </div>
  );
}
function show(ids: string[], styles: Record<string, Record<string, string>> = {}) {
  useEditorStore.setState({ selection: { ids, primaryId: ids[ids.length - 1] } });
  return render(
    <>
      <Canvas styles={styles} />
      <Live ids={ids} />
    </>,
  );
}
function commit(label: string, value: string) {
  const field = screen.getByLabelText(label);
  fireEvent.change(field, { target: { value } });
  fireEvent.keyDown(field, { key: "Enter" });
}
function openSize() {
  const toggle = screen.getAllByRole("button", { name: /^Size/ })[0];
  if (toggle.getAttribute("aria-expanded") === "false") fireEvent.click(toggle);
}

describe("bulk Width and Height (BC-17.7.D)", () => {
  it("different rendered widths read Mixed; one write sets Width on every element, keeps each Height, one Undo step", () => {
    load([
      { id: "a", tag: "div", size: { width: { value: 50, unit: "%" }, height: { value: 40, unit: "px" } } },
      { id: "b", tag: "div", size: { width: { keyword: "fit-content" } } },
    ]);
    show(["a", "b"], { a: { width: "200px", height: "40px" }, b: { width: "96px", height: "20px" } });
    openSize();
    expect(screen.getByLabelText("Width")).toHaveAttribute("placeholder", "Mixed");
    const before = store().past.length;
    fireEvent.change(screen.getByLabelText("Width unit"), { target: { value: "rem" } });
    // Mixed has no number to keep: the unit starts from a readable default (no conversion).
    expect(node("a")?.size).toEqual({ width: { value: 10, unit: "rem" }, height: { value: 40, unit: "px" } });
    expect(node("b")?.size).toEqual({ width: { value: 10, unit: "rem" } });
    expect(store().past.length).toBe(before + 1);
    store().undo();
    expect(node("a")?.size?.width).toEqual({ value: 50, unit: "%" });
    expect(node("b")?.size?.width).toEqual({ keyword: "fit-content" });
  });

  it("the same authored value rendering the same reads Shared (author's unit), and typing writes it to both", () => {
    load([
      { id: "a", tag: "div", size: { height: { value: 3, unit: "rem" } } },
      { id: "b", tag: "div", size: { height: { value: 3, unit: "rem" } } },
    ]);
    show(["a", "b"], { a: { width: "300px", height: "48px" }, b: { width: "300px", height: "48px" } });
    openSize();
    expect(screen.getByLabelText("Height")).toHaveValue(3);
    expect(screen.getByLabelText("Height unit")).toHaveValue("rem");
    commit("Height", "5");
    expect(node("a")?.size?.height).toEqual({ value: 5, unit: "rem" });
    expect(node("b")?.size?.height).toEqual({ value: 5, unit: "rem" });
  });

  it("a selection with a Free-layout child doesn't offer Width/Height and keeps its limits px", () => {
    load([
      { id: "flow", tag: "div" },
      { id: "free", tag: "div", layoutMode: "free", children: [{ id: "f", tag: "div", freeLayout: { x: 0, y: 0, width: 40, height: 40 } }] },
    ]);
    show(["flow", "f"]);
    openSize();
    expect(screen.getByText(/Width and height aren.t offered: a selected element is placed in a Free layout/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Width")).toBeNull();
    const options = [...screen.getByLabelText("Max width unit").querySelectorAll("option")].map((option) => option.textContent);
    expect(options).toEqual(expect.arrayContaining(["px"]));
    expect(options).not.toContain("%");
  });
});

describe("typed logical sizes and logical insets (BC-17.7.D)", () => {
  it("a logical size takes units and its own keywords", () => {
    load([{ id: "a", tag: "div", logicalSize: { inlineSize: { value: 2, unit: "em" } } }]);
    function One() {
      const live = useEditorStore((state) => findNodeById(state.document, "a"));
      return live ? <InspectorLogicalSizeFields node={live} /> : null;
    }
    render(<One />);
    expect(screen.getByLabelText("Inline size")).toHaveValue(2);
    expect(screen.getByLabelText("Inline size unit")).toHaveValue("em");
    fireEvent.change(screen.getByLabelText("Max block size unit"), { target: { value: "kw:max-content" } });
    expect(node("a")?.logicalSize?.maxBlockSize).toEqual({ keyword: "max-content" });
    const minOptions = [...screen.getByLabelText("Min inline size unit").querySelectorAll("option")].map((option) => option.textContent);
    expect(minOptions).not.toContain("None");
  });

  it("writes one logical inset at a time and hints the physical side it overrides", () => {
    load([{ id: "a", tag: "div", dir: "rtl", position: { position: "relative", right: { value: 1, unit: "px" } } }]);
    function One() {
      const live = useEditorStore((state) => findNodeById(state.document, "a"));
      return live ? <InspectorLogicalInsetFields node={live} /> : null;
    }
    render(<One />);
    commit("Inset inline start", "12");
    expect(node("a")?.position?.insetLogical).toEqual({ inlineStart: { value: 12, unit: "px" } });
    // RTL: inline start is the right side, which the logical inset now overrides.
    expect(screen.getByText(/Right is overridden by inset inline start/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reset inset inline start" }));
    expect(node("a")?.position?.insetLogical).toBeUndefined();
  });
});
