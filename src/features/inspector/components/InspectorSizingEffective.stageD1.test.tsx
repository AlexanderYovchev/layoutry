import { fireEvent, render, screen } from "@testing-library/react";
import { Fragment, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import { DEFAULT_FLEX_CHILD_SETTINGS, DEFAULT_FLEX_SETTINGS } from "@/features/editor/types/flowLayout";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import { InspectorMultiNodeSummary } from "@/features/inspector/components/InspectorMultiNodeSummary";
import { useInspectorPreferencesStore } from "@/features/inspector/stores/useInspectorPreferencesStore";

/*
 * BC-17.7.D.1 — the Inspector side of the corrections:
 * - D-QA-01 (supersedes D3): bulk Size compares EFFECTIVE values read off a
 *   stand-in Canvas (jsdom reports inline styles as computed values):
 *   identical authored records in different contexts, equivalent units,
 *   physical/logical precedence, Unknown; authored values stay what is
 *   written and undone.
 * - D-QA-02 (supersedes D10): identical authored records with an
 *   unreadable element don't get the shared (fanned-out) editor in Layout
 *   and Flex item; the field-level section says Unknown, not Mixed.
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
type Styles = Record<string, Record<string, string>>;
/**
 * BC-17.7.D.1.1: the stand-in Canvas nests elements as the document does (the DOM parent is part of the
 * sizing context: a percentage resolves against the rendered containing block), under a block page root.
 * An element without a style entry renders as a plain wrapper-less pass-through of its children.
 */
function Canvas({ styles }: { styles: Styles }) {
  const documentModel = useEditorStore((state) => state.document);
  const renderNode = (entry: EditorElementNode): ReactNode => {
    const children = entry.children?.map(renderNode);
    const style = styles[entry.id];
    return style ? (
      <div key={entry.id} data-node-id={entry.id} style={style}>
        {children}
      </div>
    ) : (
      <Fragment key={entry.id}>{children}</Fragment>
    );
  };
  return (
    <div data-document-surface="">
      <div data-node-id="page-root" style={{ display: "block", writingMode: "horizontal-tb", position: "static", float: "none", width: "1000px" }}>
        {documentModel.children?.map(renderNode)}
      </div>
    </div>
  );
}
function show(ids: string[], styles: Styles) {
  useEditorStore.setState({ selection: { ids, primaryId: ids[ids.length - 1] } });
  return render(
    <>
      <Canvas styles={styles} />
      <Live ids={ids} />
    </>,
  );
}
function openSize() {
  const toggle = screen.getAllByRole("button", { name: /^Size/ })[0];
  if (toggle.getAttribute("aria-expanded") === "false") fireEvent.click(toggle);
}
function commit(label: string, value: string) {
  const field = screen.getByLabelText(label);
  fireEvent.change(field, { target: { value } });
  fireEvent.keyDown(field, { key: "Enter" });
}
const block = { display: "block", writingMode: "horizontal-tb", position: "static", boxSizing: "content-box", float: "none" };

describe("effective bulk Size (D-QA-01)", () => {
  it("identical authored 50% widths in parents of different widths read Mixed; a write replaces both, one Undo restores both", () => {
    load([
      { id: "p1", tag: "div", children: [{ id: "a", tag: "div", size: { width: { value: 50, unit: "%" } } }] },
      { id: "p2", tag: "div", children: [{ id: "b", tag: "div", size: { width: { value: 50, unit: "%" } } }] },
    ]);
    show(["a", "b"], { p1: { ...block, width: "400px" }, p2: { ...block, width: "600px" }, a: { ...block, width: "200px" }, b: { ...block, width: "300px" } });
    openSize();
    expect(screen.getByLabelText("Width")).toHaveAttribute("placeholder", "Mixed");
    const before = store().past.length;
    commit("Width", "120");
    expect(node("a")?.size?.width).toEqual({ value: 120, unit: "px" });
    expect(node("b")?.size?.width).toEqual({ value: 120, unit: "px" });
    expect(store().past.length).toBe(before + 1);
    store().undo();
    expect(node("a")?.size?.width).toEqual({ value: 50, unit: "%" });
    expect(node("b")?.size?.width).toEqual({ value: 50, unit: "%" });
  });

  it("the same authored 50% in parents of equal width reads Shared with the author's own value", () => {
    load([{ id: "a", tag: "div", size: { width: { value: 50, unit: "%" } } }, { id: "b", tag: "div", size: { width: { value: 50, unit: "%" } } }]);
    show(["a", "b"], { a: { ...block, width: "200px" }, b: { ...block, width: "200px" } });
    openSize();
    expect(screen.getByLabelText("Width")).toHaveValue(50);
    expect(screen.getByLabelText("Width unit")).toHaveValue("%");
  });

  it("10rem beside 160px renders the same: Shared, shown as the rendered value without converting either unit", () => {
    load([{ id: "a", tag: "div", size: { width: { value: 10, unit: "rem" } } }, { id: "b", tag: "div", size: { width: { value: 160, unit: "px" } } }]);
    show(["a", "b"], { a: { ...block, width: "160px" }, b: { ...block, width: "160px" } });
    openSize();
    const field = screen.getByLabelText("Width");
    expect(field).toHaveAttribute("placeholder", "160px rendered");
    expect(field).not.toHaveAttribute("placeholder", "Mixed");
    expect(node("a")?.size?.width).toEqual({ value: 10, unit: "rem" });
    expect(node("b")?.size?.width).toEqual({ value: 160, unit: "px" });
  });

  it("a physical width overridden by a logical inline size isn't shown as the value: the rendered width is", () => {
    load([
      { id: "a", tag: "div", size: { width: { value: 100, unit: "px" } }, logicalSize: { inlineSize: { value: 200, unit: "px" } } },
      { id: "b", tag: "div", size: { width: { value: 100, unit: "px" } } },
    ]);
    // a renders its winning inline size (200px), b its width (100px): identical authored widths, different effective — Mixed.
    show(["a", "b"], { a: { ...block, width: "200px" }, b: { ...block, width: "100px" } });
    openSize();
    expect(screen.getByLabelText("Width")).toHaveAttribute("placeholder", "Mixed");
  });

  it("identical authored widths both overridden to the same rendered size read as the rendered value, not the overridden authored one", () => {
    const sized = (id: string): EditorElementNode => ({ id, tag: "div", size: { width: { value: 100, unit: "px" } }, logicalSize: { inlineSize: { value: 200, unit: "px" } } });
    load([sized("a"), sized("b")]);
    show(["a", "b"], { a: { ...block, width: "200px" }, b: { ...block, width: "200px" } });
    openSize();
    const field = screen.getByLabelText("Width");
    expect(field).toHaveValue(null);
    expect(field).toHaveAttribute("placeholder", "200px rendered");
  });

  it("an element that isn't rendered makes identical authored widths Unknown, with the 'couldn't be read' reason", () => {
    load([{ id: "a", tag: "div", size: { width: { value: 10, unit: "rem" } } }, { id: "b", tag: "div", size: { width: { value: 10, unit: "rem" } } }]);
    show(["a", "b"], { a: { ...block, width: "160px" } });
    openSize();
    const field = screen.getByLabelText("Width");
    expect(field).toHaveAttribute("placeholder", "Unknown");
    expect(screen.getByText(/Unknown: Some selected elements couldn't be read/)).toBeInTheDocument();
  });

  it("identical max-width percentages in parents of different widths: Mixed; editing a limit keeps every other field", () => {
    load([
      { id: "p1", tag: "div", children: [{ id: "a", tag: "div", size: { height: { value: 3, unit: "rem" } }, sizeConstraints: { maxWidth: { value: 50, unit: "%" } } }] },
      { id: "p2", tag: "div", children: [{ id: "b", tag: "div", sizeConstraints: { maxWidth: { value: 50, unit: "%" } } }] },
    ]);
    show(["a", "b"], {
      p1: { ...block, width: "400px" },
      p2: { ...block, width: "600px" },
      a: { ...block, width: "200px", maxWidth: "50%" },
      b: { ...block, width: "300px", maxWidth: "50%" },
    });
    openSize();
    expect(screen.getByLabelText("Max width")).toHaveAttribute("placeholder", "Mixed");
    commit("Max width", "250");
    expect(node("a")?.sizeConstraints?.maxWidth).toBe(250);
    expect(node("b")?.sizeConstraints?.maxWidth).toBe(250);
    expect(node("a")?.size?.height).toEqual({ value: 3, unit: "rem" });
  });

  it("a logical min inline size and a physical min width rendering the same px are one value", () => {
    load([
      { id: "a", tag: "div", logicalSize: { minInlineSize: { value: 1, unit: "rem" } } },
      { id: "b", tag: "div", sizeConstraints: { minWidth: 16 } },
    ]);
    show(["a", "b"], { a: { ...block, width: "100px", minWidth: "16px" }, b: { ...block, width: "100px", minWidth: "16px" } });
    openSize();
    expect(screen.getByLabelText("Min inline size")).toHaveValue(16);
  });
});

describe("identical records with an unreadable element get no shared editor (D-QA-02)", () => {
  const flexContainer = { ...block, display: "flex", flexDirection: "row", flexWrap: "nowrap", justifyContent: "normal", alignItems: "normal", alignContent: "normal", rowGap: "10px", columnGap: "10px", width: "300px", height: "100px" };
  const container = (id: string): EditorElementNode => ({ id, tag: "div", flowLayout: { display: "flex", flex: { ...DEFAULT_FLEX_SETTINGS, rowGap: { value: 10, unit: "px" }, columnGap: { value: 10, unit: "px" } } }, children: [] });

  it("Layout: both read and equal → the shared editor; one unreadable → the field-level section headed Unknown (not Mixed)", () => {
    load([container("a"), container("b")]);
    const first = show(["a", "b"], { a: flexContainer, b: flexContainer });
    expect(screen.queryByText(/^Unknown\.$/)).toBeNull();
    expect(screen.queryByText(/lay out their content differently/)).toBeNull();
    first.unmount();
    show(["a", "b"], { a: flexContainer });
    expect(screen.getByText(/can.t be established that the selected containers lay out their content the/)).toBeInTheDocument();
    expect(screen.queryByText(/lay out their content differently/)).toBeNull();
  });

  it("Flex item: identical item records under flex parents, one unreadable → Unknown headline, not the shared editor", () => {
    const item = (id: string): EditorElementNode => ({ id, tag: "div", flexChild: { ...DEFAULT_FLEX_CHILD_SETTINGS, grow: 1 } });
    load([
      { ...container("p1"), children: [item("a")] },
      { ...container("p2"), children: [item("b")] },
    ]);
    const itemRow = { ...block, flexGrow: "1", flexShrink: "1", flexBasis: "auto", alignSelf: "auto", order: "0", width: "100px", height: "20px" };
    show(["a", "b"], { p1: flexContainer, p2: flexContainer, a: itemRow });
    expect(screen.getByText(/can.t be established that the selected elements. Flex item settings render/)).toBeInTheDocument();
    expect(screen.queryByText(/have different Flex item settings/)).toBeNull();
  });
});
