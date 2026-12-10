import { act, fireEvent, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
  ForcedStateSimulation,
  GESTURE_SUSPEND_DISTANCE,
  suspendForcedStateForGesture,
} from "@/features/canvas/hooks/useForcedStateSimulation";
import { documentNodeClass } from "@/features/canvas/styling/documentStyleCompiler";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";

/*
 * BC-17.7.E.1 (E-QA-06) — a plain press keeps the Design state simulation
 * (selection switching must not reflow conditional geometry under a still
 * pointer); a press that starts moving, or a session that measures at
 * pointerdown, suspends it synchronously until the release (gesture
 * isolation: sessions measure static geometry).
 */

const initialState = useEditorStore.getState();
afterEach(() => useEditorStore.setState(initialState, true));

function Surface() {
  const ref = useRef<HTMLDivElement>(null);
  // As in DocumentCanvas: the simulation is the surface's sibling (its ref is attached before the effect runs).
  return (
    <>
      <div ref={ref} data-testid="surface">
        <div data-testid="a" className={documentNodeClass("a")} />
      </div>
      <ForcedStateSimulation surfaceRef={ref} surface="design" />
    </>
  );
}

function setup() {
  useEditorStore.getState().replaceDocument({ id: "page-root", tag: "page", children: [{ id: "a", tag: "div", children: [] }] });
  useEditorStore.setState({ selection: { ids: ["a"], primaryId: "a" } });
  useEditorStore.getState().setStylingCondition({ self: ["hover"] });
  const view = render(<Surface />);
  const element = view.getByTestId("a");
  expect(element.getAttribute("data-ly-force")).toBe("hover");
  return { view, element };
}

describe("BC-17.7.E.1 E-QA-06: the simulation is suspended by gestures, not by a press", () => {
  it("a press and a release without movement keep the forced state throughout", () => {
    const { element } = setup();
    fireEvent.pointerDown(element, { clientX: 10, clientY: 10, pointerId: 1 });
    expect(element.getAttribute("data-ly-force")).toBe("hover");
    fireEvent.pointerMove(window, { clientX: 10 + GESTURE_SUSPEND_DISTANCE - 1, clientY: 10, pointerId: 1 });
    expect(element.getAttribute("data-ly-force")).toBe("hover");
    act(() => {
      fireEvent.pointerUp(window, { clientX: 10, clientY: 10, pointerId: 1 });
    });
    expect(element.getAttribute("data-ly-force")).toBe("hover");
  });

  it("a press that starts moving suspends it synchronously (before a drag measures), restored on release", () => {
    const { element } = setup();
    fireEvent.pointerDown(element, { clientX: 10, clientY: 10, pointerId: 1 });
    act(() => {
      fireEvent.pointerMove(window, { clientX: 10 + GESTURE_SUSPEND_DISTANCE, clientY: 10, pointerId: 1 });
    });
    expect(element.hasAttribute("data-ly-force")).toBe(false);
    act(() => {
      fireEvent.pointerUp(window, { clientX: 30, clientY: 10, pointerId: 1 });
    });
    expect(element.getAttribute("data-ly-force")).toBe("hover");
  });

  it("a session that measures at pointerdown suspends it itself, before measuring", () => {
    const { element } = setup();
    fireEvent.pointerDown(element, { clientX: 10, clientY: 10, pointerId: 1 });
    act(() => suspendForcedStateForGesture());
    expect(element.hasAttribute("data-ly-force")).toBe(false);
    act(() => {
      fireEvent.pointerUp(window, { clientX: 10, clientY: 10, pointerId: 1 });
    });
    expect(element.getAttribute("data-ly-force")).toBe("hover");
  });

  it("the suspension distance stays below dnd-kit's activation distance (4px)", () => {
    expect(GESTURE_SUSPEND_DISTANCE).toBeLessThan(4);
  });
});
