import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import { DEFAULT_GRID_SETTINGS } from "@/features/editor/types/flowLayout";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import { InspectorBulkLayoutSection } from "@/features/inspector/components/InspectorBulkLayoutSection";
import type { MeasuredStyles } from "@/features/inspector/utils/effectiveCss";

/*
 * BC-17.7.D (§6) — Unknown says WHY: "couldn't be read" only when an
 * element wasn't readable; when every element was read but the values
 * can't be compared (a percentage row gap: its block-size reference may be
 * indefinite, which computed styles can't tell), the note and the field's
 * explanation say so instead.
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
const measured = (rows: Record<string, Record<string, string>>): MeasuredStyles => new Map(Object.entries(rows));
const row = (extra: Record<string, string>) => ({
  display: "grid",
  "writing-mode": "horizontal-tb",
  "justify-items": "normal",
  "align-items": "normal",
  "column-gap": "16px",
  "grid-auto-flow": "row",
  "grid-template-columns": "none",
  "grid-template-rows": "none",
  "grid-template-areas": "none",
  "grid-auto-rows": "auto",
  "grid-auto-columns": "auto",
  "justify-content": "normal",
  "align-content": "normal",
  width: "400px",
  height: "200px",
  "box-sizing": "content-box",
  ...extra,
});

function renderPair(rows: MeasuredStyles | null) {
  const children: EditorElementNode[] = ["a", "b"].map((id) => ({
    id,
    tag: "div",
    flowLayout: { display: "grid", grid: { ...DEFAULT_GRID_SETTINGS, rowGap: { value: 10, unit: "%" } } },
    children: [],
  }));
  store().replaceDocument({ id: "page-root", tag: "page", children });
  const nodes = ["a", "b"].map((id) => findNodeById(store().document, id)).filter((entry): entry is EditorElementNode => entry !== undefined);
  render(<InspectorBulkLayoutSection nodes={nodes} parents={[undefined, undefined]} measured={rows} actions={[]} />);
}

describe("the Unknown reason (BC-17.7.D)", () => {
  afterEach(() => useEditorStore.setState(initialState, true));

  it("every container read, a percentage row gap in each: Unknown because the values can't be compared — not 'couldn't be read'", () => {
    renderPair(measured({ a: row({ "row-gap": "10%" }), b: row({ "row-gap": "10%" }) }));
    const field = screen.getByRole("spinbutton", { name: "Row gap (px)" });
    expect(field).toHaveAttribute("placeholder", "Unknown");
    expect(field.getAttribute("title")).toMatch(/depend on their containers/);
    expect(screen.getByText(/every container was read, but some values depend on each container/)).toBeInTheDocument();
    expect(screen.queryByText(/aren.t rendered/)).toBeNull();
    expect(screen.queryByText(/couldn't be read/)).toBeNull();
  });

  it("an unreadable container keeps the 'couldn't be read' wording", () => {
    renderPair(null);
    expect(screen.getByText(/aren.t rendered/)).toBeInTheDocument();
    expect(screen.queryByText(/every container was read/)).toBeNull();
  });
});
