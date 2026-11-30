import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { ShadowLayer } from "@/features/editor/types/boxShadow";
import { InspectorShadowLayerList } from "@/features/inspector/components/InspectorShadowLayerList";
import { InspectorSliderField } from "@/features/inspector/components/InspectorSliderField";

/*
 * BC-17.4 — lazy category mounting means a control can unmount mid-gesture
 * (its category collapses, the selection changes). Each control ends its
 * gesture by its established contract, so no transaction stays open: a
 * slider drag commits (as its native change would), a shadow-layer drag
 * ends like a pointer release. (Text/numeric sessions commit and a
 * gradient-stop drag cancels: covered by their own tests.)
 */

const initialState = useEditorStore.getState();
afterEach(() => useEditorStore.setState(initialState, true));

describe("unmount mid-gesture", () => {
  it("a slider drag commits its transaction when the slider unmounts", () => {
    const { unmount } = render(
      <InspectorSliderField
        label="Opacity"
        value={100}
        min={0}
        max={100}
        onLiveChange={() => {}}
        onCommit={() => {}}
      />,
    );
    const slider = screen.getByRole("slider", { name: "Opacity" });
    fireEvent.input(slider, { target: { value: "40" } });
    expect(useEditorStore.getState().transactionSnapshot).not.toBeNull();
    unmount();
    expect(useEditorStore.getState().transactionSnapshot).toBeNull();
  });

  it("a shadow-layer drag ends (onDragEnd) when the list unmounts", () => {
    const layers: ShadowLayer[] = [
      { id: "s1", enabled: true, inset: false },
      { id: "s2", enabled: true, inset: false },
    ];
    const onDragEnd = vi.fn();
    const noop = () => {};
    const { unmount } = render(
      <InspectorShadowLayerList
        layers={layers}
        selectedLayerId="s1"
        onSelect={noop}
        onToggleEnabled={noop}
        onDuplicate={noop}
        onDelete={noop}
        onMove={noop}
        onDragStart={noop}
        onDragMove={noop}
        onDragEnd={onDragEnd}
      />,
    );
    fireEvent.pointerDown(
      screen.getByRole("button", { name: "Drag to reorder Shadow 1" }),
      { pointerId: 1 },
    );
    unmount();
    expect(onDragEnd).toHaveBeenCalledWith(false);
  });

  it("no drag in progress: unmounting does nothing", () => {
    const onDragEnd = vi.fn();
    const noop = () => {};
    const { unmount } = render(
      <InspectorShadowLayerList
        layers={[]}
        selectedLayerId={null}
        onSelect={noop}
        onToggleEnabled={noop}
        onDuplicate={noop}
        onDelete={noop}
        onMove={noop}
        onDragStart={noop}
        onDragMove={noop}
        onDragEnd={onDragEnd}
      />,
    );
    unmount();
    expect(onDragEnd).not.toHaveBeenCalled();
  });
});
