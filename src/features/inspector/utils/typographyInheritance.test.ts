// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  inheritedTypography,
  sameAttribution,
} from "@/features/inspector/utils/typographyInheritance";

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

  it("B-QA-03: native inheritance where no bridge reaches and nothing has a built-in presentation; built-in where one does", () => {
    // A table cell is not a bridge container; a link inside it has no built-in letter spacing, a paragraph has a colour.
    const cell: EditorElementNode = {
      id: "td",
      tag: "td",
      displayName: "Cell",
      typography: { letterSpacing: { value: 2, unit: "px" }, color: "#f00" },
    };
    const link: EditorElementNode = { id: "a", tag: "a", text: "x", href: "#" };
    const result = fields(inheritedTypography(link, [cell], null));
    expect(result.letterSpacing).toMatchObject({
      kind: "native",
      source: { id: "td", condition: "Default" },
    });
    expect(fields(inheritedTypography(p, [cell], null)).color).toBeUndefined();
  });

  it("B-QA-03: the winning ancestor AND its condition while an ancestor state is simulated (Parent hover)", () => {
    const card: EditorElementNode = {
      id: "card",
      tag: "div",
      displayName: "Card",
      typography: { color: "#fff" },
      styleRules: [
        {
          id: "ch",
          target: "element",
          condition: { self: ["hover"] },
          groups: { typography: { color: "#fde68a" } },
        },
      ],
    };
    expect(fields(inheritedTypography(p, [card], null)).color).toMatchObject({
      kind: "bridge",
      source: { id: "card", condition: "Default" },
      conditional: ["Hover on Card"],
    });
    expect(
      fields(
        inheritedTypography(p, [card], {
          ancestor: { scope: { kind: "parent" }, atom: "hover" },
        }),
      ).color,
    ).toMatchObject({
      kind: "bridge",
      source: { id: "card", condition: "Hover" },
    });
  });

  it("B-QA-03: editing a state, a value from the element's own Default is local (named), with its own higher states listed", () => {
    const own: EditorElementNode = {
      ...p,
      typography: { color: "#000" },
      styleRules: [
        {
          id: "a",
          target: "element",
          condition: { self: ["active"] },
          groups: { typography: { color: "#00f" } },
        },
      ],
    };
    expect(
      fields(inheritedTypography(own, [], { self: ["hover"] })).color,
    ).toMatchObject({
      kind: "local",
      source: { id: "p", condition: "Default" },
      ownConditional: ["Active"],
    });
  });

  it("B-QA-03: a bridge through an outer container when the nearest value-setter is not a container", () => {
    const outer: EditorElementNode = {
      id: "outer",
      tag: "section",
      displayName: "Outer",
      typography: { color: "#fff" },
    };
    const li: EditorElementNode = {
      id: "li",
      tag: "li",
      displayName: "Item",
      text: "",
      typography: { color: "#f00" },
    };
    expect(
      fields(inheritedTypography(p, [outer, li], null)).color,
    ).toMatchObject({
      kind: "bridge",
      source: { id: "li" },
      via: { id: "outer" },
    });
  });

  it("B-QA-03: a source whose state depends on run-time content is Unknown, never guessed", () => {
    const input: EditorElementNode = {
      id: "f",
      tag: "input",
      typography: { color: "#000" },
      styleRules: [
        {
          id: "inv",
          target: "element",
          condition: { self: ["invalid"] },
          groups: { typography: { color: "#f00" } },
        },
      ],
    };
    expect(fields(inheritedTypography(input, [], null)).color?.kind).toBe(
      "unknown",
    );
  });

  it("B-QA-03: sameAttribution separates different sources (no false shared source)", () => {
    const [a] = inheritedTypography(
      p,
      [{ id: "c1", tag: "div", typography: { color: "#fff" } }],
      null,
    );
    const [b] = inheritedTypography(
      p,
      [{ id: "c2", tag: "div", typography: { color: "#fff" } }],
      null,
    );
    expect(sameAttribution(a, a)).toBe(true);
    expect(sameAttribution(a, b)).toBe(false);
    expect(sameAttribution(a, undefined)).toBe(false);
  });
});
