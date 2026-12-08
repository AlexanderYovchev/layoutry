import { flowGeometryOf } from "@/features/editor/utils/flowGeometry";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import { InspectorSizeSection } from "./InspectorSizeSection";
import type { EditorElementNode } from "@/features/editor/types/document";
import { DEFAULT_RESIZE_CONSTRAINTS } from "@/features/editor/types/resize";

const initialState = useEditorStore.getState();

function setupNode(node: EditorElementNode) {
  useEditorStore.setState((state) => ({
    document: { ...state.document, children: [node] },
  }));
}

function committedNode() {
  return useEditorStore.getState().document.children?.find((c) => c.id === "n1");
}

describe("InspectorSizeSection", () => {
  afterEach(() => {
    useEditorStore.setState(initialState, true);
  });

  describe("Flow Width/Height", () => {
    it("shows Auto for both fields when the node has never been resized", () => {
      render(<InspectorSizeSection node={{ id: "n1", tag: "div" }} isFreeChild={false} />);
      expect(screen.getByLabelText("Width")).toHaveValue(null);
      expect(screen.getByLabelText("Height")).toHaveValue(null);
    });

    it("shows the stored preferredWidth/preferredHeight when set", () => {
      render(
        <InspectorSizeSection
          node={{ id: "n1", tag: "div", size: { width: { value: 320, unit: "px" }, height: { value: 180, unit: "px" } } }}
          isFreeChild={false}
        />,
      );
      expect(screen.getByLabelText("Width")).toHaveValue(320);
      expect(screen.getByLabelText("Height")).toHaveValue(180);
    });

    it("BC-17.7.D: committing Width from Auto writes Width alone (Height stays unset — no seeded axis)", () => {
      setupNode({ id: "n1", tag: "div" });
      render(<InspectorSizeSection node={{ id: "n1", tag: "div" }} isFreeChild={false} />);

      const widthField = screen.getByLabelText("Width");
      fireEvent.change(widthField, { target: { value: "400" } });
      fireEvent.blur(widthField);

      expect(committedNode()?.size).toEqual({ width: { value: 400, unit: "px" } });
    });

    it("BC-17.7.D: the unit select changes the unit without converting the number, and offers the property's keywords", () => {
      setupNode({ id: "n1", tag: "div", size: { width: { value: 40, unit: "px" } } });
      render(<InspectorSizeSection node={{ id: "n1", tag: "div", size: { width: { value: 40, unit: "px" } } }} isFreeChild={false} />);
      fireEvent.change(screen.getByLabelText("Width unit"), { target: { value: "dvw" } });
      expect(committedNode()?.size).toEqual({ width: { value: 40, unit: "dvw" } });
      fireEvent.change(screen.getByLabelText("Width unit"), { target: { value: "kw:stretch" } });
      expect(committedNode()?.size).toEqual({ width: { keyword: "stretch" } });
    });

    it("BC-17.7.D: each axis has its own reset", () => {
      const node: EditorElementNode = { id: "n1", tag: "div", size: { width: { value: 50, unit: "%" }, height: { value: 3, unit: "rem" } } };
      setupNode(node);
      render(<InspectorSizeSection node={node} isFreeChild={false} />);
      fireEvent.click(screen.getByRole("button", { name: "Reset width" }));
      expect(committedNode()?.size).toEqual({ height: { value: 3, unit: "rem" } });
    });

    it("committing Width alone preserves an already-explicit Height", () => {
      setupNode({ id: "n1", tag: "div", size: { width: { value: 200, unit: "px" }, height: { value: 150, unit: "px" } } });
      render(
        <InspectorSizeSection
          node={{ id: "n1", tag: "div", size: { width: { value: 200, unit: "px" }, height: { value: 150, unit: "px" } } }}
          isFreeChild={false}
        />,
      );

      const widthField = screen.getByLabelText("Width");
      fireEvent.change(widthField, { target: { value: "500" } });
      fireEvent.blur(widthField);

      expect(flowGeometryOf(committedNode())).toEqual({ preferredWidth: 500, preferredHeight: 150, offsetX: 0, offsetY: 0 });
    });

    it("preserves offsetX/offsetY (a west/north anchor shift) when only Width changes", () => {
      setupNode({ id: "n1", tag: "div", size: { width: { value: 200, unit: "px" }, height: { value: 150, unit: "px" } }, flowOffset: { x: -40, y: -10 } });
      render(
        <InspectorSizeSection
          node={{ id: "n1", tag: "div", size: { width: { value: 200, unit: "px" }, height: { value: 150, unit: "px" } }, flowOffset: { x: -40, y: -10 } }}
          isFreeChild={false}
        />,
      );

      const widthField = screen.getByLabelText("Width");
      fireEvent.change(widthField, { target: { value: "500" } });
      fireEvent.blur(widthField);

      expect(flowGeometryOf(committedNode())).toEqual({ preferredWidth: 500, preferredHeight: 150, offsetX: -40, offsetY: -10 });
    });

    it("BC-17.7.D: clearing the Width field back to empty (Auto) clears Width only", () => {
      setupNode({ id: "n1", tag: "div", size: { width: { value: 200, unit: "px" }, height: { value: 150, unit: "px" } } });
      render(
        <InspectorSizeSection
          node={{ id: "n1", tag: "div", size: { width: { value: 200, unit: "px" }, height: { value: 150, unit: "px" } } }}
          isFreeChild={false}
        />,
      );

      const widthField = screen.getByLabelText("Width");
      fireEvent.change(widthField, { target: { value: "" } });
      fireEvent.blur(widthField);

      expect(committedNode()?.size).toEqual({ height: { value: 150, unit: "px" } });
    });

    it("the one 'Reset size' clears both axes (documented atomic-model behavior — the model has no way to represent Auto width with an explicit height)", () => {
      setupNode({ id: "n1", tag: "div", size: { width: { value: 200, unit: "px" }, height: { value: 150, unit: "px" } } });
      render(
        <InspectorSizeSection
          node={{ id: "n1", tag: "div", size: { width: { value: 200, unit: "px" }, height: { value: 150, unit: "px" } } }}
          isFreeChild={false}
        />,
      );

      fireEvent.click(screen.getByRole("button", { name: "Reset size" }));
      expect(flowGeometryOf(committedNode())).toBeUndefined();
    });

    it("there is exactly one size reset for the pair (BC-05.4), and its tooltip says it resets both", () => {
      setupNode({ id: "n1", tag: "div", size: { width: { value: 200, unit: "px" }, height: { value: 150, unit: "px" } } });
      render(
        <InspectorSizeSection
          node={{ id: "n1", tag: "div", size: { width: { value: 200, unit: "px" }, height: { value: 150, unit: "px" } } }}
          isFreeChild={false}
        />,
      );

      const resets = screen.getAllByRole("button", { name: "Reset size" });
      expect(resets).toHaveLength(1);
      expect(resets[0]).toHaveAttribute("title", "Reset width and height together.");
      expect(screen.queryByRole("button", { name: "Reset width and height" })).toBeNull();
      fireEvent.click(resets[0]);
      expect(flowGeometryOf(committedNode())).toBeUndefined();
    });

    it("Reset is disabled when the node has never been resized", () => {
      render(<InspectorSizeSection node={{ id: "n1", tag: "div" }} isFreeChild={false} />);
      expect(screen.getByRole("button", { name: "Reset size" })).toBeDisabled();
    });

    it("applies the generic resize floor when committing a too-small Width (reuses resizeNode's clamp)", () => {
      setupNode({ id: "n1", tag: "div" });
      render(<InspectorSizeSection node={{ id: "n1", tag: "div" }} isFreeChild={false} />);

      const widthField = screen.getByLabelText("Width");
      fireEvent.change(widthField, { target: { value: "1" } });
      fireEvent.blur(widthField);

      // Every tag shares the same small, generic floor (see getResizeConstraintsForTag) —
      // a container's creation size is never treated as its own minimum (Checkpoint 1.12.1).
      expect(committedNode()?.size?.width).toEqual({ value: DEFAULT_RESIZE_CONSTRAINTS.minWidth, unit: "px" });
    });

    it("allows committing a Width well below a container's typical creation size (Checkpoint 1.12.1 regression)", () => {
      setupNode({ id: "n1", tag: "div" });
      render(<InspectorSizeSection node={{ id: "n1", tag: "div" }} isFreeChild={false} />);

      const widthField = screen.getByLabelText("Width");
      fireEvent.change(widthField, { target: { value: "40" } });
      fireEvent.blur(widthField);

      expect(committedNode()?.size?.width).toEqual({ value: 40, unit: "px" });
    });
  });

  describe("Free Width/Height", () => {
    it("shows the current freeLayout width/height, never Auto", () => {
      render(
        <InspectorSizeSection node={{ id: "n1", tag: "img", freeLayout: { x: 10, y: 20, width: 100, height: 80 } }} isFreeChild />,
      );
      expect(screen.getByLabelText("Width")).toHaveValue(100);
      expect(screen.getByLabelText("Height")).toHaveValue(80);
    });

    it("renders no Reset control for Free Width/Height (Free requires concrete geometry)", () => {
      render(
        <InspectorSizeSection node={{ id: "n1", tag: "img", freeLayout: { x: 10, y: 20, width: 100, height: 80 } }} isFreeChild />,
      );
      expect(screen.queryByRole("button", { name: "Reset size" })).not.toBeInTheDocument();
    });

    it("committing Width writes through setFreeChildGeometry, preserving x/y and Height", () => {
      setupNode({ id: "n1", tag: "img", freeLayout: { x: 10, y: 20, width: 100, height: 80 } });
      render(
        <InspectorSizeSection node={{ id: "n1", tag: "img", freeLayout: { x: 10, y: 20, width: 100, height: 80 } }} isFreeChild />,
      );

      const widthField = screen.getByLabelText("Width");
      fireEvent.change(widthField, { target: { value: "250" } });
      fireEvent.blur(widthField);

      expect(committedNode()?.freeLayout).toEqual({ x: 10, y: 20, width: 250, height: 80 });
    });

    it("committing Height writes through setFreeChildGeometry, preserving x/y and Width", () => {
      setupNode({ id: "n1", tag: "img", freeLayout: { x: 10, y: 20, width: 100, height: 80 } });
      render(
        <InspectorSizeSection node={{ id: "n1", tag: "img", freeLayout: { x: 10, y: 20, width: 100, height: 80 } }} isFreeChild />,
      );

      const heightField = screen.getByLabelText("Height");
      fireEvent.change(heightField, { target: { value: "180" } });
      fireEvent.blur(heightField);

      expect(committedNode()?.freeLayout).toEqual({ x: 10, y: 20, width: 100, height: 180 });
    });

    it("renders nothing at all if the Free child somehow has no freeLayout yet", () => {
      const { container } = render(<InspectorSizeSection node={{ id: "n1", tag: "img" }} isFreeChild />);
      expect(container).toBeEmptyDOMElement();
    });
  });

  describe("Min/Max constraints", () => {
    it("shows Reset disabled and an empty field (Auto / None) when unset", () => {
      render(<InspectorSizeSection node={{ id: "n1", tag: "div" }} isFreeChild={false} />);
      expect(screen.getByRole("button", { name: "Reset min width" })).toBeDisabled();
      expect(screen.getByLabelText("Min Width")).toHaveValue(null);
      expect(screen.getByLabelText("Min Width")).toHaveAttribute("placeholder", "Auto");
      expect(screen.getByLabelText("Max Width")).toHaveAttribute("placeholder", "None");
    });

    it("BC-17.7.D: a typed max in a relative unit is written typed; px stays the legacy number", () => {
      setupNode({ id: "n1", tag: "div" });
      render(<InspectorSizeSection node={{ id: "n1", tag: "div", sizeConstraints: { maxWidth: 300 } }} isFreeChild={false} />);
      fireEvent.change(screen.getByLabelText("Max Width unit"), { target: { value: "rem" } });
      expect(committedNode()?.sizeConstraints).toEqual({ maxWidth: { value: 300, unit: "rem" } });
    });

    it("BC-17.7.D: an intrinsic max keyword on a sized axis says the containment wins", () => {
      render(<InspectorSizeSection node={{ id: "n1", tag: "div", size: { width: { value: 50, unit: "%" } }, sizeConstraints: { maxWidth: { keyword: "max-content" } } }} isFreeChild={false} />);
      expect(screen.getByText(/Max width Max content isn't applied/)).toBeInTheDocument();
    });

    it("commits Min Width independently of Max Width", () => {
      setupNode({ id: "n1", tag: "div", sizeConstraints: { maxWidth: 800 } });
      render(<InspectorSizeSection node={{ id: "n1", tag: "div", sizeConstraints: { maxWidth: 800 } }} isFreeChild={false} />);

      const minWidthField = screen.getByLabelText("Min Width");
      fireEvent.change(minWidthField, { target: { value: "100" } });
      fireEvent.blur(minWidthField);

      expect(committedNode()?.sizeConstraints).toEqual({ maxWidth: 800, minWidth: 100 });
    });

    it("commits Max Height independently of Min Height", () => {
      setupNode({ id: "n1", tag: "div" });
      render(<InspectorSizeSection node={{ id: "n1", tag: "div" }} isFreeChild={false} />);

      const maxHeightField = screen.getByLabelText("Max Height");
      fireEvent.change(maxHeightField, { target: { value: "400" } });
      fireEvent.blur(maxHeightField);

      expect(committedNode()?.sizeConstraints).toEqual({ maxHeight: 400 });
    });

    it("allows Min Width to exceed Max Width without rewriting either (no relationship enforced)", () => {
      setupNode({ id: "n1", tag: "div", sizeConstraints: { maxWidth: 100 } });
      render(<InspectorSizeSection node={{ id: "n1", tag: "div", sizeConstraints: { maxWidth: 100 } }} isFreeChild={false} />);

      const minWidthField = screen.getByLabelText("Min Width");
      fireEvent.change(minWidthField, { target: { value: "500" } });
      fireEvent.blur(minWidthField);

      expect(committedNode()?.sizeConstraints).toEqual({ maxWidth: 100, minWidth: 500 });
    });

    it("resets exactly one constraint field, leaving siblings untouched", () => {
      setupNode({ id: "n1", tag: "div", sizeConstraints: { minWidth: 100, maxWidth: 800, minHeight: 50, maxHeight: 400 } });
      render(
        <InspectorSizeSection
          node={{ id: "n1", tag: "div", sizeConstraints: { minWidth: 100, maxWidth: 800, minHeight: 50, maxHeight: 400 } }}
          isFreeChild={false}
        />,
      );

      fireEvent.click(screen.getByRole("button", { name: "Reset max width" }));

      expect(committedNode()?.sizeConstraints).toEqual({ minWidth: 100, minHeight: 50, maxHeight: 400 });
    });

    it("applies Min/Max to a Free child too (universal, not Flow-only)", () => {
      setupNode({ id: "n1", tag: "img", freeLayout: { x: 0, y: 0, width: 100, height: 80 } });
      render(
        <InspectorSizeSection node={{ id: "n1", tag: "img", freeLayout: { x: 0, y: 0, width: 100, height: 80 } }} isFreeChild />,
      );

      const maxWidthField = screen.getByLabelText("Max Width");
      fireEvent.change(maxWidthField, { target: { value: "300" } });
      fireEvent.blur(maxWidthField);

      expect(committedNode()?.sizeConstraints).toEqual({ maxWidth: 300 });
      // Free geometry itself is untouched by a constraints edit.
      expect(committedNode()?.freeLayout).toEqual({ x: 0, y: 0, width: 100, height: 80 });
    });
  });

  describe("Aspect Ratio (Checkpoint 5.5, composed here)", () => {
    it("still renders the Aspect Ratio control inside the same section", () => {
      render(<InspectorSizeSection node={{ id: "n1", tag: "div" }} isFreeChild={false} />);
      expect(screen.getByRole("group", { name: "Aspect Ratio" })).toBeInTheDocument();
    });

    it("committing an Aspect Ratio preset never mutates Width/Height/Min/Max", () => {
      setupNode({ id: "n1", tag: "div", size: { width: { value: 200, unit: "px" }, height: { value: 150, unit: "px" } } });
      render(
        <InspectorSizeSection
          node={{ id: "n1", tag: "div", size: { width: { value: 200, unit: "px" }, height: { value: 150, unit: "px" } } }}
          isFreeChild={false}
        />,
      );

      fireEvent.click(screen.getByRole("button", { name: "Square" }));

      expect(committedNode()?.aspectRatio).toEqual({ mode: "ratio", width: 1, height: 1 });
      expect(flowGeometryOf(committedNode())).toEqual({ preferredWidth: 200, preferredHeight: 150, offsetX: 0, offsetY: 0 });
    });
  });

  describe("Resize Proportions", () => {
    it("BC-17.7.D: renders for a Flow node too (Flow corner resizing honours the lock), defaulting from the tag", () => {
      render(<InspectorSizeSection node={{ id: "n1", tag: "div" }} isFreeChild={false} />);
      expect(screen.getByRole("button", { name: /Lock resize proportions/ })).toHaveAttribute("aria-pressed", "false");
    });

    it("renders for a Free child, defaulting from the tag's own capability (img defaults locked)", () => {
      render(
        <InspectorSizeSection node={{ id: "n1", tag: "img", freeLayout: { x: 0, y: 0, width: 100, height: 80 } }} isFreeChild />,
      );
      expect(screen.getByRole("button", { name: /Lock resize proportions/ })).toHaveAttribute("aria-pressed", "true");
    });

    it("a generic container defaults unlocked", () => {
      render(
        <InspectorSizeSection node={{ id: "n1", tag: "div", freeLayout: { x: 0, y: 0, width: 100, height: 80 } }} isFreeChild />,
      );
      expect(screen.getByRole("button", { name: /Lock resize proportions/ })).toHaveAttribute("aria-pressed", "false");
    });

    it("toggling writes an explicit aspectRatioLocked value", () => {
      setupNode({ id: "n1", tag: "div", freeLayout: { x: 0, y: 0, width: 100, height: 80 } });
      render(
        <InspectorSizeSection node={{ id: "n1", tag: "div", freeLayout: { x: 0, y: 0, width: 100, height: 80 } }} isFreeChild />,
      );

      fireEvent.click(screen.getByRole("button", { name: /Lock resize proportions/ }));
      expect(committedNode()?.aspectRatioLocked).toBe(true);
    });

    it("Reset removes the explicit override, returning to the capability-derived default", () => {
      setupNode({ id: "n1", tag: "img", aspectRatioLocked: false, freeLayout: { x: 0, y: 0, width: 100, height: 80 } });
      render(
        <InspectorSizeSection
          node={{ id: "n1", tag: "img", aspectRatioLocked: false, freeLayout: { x: 0, y: 0, width: 100, height: 80 } }}
          isFreeChild
        />,
      );

      fireEvent.click(screen.getByRole("button", { name: "Reset resize proportions" }));
      expect(committedNode()?.aspectRatioLocked).toBeUndefined();
    });

    it("Reset is disabled when there's no explicit override", () => {
      render(
        <InspectorSizeSection node={{ id: "n1", tag: "img", freeLayout: { x: 0, y: 0, width: 100, height: 80 } }} isFreeChild />,
      );
      expect(screen.getByRole("button", { name: "Reset resize proportions" })).toBeDisabled();
    });
  });

  describe("Undo/Redo", () => {
    it("keeps the Inspector's Width field synchronized through undo and redo", () => {
      // A bare static `node` prop never round-trips a store commit back
      // into a new render on its own — this wrapper subscribes to the
      // store instead, mirroring how the real Inspector re-derives `node`
      // from the document on every store change (see useSelectedNode).
      // Without this, InspectorNumericValueControl's own `value` prop
      // would never actually observe the intermediate 400 -> undefined
      // transition, and its resync-on-change logic would have nothing to
      // react to — the same test-authoring pitfall documented in
      // InspectorMediaSection.test.tsx (Checkpoint 5.6).
      function ConnectedSection() {
        const node = useEditorStore((state) => state.document.children?.find((c) => c.id === "n1"));
        if (!node) return null;
        return <InspectorSizeSection node={node} isFreeChild={false} />;
      }

      setupNode({ id: "n1", tag: "div" });
      const { rerender } = render(<ConnectedSection />);

      const widthField = screen.getByLabelText("Width");
      fireEvent.change(widthField, { target: { value: "400" } });
      fireEvent.blur(widthField);
      expect(committedNode()?.size?.width).toEqual({ value: 400, unit: "px" });
      expect(screen.getByLabelText("Width")).toHaveValue(400);

      useEditorStore.getState().undo();
      expect(committedNode()?.size).toBeUndefined();
      // A direct store-action call (not routed through a fireEvent/RTL
      // helper) doesn't reliably flush the Zustand subscription's own
      // re-render synchronously in this test environment — an explicit
      // rerender forces it, the same technique InspectorMediaSection's
      // own undo/redo regression test (Checkpoint 5.6) already needed.
      rerender(<ConnectedSection />);
      expect(screen.getByLabelText("Width")).toHaveValue(null);

      useEditorStore.getState().redo();
      rerender(<ConnectedSection />);
      expect(committedNode()?.size?.width).toEqual({ value: 400, unit: "px" });
      expect(screen.getByLabelText("Width")).toHaveValue(400);
    });
  });
});
