// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { EditorElementNode } from "@/features/editor/types/document";
import { inheritedTypography } from "@/features/inspector/utils/typographyInheritance";

/*
 * BC-17.7.B (QA-02) — value-source attribution for the OD-3 bridge, from the
 * model with the compiler's own rule: authored values are never "inherited";
 * the nearest authoring ancestor supplies a bridged value; different fields
 * can come from different ancestors; ancestor states are conditional sources;
 * no bridge = the element's built-in default (no source invented).
 */

const p: EditorElementNode = { id: "p", tag: "p", text: "x" };
const fields = (result: ReturnType<typeof inheritedTypography>) =>
  Object.fromEntries(result.map((entry) => [entry.field, entry]));

describe("inheritedTypography", () => {
  it("attributes each bridged field to its nearest authoring ancestor; fields can come from different ancestors", () => {
    const outer: EditorElementNode = {
      id: "outer",
      tag: "section",
      displayName: "Outer",
      typography: { color: "#fff", fontFamily: "Georgia" },
    };
    const inner: EditorElementNode = {
      id: "inner",
      tag: "div",
      displayName: "Inner",
      typography: { color: "#ff0" },
    };
    const result = fields(
      inheritedTypography(
        p,
        [{ id: "page-root", tag: "page" }, outer, inner],
        null,
      ),
    );
    expect(result.color?.source?.name).toBe("Inner");
    expect(result.fontFamily?.source?.name).toBe("Outer");
    expect(result.lineHeight).toBeUndefined();
  });

  it("never reports an authored field as inherited (Default, or the edited state's own rule)", () => {
    const card: EditorElementNode = {
      id: "card",
      tag: "div",
      typography: { color: "#fff", textAlign: "center" },
    };
    const own: EditorElementNode = {
      ...p,
      typography: { color: "#000" },
      styleRules: [
        {
          id: "h",
          target: "element",
          condition: { self: ["hover"] },
          groups: { typography: { textAlign: "end" } },
        },
      ],
    };
    expect(
      fields(inheritedTypography(own, [card], null)).color,
    ).toBeUndefined();
    expect(
      fields(inheritedTypography(own, [card], null)).textAlign?.source?.id,
    ).toBe("card");
    expect(
      fields(inheritedTypography(own, [card], { self: ["hover"] })).textAlign,
    ).toBeUndefined();
  });

  it("a non-container ancestor's value arrives only through a bridging container above it", () => {
    const li: EditorElementNode = {
      id: "li",
      tag: "li",
      text: "",
      typography: { color: "#f00" },
    };
    expect(inheritedTypography(p, [li], null)).toEqual([]);
    const list: EditorElementNode = {
      id: "list",
      tag: "ul",
      typography: { color: "#00f" },
    };
    expect(
      fields(inheritedTypography(p, [list, li], null)).color?.source?.id,
    ).toBe("li");
  });

  it("font size and weight are never attributed (not bridged); ancestor states are conditional sources", () => {
    const card: EditorElementNode = {
      id: "card",
      tag: "div",
      displayName: "Card",
      typography: { fontSize: { value: 30, unit: "px" }, fontWeight: 700 },
      styleRules: [
        {
          id: "ch",
          target: "element",
          condition: { self: ["hover"] },
          groups: { typography: { color: "#fde68a" } },
        },
      ],
    };
    const result = fields(inheritedTypography(p, [card], null));
    expect(Object.keys(result)).toEqual(["color"]);
    expect(result.color?.source).toBeUndefined();
    expect(result.color?.conditional).toEqual(["Hover on Card"]);
  });
});
