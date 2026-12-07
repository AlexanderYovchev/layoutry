import { afterEach, describe, expect, it } from "vitest";
import { compileDocumentSheet } from "@/features/canvas/styling/documentStyleCompiler";
import { computeInactiveStyling } from "@/features/editor/rules/inactiveStyling";
import {
  getStylingCapabilities,
  TARGET_FIELD_NOTES,
} from "@/features/editor/rules/stylingRegistry";
import {
  selectStylingTarget,
  useEditorStore,
} from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import { createSelection } from "@/features/editor/types/selection";
import type {
  StyleRule,
  StyleTargetId,
} from "@/features/editor/types/styleRules";
import { findNodeById } from "@/features/editor/utils/findNodeById";

/*
 * BC-17.7.B.2 (B2-OD-1) — extended pseudo-element typography: every newly
 * enabled (target, field) is offered by the registry, written by the store
 * (Default and a state; direction / orientation stay Default-only), printed
 * by the shared compiler on the pseudo-element only, reset / copied /
 * undone like any field; the single-engine combinations stay excluded; and
 * ::before / ::after line clamping follows the winning generated-box
 * display (never an inline generated box, never the originating element).
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
afterEach(() => useEditorStore.setState(initialState, true));

const ENABLED: Record<string, readonly string[]> = {
  "first-line": [
    "textDecorationColor",
    "textDecorationThickness",
    "textUnderlineOffset",
    "textUnderlinePosition",
    "fontVariantCaps",
    "fontVariantNumeric",
    "fontVariantLigatures",
    "fontKerning",
    "fontStretch",
    "fontFeatureSettings",
    "fontVariationSettings",
  ],
  "first-letter": [
    "textDecorationStyle",
    "textDecorationColor",
    "textDecorationThickness",
    "textUnderlineOffset",
    "textUnderlinePosition",
    "fontVariantCaps",
    "fontVariantNumeric",
    "fontStretch",
    "fontFeatureSettings",
    "fontVariationSettings",
  ],
  placeholder: [
    "textIndent",
    "textWrap",
    "textDecorationColor",
    "textDecorationThickness",
    "textUnderlineOffset",
    "textUnderlinePosition",
    "textEmphasis",
    "fontVariantCaps",
    "fontVariantNumeric",
    "fontVariantLigatures",
    "fontKerning",
    "fontStretch",
    "fontFeatureSettings",
    "fontVariationSettings",
  ],
  marker: [
    "textShadow",
    "textEmphasis",
    "fontVariantCaps",
    "fontVariantNumeric",
    "fontVariantLigatures",
    "fontKerning",
    "fontStretch",
    "fontFeatureSettings",
    "fontVariationSettings",
    "direction",
    "textOrientation",
  ],
  selection: ["textDecorationThickness", "textUnderlineOffset"],
  before: ["lineClamp"],
  after: ["lineClamp"],
};
/** Single-engine or inapplicable combinations that stay excluded (Report 1). */
const EXCLUDED: Record<string, readonly string[]> = {
  "first-line": [
    "whiteSpace",
    "verticalAlign",
    "textEmphasis",
    "writingMode",
    "textOrientation",
    "lineClamp",
  ],
  "first-letter": [
    "wordSpacing",
    "textEmphasis",
    "writingMode",
    "textOrientation",
    "fontVariantLigatures",
    "fontKerning",
  ],
  placeholder: ["verticalAlign", "whiteSpace", "lineClamp", "direction"],
  marker: [
    "textDecorationStyle",
    "textDecorationColor",
    "textIndent",
    "lineClamp",
  ],
  selection: ["textUnderlinePosition", "fontVariantCaps", "textTransform"],
};
const HOST: Record<string, EditorElementNode["tag"]> = {
  "first-line": "p",
  "first-letter": "p",
  placeholder: "input",
  marker: "li",
  selection: "p",
  before: "p",
  after: "p",
};
const typographyFields = (target: string) =>
  getStylingCapabilities({ tag: HOST[target] })?.targets.get(
    target as StyleTargetId,
  )?.fields?.typography ?? [];

const node = (id: string) => findNodeById(store().document, id);
function load(...children: EditorElementNode[]) {
  store().replaceDocument({ id: "page-root", tag: "page", children });
}
const select = (...ids: string[]) =>
  useEditorStore.setState({
    selection: createSelection(ids, ids[ids.length - 1]),
  });
const ruleOf = (id: string, target: StyleTargetId, self: string[] = []) =>
  node(id)?.styleRules?.find(
    (rule) =>
      rule.target === target &&
      (rule.condition.self ?? []).join("+") === self.join("+") &&
      !rule.condition.ancestor,
  );
const px = (value: number) => ({ value, unit: "px" as const });

describe("B2-OD-1 registry coverage", () => {
  it.each(Object.entries(ENABLED))(
    "%s offers every newly enabled field",
    (target, fields) => {
      const allowed = typographyFields(target);
      for (const field of fields)
        expect(allowed, `${target}.${field}`).toContain(field);
    },
  );
  it.each(Object.entries(EXCLUDED))(
    "%s keeps single-engine / inapplicable fields excluded",
    (target, fields) => {
      const allowed = typographyFields(target);
      for (const field of fields)
        expect(allowed, `${target}.${field}`).not.toContain(field);
    },
  );
  it("engine- and context-limited combinations carry a note", () => {
    expect(TARGET_FIELD_NOTES["first-line"]?.fontKerning).toMatch(/WebKit/);
    expect(TARGET_FIELD_NOTES["first-letter"]?.fontFeatureSettings).toMatch(
      /WebKit/,
    );
    expect(TARGET_FIELD_NOTES.placeholder?.textIndent).toMatch(/Firefox/);
    expect(TARGET_FIELD_NOTES.placeholder?.textEmphasis).toMatch(/Firefox/);
    expect(TARGET_FIELD_NOTES.marker?.textShadow).toMatch(/marker TEXT/);
    expect(TARGET_FIELD_NOTES.marker?.textOrientation).toMatch(/vertical/);
    expect(TARGET_FIELD_NOTES.selection?.textDecorationThickness).toMatch(
      /WebKit/,
    );
    expect(TARGET_FIELD_NOTES.before?.lineClamp).toMatch(/Block/);
  });
});

describe("B2-OD-1 store, compiler, reset and history", () => {
  it("writes newly enabled fields on each target (Default and Hover), printed only on the pseudo-element; one Undo each", () => {
    load(
      { id: "p", tag: "p", text: "x" },
      { id: "ul", tag: "ul", children: [{ id: "li", tag: "li", text: "x" }] },
      { id: "in", tag: "input" },
    );
    const cases: [string, StyleTargetId, string, unknown, string][] = [
      [
        "p",
        "first-line",
        "fontVariantCaps",
        "small-caps",
        "font-variant-caps: small-caps",
      ],
      [
        "p",
        "first-letter",
        "textDecorationThickness",
        { value: 3, unit: "px" },
        "text-decoration-thickness: 3px",
      ],
      ["in", "placeholder", "textWrap", "balance", "text-wrap: balance"],
      [
        "li",
        "marker",
        "textShadow",
        [
          {
            id: "m",
            enabled: true,
            offsetX: px(1),
            offsetY: px(1),
            color: "#ff0000",
          },
        ],
        "text-shadow: 1px 1px 0 #ff0000",
      ],
      [
        "p",
        "selection",
        "textUnderlineOffset",
        { value: 4, unit: "px" },
        "text-underline-offset: 4px",
      ],
    ];
    for (const [id, target, field, value, css] of cases) {
      select(id);
      store().setStylingCondition(null);
      store().setStylingTarget(target);
      const past = store().past.length;
      // @ts-expect-error the test drives the generic typography setter with each field's own value
      store().setElementsTypographyField([id], field, value);
      expect(store().past.length, `${target}.${field}`).toBe(past + 1);
      expect(
        ruleOf(id, target)?.groups.typography,
        `${target}.${field}`,
      ).toHaveProperty(field);
      const sheet = compileDocumentSheet(store().document, "preview");
      const pseudo =
        target === "first-line"
          ? "::first-line"
          : target === "first-letter"
            ? "::first-letter"
            : target === "selection"
              ? "::selection"
              : target === "marker"
                ? "::marker"
                : "::placeholder";
      const block = sheet.split("}").find((chunk) => chunk.includes(css));
      expect(block, `${target}.${field} printed`).toBeDefined();
      expect(block).toContain(pseudo);
      // Hover too.
      store().setStylingCondition({ self: ["hover"] });
      // @ts-expect-error as above
      store().setElementsTypographyField([id], field, value);
      expect(
        ruleOf(id, target, ["hover"])?.groups.typography,
        `${target}.${field} hover`,
      ).toHaveProperty(field);
      // Reset and Undo.
      // @ts-expect-error as above
      store().setElementsTypographyField([id], field, undefined);
      expect(
        ruleOf(id, target, ["hover"])?.groups.typography?.[field as "textWrap"],
      ).toBeUndefined();
      store().undo();
      expect(
        ruleOf(id, target, ["hover"])?.groups.typography,
        `${target}.${field} undo`,
      ).toHaveProperty(field);
    }
  });

  it("marker direction and orientation stay Default-only (refused in a state)", () => {
    load({
      id: "ul",
      tag: "ul",
      children: [{ id: "li", tag: "li", text: "x" }],
    });
    select("li");
    store().setStylingTarget("marker");
    store().setElementsTypographyField(["li"], "direction", "rtl");
    expect(ruleOf("li", "marker")?.groups.typography?.direction).toBe("rtl");
    store().setStylingCondition({ self: ["hover"] });
    const before = store().document;
    store().setElementsTypographyField(["li"], "textOrientation", "upright");
    expect(store().document).toBe(before);
  });

  it("the CSS clipboard copies the new marker fields into another element's marker", () => {
    const shadow = [
      {
        id: "m",
        enabled: true,
        offsetX: px(2),
        offsetY: px(2),
        color: "#00ff00",
      },
    ];
    load({
      id: "ul",
      tag: "ul",
      children: [
        {
          id: "a",
          tag: "li",
          text: "a",
          styleRules: [
            {
              id: "r",
              target: "marker",
              condition: {},
              groups: {
                typography: {
                  textShadow: shadow,
                  fontVariantCaps: "small-caps",
                },
              },
            },
          ],
        },
        { id: "b", tag: "li", text: "b" },
      ],
    });
    select("a");
    store().setStylingTarget("marker");
    store().copyStyleSection("typography");
    select("b");
    store().pasteStyleSection("typography");
    expect(ruleOf("b", "marker")?.groups.typography).toEqual({
      textShadow: shadow,
      fontVariantCaps: "small-caps",
    });
  });
});

describe("B2-OD-1 generated-box line clamp", () => {
  const before = (
    id: string,
    self: ("hover" | "active")[],
    groups: StyleRule["groups"],
  ): StyleRule => ({
    id,
    target: "before",
    condition: { self },
    groups,
    ...(self.length === 0
      ? {
          content: {
            kind: "parts" as const,
            parts: [{ kind: "text" as const, text: "Generated text" }],
          },
        }
      : {}),
  });
  const sheet = (
    styleRules: StyleRule[],
    display?: EditorElementNode["display"],
  ) =>
    compileDocumentSheet(
      {
        id: "page-root",
        tag: "page",
        children: [
          {
            id: "d",
            tag: "div",
            children: [],
            styleRules,
            ...(display ? { display } : {}),
          },
        ],
      },
      "preview",
    );
  const clampBlocks = (css: string) =>
    css.split("}").filter((chunk) => chunk.includes("-webkit-line-clamp"));

  it("an inline generated box (unset display) is never clamped and reported inactive", () => {
    const rules = [before("d", [], { typography: { lineClamp: 2 } })];
    expect(sheet(rules)).not.toMatch(/line-clamp|-webkit-box/);
    const inactive = computeInactiveStyling(
      { id: "d", tag: "div", children: [], styleRules: rules },
      [],
    );
    expect(inactive?.fields.some((field) => field.field === "lineClamp")).toBe(
      true,
    );
  });

  it("a Block generated box clamps on the pseudo-element only (the originating element's rule is untouched); no overflow added over an authored one", () => {
    const css = sheet([
      before("d", [], {
        display: { display: "block" },
        typography: { lineClamp: 2 },
      }),
    ]);
    const [clamp] = clampBlocks(css);
    expect(clamp).toContain("::before");
    expect(clamp).toContain("display: -webkit-box");
    expect(css).not.toMatch(/\.ly-n-d \{[^}]*-webkit-box/);
    const withOverflow = sheet([
      before("d", [], {
        display: { display: "block", overflow: "visible" },
        typography: { lineClamp: 2 },
      }),
    ]);
    expect(clampBlocks(withOverflow)[0]).not.toContain("overflow: hidden");
  });

  it("a Hover clamp stands aside while Active's inline generated box wins; nothing remains of it then", () => {
    const css = sheet([
      before("d", [], { display: { display: "block" } }),
      before("h", ["hover"], { typography: { lineClamp: 3 } }),
      before("a", ["active"], { display: { display: "inline" } }),
    ]);
    const clamps = clampBlocks(css);
    expect(clamps).toHaveLength(1);
    expect(clamps[0]).toMatch(
      /:where\(\*:hover\):where\(:not\(\*:active\)\)::before/,
    );
  });

  it("generated content and counters are untouched by the clamp", () => {
    const css = sheet([
      before("d", [], {
        display: { display: "block" },
        typography: { lineClamp: 2 },
      }),
    ]);
    expect(css).toContain('content: "Generated text"');
  });
});

describe("B2-QA-03 multiline (text area) placeholder", () => {
  const fieldsOf = (tag: "textarea" | "input") =>
    getStylingCapabilities({ tag })?.targets.get("placeholder")?.fields
      ?.typography ?? [];

  it("a text area's placeholder offers white space, word-break and line-break; an input's doesn't; text overflow stays excluded", () => {
    for (const field of ["whiteSpace", "wordBreak", "lineBreak"]) {
      expect(fieldsOf("textarea")).toContain(field);
      expect(fieldsOf("input")).not.toContain(field);
    }
    for (const field of [
      "textOverflow",
      "hyphens",
      "overflowWrap",
      "lineClamp",
      "verticalAlign",
      "direction",
    ])
      expect(fieldsOf("textarea")).not.toContain(field);
    expect(TARGET_FIELD_NOTES.placeholder?.wordBreak).toMatch(/Firefox/);
  });

  it("the store writes it on a text area placeholder (printed there) and refuses it on an input's", () => {
    load({ id: "ta", tag: "textarea" }, { id: "in", tag: "input" });
    select("ta");
    store().setStylingTarget("placeholder");
    store().setElementsTypographyField(["ta"], "whiteSpace", "nowrap");
    expect(ruleOf("ta", "placeholder")?.groups.typography?.whiteSpace).toBe(
      "nowrap",
    );
    expect(compileDocumentSheet(store().document, "preview")).toMatch(
      /::placeholder \{[^}]*white-space: nowrap/,
    );
    select("in");
    store().setStylingTarget("placeholder");
    expect(selectStylingTarget(store())).toBe("placeholder");
    const before = store().document;
    store().setElementsTypographyField(["in"], "whiteSpace", "nowrap");
    expect(store().document).toBe(before);
    // A selection of both: all-or-nothing, refused.
    select("ta", "in");
    store().setStylingTarget("placeholder");
    store().setElementsTypographyField(["ta", "in"], "wordBreak", "break-all");
    expect(
      ruleOf("ta", "placeholder")?.groups.typography?.wordBreak,
    ).toBeUndefined();
  });
});

describe("B2-QA-02 ::after line clamp (compiler)", () => {
  it("a Block ::after clamps on ::after only; an inline one prints nothing; Active's inline display guards a Hover clamp", () => {
    const rule = (
      id: string,
      self: ("hover" | "active")[],
      groups: StyleRule["groups"],
    ): StyleRule => ({
      id,
      target: "after",
      condition: { self },
      groups,
      ...(self.length === 0
        ? {
            content: {
              kind: "parts" as const,
              parts: [{ kind: "text" as const, text: "Generated" }],
            },
          }
        : {}),
    });
    const sheet = (styleRules: StyleRule[]) =>
      compileDocumentSheet(
        {
          id: "page-root",
          tag: "page",
          children: [{ id: "p", tag: "p", text: "Host", styleRules }],
        },
        "preview",
      );
    const block = sheet([
      rule("d", [], {
        display: { display: "block" },
        typography: { lineClamp: 2 },
      }),
    ]);
    expect(block).toMatch(/\.ly-n-p::after \{[^}]*display: -webkit-box/);
    expect(block).not.toMatch(/\.ly-n-p \{[^}]*-webkit-box/);
    expect(
      sheet([rule("d", [], { typography: { lineClamp: 2 } })]),
    ).not.toMatch(/line-clamp|-webkit-box/);
    const guarded = sheet([
      rule("d", [], { display: { display: "block" } }),
      rule("h", ["hover"], { typography: { lineClamp: 2 } }),
      rule("a", ["active"], { display: { display: "inline" } }),
    ]);
    expect(guarded).toMatch(
      /:where\(\*:hover\):where\(:not\(\*:active\)\)::after \{/,
    );
  });
});
