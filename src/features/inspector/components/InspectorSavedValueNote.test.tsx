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

  it("Size: since BC-17.7.D a relative, keyword or single-axis Flow size is edited in place, each axis on its own; no saved-value note", () => {
    for (const [size, width, widthUnit, height, heightUnit] of [
      [{ width: { value: 50, unit: "%" as const }, height: { value: 20, unit: "px" as const } }, 50, "%", 20, "px"],
      [{ width: { keyword: "fit-content" as const } }, null, "kw:fit-content", null, ""],
      [{ height: { value: 10, unit: "dvh" as const } }, null, "", 10, "dvh"],
    ] as const) {
      const { unmount } = render(<InspectorSizeSection node={{ id: "n1", tag: "div", size }} isFreeChild={false} />);
      expect(screen.queryByRole("note", { name: "Width and height uses a saved value" })).toBeNull();
      expect(screen.getByLabelText("Width")).toHaveValue(width);
      expect(screen.getByLabelText("Width unit")).toHaveValue(widthUnit);
      expect(screen.getByLabelText("Height")).toHaveValue(height);
      expect(screen.getByLabelText("Height unit")).toHaveValue(heightUnit);
      expect(screen.getByRole("button", { name: /reset size/i })).toBeEnabled();
      unmount();
    }
  });

  it("Size: since BC-17.7.D a keyword constraint is edited in place with the property's own keywords", () => {
    render(
      <InspectorSizeSection
        node={{
          id: "n1",
          tag: "div",
          size: { width: { value: 320, unit: "px" }, height: { value: 180, unit: "px" } },
          sizeConstraints: { minWidth: { keyword: "min-content" }, maxWidth: 600 },
        }}
        isFreeChild={false}
      />,
    );
    expect(screen.getByLabelText("Width")).toHaveValue(320);
    expect(screen.queryByRole("note", { name: "Min Width uses a saved value" })).toBeNull();
    expect(screen.getByLabelText("Min Width unit")).toHaveValue("kw:min-content");
    expect(screen.getByLabelText("Max Width")).toHaveValue(600);
    expect(screen.getByLabelText("Max Width unit")).toHaveValue("px");
    // QA-07: min-* offers no `none`, max-* no `auto`.
    const minOptions = [...screen.getByLabelText("Min Width unit").querySelectorAll("option")].map((option) => option.textContent);
    const maxOptions = [...screen.getByLabelText("Max Width unit").querySelectorAll("option")].map((option) => option.textContent);
    expect(minOptions).not.toContain("None");
    expect(maxOptions).not.toContain("Auto");
    expect(maxOptions).toContain("None");
    expect(minOptions).toContain("dvh");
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
