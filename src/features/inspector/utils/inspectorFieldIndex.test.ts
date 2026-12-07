import { describe, expect, it } from "vitest";
import {
  INSPECTOR_FIELDS,
  normalizeSearchText,
  searchInspectorFields,
} from "@/features/inspector/utils/inspectorFieldIndex";
import { SUBSECTION_CATEGORY } from "@/features/inspector/types/inspectorCategories";

/* BC-17.4 — the static property index (O3, Report 1 §7.3c): labels, CSS names, synonyms, logical names. */

const everywhere = () => ({ status: "applicable" as const });
const found = (query: string) => {
  const result = searchInspectorFields(query, everywhere);
  return result
    ? [...result.available.values()].flat().map((field) => field.id)
    : [];
};

describe("inspector field index", () => {
  it("normalizes case, hyphens and spaces", () => {
    expect(normalizeSearchText("  Margin-Inline_START ")).toBe(
      "margin inline start",
    );
  });

  it.each([
    ["radius", "borderRadius"],
    ["border-radius", "borderRadius"],
    ["corner", "borderRadius"],
    ["shadow", "boxShadow"],
    ["font", "fontFamily"],
    ["typography", "fontSize"],
    ["padding", "padding"],
    ["margin-inline-start", "margin-inline-start"],
    ["start margin", "margin-inline-start"],
    ["inline size", "inlineSize"],
    ["width", "width"],
    ["background", "backgroundColor"],
    ["gradient", "gradient"],
    ["counter", "counterIncrement"],
    ["counter-reset", "counterReset"],
    ["border-inline-end", "border-inline-end"],
    ["z-index", "zIndex"],
  ])("finds %s", (query, id) => {
    expect(found(query)).toContain(id);
  });

  it("does not report a logical query as the physical field", () => {
    expect(found("margin-inline-start")).not.toContain("margin");
  });

  it("explains instead of exposing scheduled properties", () => {
    // BC-17.5: outline is implemented now (an indexed field, not scheduled).
    expect(found("outline")).toContain("outlineWidth");
    expect(searchInspectorFields("outline", everywhere)?.scheduled).toEqual([]);
    expect(
      searchInspectorFields("animation", everywhere)?.scheduled[0].checkpoint,
    ).toBe("BC-17.11");
    // BC-17.7.B: Stage B typography is implemented (indexed, not scheduled); multi-column layout still is.
    expect(found("text-transform")).toContain("textTransform");
    expect(found("writing mode")).toContain("writingMode");
    expect(
      searchInspectorFields("text-transform", everywhere)?.scheduled,
    ).toEqual([]);
    expect(
      searchInspectorFields("columns", everywhere)?.scheduled[0].checkpoint,
    ).toBe("BC-17.7");
    // BC-17.7.C: the Flexbox/Grid properties are indexed fields now.
    expect(found("grid-template-areas")).toContain("gridAreas");
    expect(found("dense")).toContain("gridAutoFlow");
    expect(found("grid-area")).toContain("gridArea");
    expect(
      searchInspectorFields("grid-template-areas", everywhere)?.scheduled,
    ).toEqual([]);
    // BC-17.6: generated content and the drop cap are implemented fields now.
    expect(found("generated content")).toContain("generatedContent");
    expect(found("drop cap")).toContain("dropCap");
    expect(
      searchInspectorFields("generated content", everywhere)?.scheduled,
    ).toEqual([]);
  });

  it("reports matches that don't apply with their reason, separately from unknown terms", () => {
    const result = searchInspectorFields("flex grow", (field) =>
      field.subsection === "flexChild"
        ? { status: "inapplicable", reason: "Only Flexbox children." }
        : { status: "applicable" },
    );
    expect(result?.available.size).toBe(0);
    expect(result?.unavailable[0]).toMatchObject({
      field: { id: "flexGrow" },
      availability: { status: "inapplicable" },
    });
    const unknown = searchInspectorFields("qwertyzzz", everywhere);
    expect(unknown?.available.size).toBe(0);
    expect(unknown?.unavailable).toHaveLength(0);
    expect(unknown?.scheduled).toHaveLength(0);
  });

  it("every field belongs to a known category and has a unique id", () => {
    const ids = INSPECTOR_FIELDS.map((field) => field.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const field of INSPECTOR_FIELDS)
      expect(SUBSECTION_CATEGORY[field.subsection]).toBeDefined();
  });

  it("an empty query is no search", () => {
    expect(searchInspectorFields("  -- ", everywhere)).toBeNull();
  });
});
