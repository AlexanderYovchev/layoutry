import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import { DEFAULT_GRID_SETTINGS } from "@/features/editor/types/flowLayout";
import type { TrackList } from "@/features/editor/types/gridTracks";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import { InspectorLayoutSection } from "@/features/inspector/components/InspectorLayoutSection";

/*
 * BC-17.7.D (OD-C1-1 Option B, format 4.5) — the track editor's
 * "Smaller of (min)" breadth: an existing minmax(160px, 1fr) auto-fill track
 * is kept as authored and its guidance explains the overflow and the fix;
 * choosing Smaller of (min) writes min(160px, 100%) in one Undo step, the
 * guidance then says the track is capped at the container, and both
 * arguments are editable.
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
const columns = () => findNodeById(store().document, "grid")?.flowLayout?.grid?.template?.columns;
const LEGACY: TrackList = [
  {
    id: "r",
    kind: "repeat",
    count: "auto-fill",
    tracks: [{ kind: "minmax", min: { kind: "length", length: { value: 160, unit: "px" } }, max: { kind: "fr", fr: 1 } }],
  },
];

function Layout() {
  const current = useEditorStore((state) => findNodeById(state.document, "grid"));
  return current ? <InspectorLayoutSection node={current} /> : null;
}

describe("Smaller of (min) in the track editor (BC-17.7.D)", () => {
  afterEach(() => useEditorStore.setState(initialState, true));

  it("turns an overflowing auto-fill minimum into min(160px, 100%), one Undo step, and the guidance follows", () => {
    store().replaceDocument({
      id: "page-root",
      tag: "page",
      children: [{ id: "grid", tag: "div", flowLayout: { display: "grid", grid: { ...DEFAULT_GRID_SETTINGS, template: { columns: LEGACY } } }, children: [] }],
    });
    render(<Layout />);
    expect(screen.getByText(/the grid overflows the container.*Smaller of \(min\) with 100%/)).toBeInTheDocument();

    const past = store().past.length;
    fireEvent.change(screen.getByLabelText("Column repeat 1, track 1 minimum kind"), { target: { value: "min" } });
    expect(columns()).toEqual([
      { id: "r", kind: "repeat", count: "auto-fill", tracks: [{ kind: "minmax", min: { kind: "min", lengths: [{ value: 160, unit: "px" }, { value: 100, unit: "%" }] }, max: { kind: "fr", fr: 1 } }] },
    ]);
    expect(store().past.length).toBe(past + 1);
    expect(screen.getByText(/capped at the container.s width/)).toBeInTheDocument();
    expect(screen.getByText("repeat(auto-fill, minmax(min(160px, 100%), 1fr))")).toBeInTheDocument();

    const first = screen.getByLabelText("Column repeat 1, track 1 minimum min() first");
    fireEvent.change(first, { target: { value: "200" } });
    fireEvent.keyDown(first, { key: "Enter" });
    fireEvent.blur(first);
    expect(columns()?.[0]).toMatchObject({ tracks: [{ min: { kind: "min", lengths: [{ value: 200, unit: "px" }, { value: 100, unit: "%" }] } }] });

    store().undo();
    store().undo();
    expect(columns()).toEqual(LEGACY);
  });
});
