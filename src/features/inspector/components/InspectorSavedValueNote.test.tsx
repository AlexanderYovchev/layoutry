import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import { InspectorLayoutSection } from "@/features/inspector/components/InspectorLayoutSection";
import { InspectorSizeSection } from "@/features/inspector/components/InspectorSizeSection";

/*
 * BC-17.7.A — a stored format 4.3 value the current controls can't edit is
 * shown as a note and its control is withheld, so no edit can overwrite it
 * (and nothing new is offered); legacy values keep their controls.
 */

const initialState = useEditorStore.getState();
const flexGrid = (
  gaps: { rowGap: unknown; columnGap: unknown },
  display: "flex" | "grid",
): EditorElementNode =>
  ({
    id: "c",
    tag: "section",
    children: [],
    flowLayout:
      display === "flex"
        ? {
            display,
            flex: {
              direction: "row",
              wrap: "nowrap",
              justifyContent: "start",
              alignItems: "stretch",
              ...gaps,
            },
          }
        : { display, grid: { columns: 2, rows: "auto", ...gaps } },
  }) as EditorElementNode;

describe("saved-value notes (persisted-only format 4.3 values)", () => {
  afterEach(() => useEditorStore.setState(initialState, true));

  it("Size: a relative, keyword or single-axis Flow size withholds Width/Height", () => {
    for (const size of [
      {
        width: { value: 50, unit: "%" as const },
        height: { value: 20, unit: "px" as const },
      },
      { width: { keyword: "fit-content" as const } },
      { height: { value: 10, unit: "dvh" as const } },
    ]) {
      const { unmount } = render(
        <InspectorSizeSection
          node={{ id: "n1", tag: "div", size }}
          isFreeChild={false}
        />,
      );
      expect(
        screen.getByRole("note", {
          name: "Width and height uses a saved value",
        }),
      ).toBeInTheDocument();
      expect(screen.queryByLabelText("Width")).toBeNull();
      expect(screen.queryByLabelText("Height")).toBeNull();
      // The one Reset size stays available (it removes the value, as before).
      expect(screen.getByRole("button", { name: /reset size/i })).toBeEnabled();
      unmount();
    }
  });

  it("Size: a px pair keeps both inputs; a keyword constraint withholds only its own field", () => {
    render(
      <InspectorSizeSection
        node={{
          id: "n1",
          tag: "div",
          size: {
            width: { value: 320, unit: "px" },
            height: { value: 180, unit: "px" },
          },
          sizeConstraints: {
            minWidth: { keyword: "min-content" },
            maxWidth: 600,
          },
        }}
        isFreeChild={false}
      />,
    );
    expect(screen.getByLabelText("Width")).toHaveValue(320);
    expect(
      screen.getByRole("note", { name: "Min Width uses a saved value" }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Min Width")).toBeNull();
    expect(screen.getByLabelText("Max Width")).toHaveValue(600);
  });

  it("Layout: since BC-17.7.C a typed gap is edited in place with its unit (Flex and Grid); no saved-value note", () => {
    const typed = { rowGap: { value: 1, unit: "rem" }, columnGap: 12 };
    for (const display of ["flex", "grid"] as const) {
      const { unmount } = render(
        <InspectorLayoutSection node={flexGrid(typed, display)} />,
      );
      expect(
        screen.queryByRole("note", { name: "Gap uses a saved value" }),
      ).toBeNull();
      expect(screen.getByLabelText("Row gap")).toHaveValue(1);
      expect(screen.getByLabelText("Row gap unit")).toHaveValue("rem");
      expect(screen.getByLabelText("Column gap")).toHaveValue(12);
      expect(screen.getByLabelText("Column gap unit")).toHaveValue("px");
      unmount();
      const legacy = render(
        <InspectorLayoutSection
          node={flexGrid({ rowGap: 8, columnGap: 8 }, display)}
        />,
      );
      expect(
        screen.queryByRole("note", { name: "Gap uses a saved value" }),
      ).toBeNull();
      legacy.unmount();
    }
  });
});
