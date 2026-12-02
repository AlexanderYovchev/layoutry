import { describe, expect, it } from "vitest";
import { UNMEASURABLE_ROW } from "@/features/inspector/utils/effectiveCss";
import {
  effectiveTypographyValue,
  listEntryValue,
  normalizeTypographyComputed,
  splitTopLevel,
  tokenPart,
  TYPOGRAPHY_MEASURED_PROPERTIES,
} from "@/features/inspector/utils/typographyEffectiveValues";

describe("typographyEffectiveValues (B-QA-01)", () => {
  it("splits lists at top level only (rgb() commas stay)", () => {
    expect(
      splitTopLevel("rgb(1, 2, 3) 1px 1px 0px, rgba(0, 0, 0, 0.5) 0px 0px 2px"),
    ).toEqual(["rgb(1, 2, 3) 1px 1px 0px", "rgba(0, 0, 0, 0.5) 0px 0px 2px"]);
  });

  it("feature / axis lists: order-insensitive, quotes unified, a bare tag is on", () => {
    expect(normalizeTypographyComputed(`"smcp", 'liga' 0`, "list")).toBe(
      normalizeTypographyComputed(`"liga" 0, "smcp" 1`, "list"),
    );
    expect(normalizeTypographyComputed(`"wght" 700.0`, "list")).toBe(
      `"wght" 700`,
    );
    expect(normalizeTypographyComputed("normal", "list")).toBe("normal");
    expect(listEntryValue(`"liga" 0, "smcp" 1`, "smcp")).toBe("1");
    expect(listEntryValue(`"liga" 0`, "smcp")).toBe("unset");
  });

  it("keyword sets are order-insensitive; one part is picked out", () => {
    const a = normalizeTypographyComputed(
      "tabular-nums oldstyle-nums",
      "tokens",
    );
    expect(a).toBe(
      normalizeTypographyComputed("oldstyle-nums  tabular-nums", "tokens"),
    );
    expect(tokenPart(a, ["lining-nums", "oldstyle-nums"])).toBe(
      "oldstyle-nums",
    );
    expect(tokenPart(a, ["ordinal"])).toBe("unset");
  });

  it("reads a vendor form when the standard one is empty, and every slot of a compound field", () => {
    const row = {
      "text-emphasis-style": "",
      "-webkit-text-emphasis-style": "filled circle",
      "text-emphasis-color": "rgb(255, 0, 0)",
      "text-emphasis-position": "under right",
    };
    expect(
      effectiveTypographyValue("a", "textEmphasis", new Map([["a", row]])),
    ).toBe("filled circle | rgba(255, 0, 0, 1) | right under");
  });

  it("an unreadable or unmeasurable element is undefined (Unknown), never a default", () => {
    expect(effectiveTypographyValue("a", "textTransform", new Map())).toBe(
      undefined,
    );
    expect(
      effectiveTypographyValue(
        "a",
        "textTransform",
        new Map([["a", UNMEASURABLE_ROW]]),
      ),
    ).toBe(undefined);
    expect(effectiveTypographyValue("a", "textTransform", null)).toBe(
      undefined,
    );
  });

  it("measures every Stage B property in one read", () => {
    for (const property of [
      "text-shadow",
      "font-feature-settings",
      "font-variation-settings",
      "-webkit-line-clamp",
      "-webkit-hyphens",
      "writing-mode",
    ])
      expect(TYPOGRAPHY_MEASURED_PROPERTIES).toContain(property);
  });
});
