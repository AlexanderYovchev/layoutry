// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  compileDocumentSheet,
  DocumentStyleCompiler,
} from "@/features/canvas/styling/documentStyleCompiler";
import {
  lineClampDeclarations,
  typographyExtensionDeclarations,
} from "@/features/canvas/styling/typographyDeclarations";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { StyleRule } from "@/features/editor/types/styleRules";
import type { TypographySettings } from "@/features/editor/types/typography";
import { exportHtmlCss } from "@/features/export/utils/exportHtmlCss";

/*
 * BC-17.7.B — the Stage B typography through the ONE shared compiler:
 * exact declarations (vendor forms first, standard last), the line-clamp
 * context rules, the OD-3 container inheritance bridge (Default and
 * conditional, its bucket and selector), and the same result in Design,
 * Preview and Export.
 */

const page = (...children: EditorElementNode[]): EditorElementNode => ({
  id: "page-root",
  tag: "page",
  children,
});
const decls = (typography: TypographySettings) =>
  typographyExtensionDeclarations(typography).map(
    ([property, value]) => `${property}: ${value}`,
  );
const clampDecls = (typography: TypographySettings, authoredOverflow = false) =>
  lineClampDeclarations(typography, authoredOverflow).map(
    ([property, value]) => `${property}: ${value}`,
  );
const hover = (id: string, groups: StyleRule["groups"]): StyleRule => ({
  id,
  target: "element",
  condition: { self: ["hover"] },
  groups,
});
const exportCss = (document: EditorElementNode) =>
  exportHtmlCss(document, { mode: "separate" }).files.find((file) =>
    file.path.endsWith(".css"),
  )?.content ?? "";

describe("Stage B typography declarations", () => {
  it("prints every field with its property-specific value form", () => {
    expect(
      decls({
        textTransform: "uppercase",
        wordSpacing: { value: -2, unit: "px" },
        textIndent: { value: -1.5, unit: "em" },
        whiteSpace: "pre-wrap",
        textWrap: "balance",
        textOverflow: "ellipsis",
        hyphens: "auto",
        wordBreak: "keep-all",
        overflowWrap: "anywhere",
        lineBreak: "strict",
        verticalAlign: { value: -3, unit: "px" },
        textDecorationStyle: "wavy",
        textDecorationColor: "#ff0000",
        textDecorationThickness: { keyword: "from-font" },
        textUnderlineOffset: { value: -0.1, unit: "em" },
        textUnderlinePosition: "under left",
        textEmphasis: {
          style: { fill: "open", shape: "sesame" },
          color: "rgb(0, 128, 0)",
          position: "under right",
        },
        fontVariantCaps: "small-caps",
        fontVariantNumeric: {
          figure: "oldstyle-nums",
          spacing: "tabular-nums",
          slashedZero: true,
        },
        fontVariantLigatures: { common: false, discretionary: true },
        fontKerning: "none",
        fontStretch: { percent: 87.5 },
        fontOpticalSizing: "none",
      }),
    ).toEqual([
      "text-transform: uppercase",
      "word-spacing: -2px",
      "text-indent: -1.5em",
      "white-space: pre-wrap",
      "text-wrap: balance",
      "text-overflow: ellipsis",
      "-webkit-hyphens: auto",
      "hyphens: auto",
      "word-break: keep-all",
      "overflow-wrap: anywhere",
      "line-break: strict",
      "vertical-align: -3px",
      "text-decoration-style: wavy",
      "text-decoration-color: #ff0000",
      "text-decoration-thickness: from-font",
      "text-underline-offset: -0.1em",
      "text-underline-position: under left",
      "-webkit-text-emphasis-style: open sesame",
      "text-emphasis-style: open sesame",
      "-webkit-text-emphasis-color: rgb(0, 128, 0)",
      "text-emphasis-color: rgb(0, 128, 0)",
      "-webkit-text-emphasis-position: under right",
      "text-emphasis-position: under right",
      "font-variant-caps: small-caps",
      "font-variant-numeric: oldstyle-nums tabular-nums slashed-zero",
      "font-variant-ligatures: no-common-ligatures discretionary-ligatures",
      "font-kerning: none",
      "font-stretch: 87.5%",
      "font-optical-sizing: none",
    ]);
  });

  it("QA-05: font features and variable-font axes are two separate declarations; values are typed, signed and fractional where allowed", () => {
    expect(
      decls({
        fontFeatureSettings: [
          { tag: "liga", value: 0 },
          { tag: "smcp", value: 1 },
          { tag: "salt", value: 2 },
        ],
        fontVariationSettings: [
          { axis: "wght", value: 650.5 },
          { axis: "slnt", value: -10 },
          { axis: "GRAD", value: -50 },
        ],
      }),
    ).toEqual([
      'font-feature-settings: "liga" 0, "smcp" 1, "salt" 2',
      'font-variation-settings: "wght" 650.5, "slnt" -10, "GRAD" -50',
    ]);
  });

  it("text shadows: list order kept, disabled entries and internal ids never printed, a missing blur is 0, an unsafe colour is dropped", () => {
    const shadows = decls({
      textShadow: [
        {
          id: "top",
          enabled: true,
          offsetX: { value: 1, unit: "px" },
          offsetY: { value: -2, unit: "px" },
          blur: { value: 3, unit: "px" },
          color: "#000000",
        },
        {
          id: "off",
          enabled: false,
          offsetX: { value: 9, unit: "px" },
          offsetY: { value: 9, unit: "px" },
          color: "#ff0000",
        },
        {
          id: "bad",
          enabled: true,
          offsetX: { value: 1, unit: "px" },
          offsetY: { value: 1, unit: "px" },
          color: "red;}body{",
        },
        {
          id: "em",
          enabled: true,
          offsetX: { value: 0.1, unit: "em" },
          offsetY: { value: 0, unit: "px" },
          color: "rgba(0, 0, 255, 0.5)",
        },
      ],
    });
    expect(shadows).toEqual([
      "text-shadow: 1px -2px 3px #000000, 0.1em 0 0 rgba(0, 0, 255, 0.5)",
    ]);
    expect(shadows.join()).not.toMatch(/top|off|bad|ff0000/);
    expect(
      decls({
        textShadow: [
          {
            id: "a",
            enabled: false,
            offsetX: { value: 1, unit: "px" },
            offsetY: { value: 1, unit: "px" },
            color: "#000",
          },
        ],
      }),
    ).toEqual([]);
  });

  it("line clamp: the -webkit- sequence (printed separately); an overflow the same rule authors is left to it", () => {
    expect(clampDecls({ lineClamp: 3 })).toEqual([
      "display: -webkit-box",
      "-webkit-box-orient: vertical",
      "-webkit-line-clamp: 3",
      "overflow: hidden",
    ]);
    expect(clampDecls({ lineClamp: 3 }, true)).not.toContain(
      "overflow: hidden",
    );
    expect(decls({ lineClamp: 3 })).toEqual([]);
  });
});

describe("line clamp context (never overrides an authored display or a layout)", () => {
  const sheet = (node: EditorElementNode) =>
    compileDocumentSheet(page(node), "preview");
  it("applies to paragraphs and headings in Default; an authored overflow wins", () => {
    expect(
      sheet({ id: "p", tag: "p", text: "x", typography: { lineClamp: 2 } }),
    ).toContain("-webkit-line-clamp: 2");
    const withOverflow = sheet({
      id: "p",
      tag: "p",
      text: "x",
      typography: { lineClamp: 2 },
      display: { overflow: "visible" },
    });
    expect(withOverflow).toContain("overflow: visible;");
    expect(withOverflow).not.toContain("overflow: hidden;");
  });
  it("is kept but not printed on list items, buttons, links and containers (no layout switch)", () => {
    for (const node of [
      { id: "li", tag: "li", text: "x", typography: { lineClamp: 2 } },
      { id: "b", tag: "button", text: "x", typography: { lineClamp: 2 } },
      { id: "a", tag: "a", text: "x", typography: { lineClamp: 2 } },
      { id: "d", tag: "div", typography: { lineClamp: 2 }, children: [] },
    ] satisfies EditorElementNode[])
      expect(sheet(node)).not.toContain("line-clamp");
  });
  it("an authored Default display other than block keeps the clamp inactive", () => {
    expect(
      sheet({
        id: "p",
        tag: "p",
        text: "x",
        typography: { lineClamp: 2 },
        display: { display: "inline-block" },
      }),
    ).not.toContain("line-clamp");
  });
  // Text elements take Hover and Active (a Focus rule on a paragraph is inactive), so Active plays
  // the brief's higher-ranked "Focus Flex" here; ancestor and compound guards are covered too.
  const active = (id: string, groups: StyleRule["groups"]): StyleRule => ({
    id,
    target: "element",
    condition: { self: ["active"] },
    groups,
  });
  /** The declarations of every rule whose selector contains `marker`. */
  const rulesWith = (css: string, marker: string) =>
    css
      .split("}")
      .filter((block) => block.includes(marker))
      .map((block) => block.trim());

  it("B.1: an authored Default display: block no longer replaces the clamp's -webkit-box (the clamp is printed last)", () => {
    const css = sheet({
      id: "p",
      tag: "p",
      text: "x",
      display: { display: "block" },
      typography: { lineClamp: 2 },
    });
    expect(css.lastIndexOf("display: -webkit-box")).toBeGreaterThan(
      css.lastIndexOf("display: block"),
    );
  });

  it("B-QA-02: Default Block, Hover clamp 2, Active inline-block — Hover alone clamps; the clamp stands aside while Active matches (no residual declarations)", () => {
    const node: EditorElementNode = {
      id: "p",
      tag: "p",
      text: "x",
      display: { display: "block" },
      styleRules: [
        hover("h", { typography: { lineClamp: 2 } }),
        active("f", { display: { display: "inline-block" } }),
      ],
    };
    for (const surface of ["design", "preview"] as const) {
      const css = compileDocumentSheet(page(node), surface);
      const clamp = rulesWith(css, "-webkit-line-clamp: 2");
      expect(clamp).toHaveLength(1);
      // Every clamp declaration (display, orientation, clamp, overflow) sits in one rule excluded while Focus matches.
      expect(clamp[0]).toMatch(/:where\(:not\(\*[^{]*active[^{]*\{/);
      expect(clamp[0]).toContain("overflow: hidden");
      expect(clamp[0]).toContain("-webkit-box-orient: vertical");
    }
    const exported = exportCss(page(node));
    expect(exported).toMatch(/:where\(:not\(\*:active\)\)/);
  });

  it("B-QA-02: a lower-ranked state display beats a clamp that authors no display — excluded; a clamp rule authoring block itself outranks it — not excluded", () => {
    const lower = sheet({
      id: "p",
      tag: "p",
      text: "x",
      styleRules: [
        hover("h", { display: { display: "inline" } }),
        active("f", { typography: { lineClamp: 3 } }),
      ],
    });
    expect(rulesWith(lower, "-webkit-line-clamp: 3")[0]).toContain(":not(");
    const own = sheet({
      id: "p",
      tag: "p",
      text: "x",
      styleRules: [
        hover("h", { display: { display: "inline" } }),
        active("f", {
          typography: { lineClamp: 3 },
          display: { display: "block" },
        }),
      ],
    });
    expect(rulesWith(own, "-webkit-line-clamp: 3")[0]).not.toContain(":not(");
  });

  it("B-QA-02: a Default clamp stands aside while a state's non-block display matches; display: none rules are guards too", () => {
    const css = sheet({
      id: "p",
      tag: "p",
      text: "x",
      typography: { lineClamp: 2 },
      styleRules: [hover("h", { display: { display: "inline-block" } })],
    });
    const clamp = rulesWith(css, "-webkit-line-clamp: 2");
    expect(clamp).toHaveLength(1);
    expect(clamp[0]).toContain(":where(:not(*");
    expect(clamp[0]).toContain("hover");
    // The base rule carries no clamp declaration at all.
    expect(rulesWith(css, "-webkit-box-orient")).toHaveLength(1);
  });

  it("B-QA-02: never overrides an authored non-block display in its own source; a state clamp needs a block Default when it authors no display", () => {
    expect(
      sheet({
        id: "p",
        tag: "p",
        text: "x",
        display: { display: "inline" },
        styleRules: [hover("h", { typography: { lineClamp: 2 } })],
      }),
    ).not.toContain("line-clamp");
    expect(
      sheet({
        id: "p",
        tag: "p",
        text: "x",
        styleRules: [
          hover("h", {
            typography: { lineClamp: 2 },
            display: { display: "inline-block" },
          }),
        ],
      }),
    ).not.toContain("line-clamp");
    // Default inline, the clamp's state authors block itself: it applies in that state.
    expect(
      sheet({
        id: "p",
        tag: "p",
        text: "x",
        display: { display: "inline" },
        styleRules: [
          hover("h", {
            typography: { lineClamp: 2 },
            display: { display: "block" },
          }),
        ],
      }),
    ).toContain("-webkit-line-clamp: 2");
  });

  it("B-QA-02: higher-ranked and lower-ranked (ancestor) guards; an unresolved ancestor guard prints nothing; selectors stay bounded (one :not per guard)", () => {
    const paragraph: EditorElementNode = {
      id: "p",
      tag: "p",
      text: "x",
      styleRules: [
        hover("h", { typography: { lineClamp: 2 } }),
        active("c", { display: { display: "inline-block" } }),
        {
          id: "a",
          target: "element",
          condition: {
            ancestor: { scope: { kind: "parent" }, atom: "focus-within" },
          },
          groups: { display: { display: "inline" } },
        },
        {
          id: "u",
          target: "element",
          condition: {
            ancestor: { scope: { kind: "component" }, atom: "hover" },
          },
          groups: { display: { display: "none" } },
        },
      ],
    };
    const nested = compileDocumentSheet(
      page({ id: "wrap", tag: "div", children: [paragraph] }),
      "preview",
    );
    const clamp = rulesWith(nested, "-webkit-line-clamp: 2")[0];
    expect(clamp.split(":where(:not(").length - 1).toBe(2);
    expect(clamp).toContain(":where(:not(*:active))");
    expect(clamp).toContain(":where(:not(.ly-n-wrap:focus-within *))");
  });
  describe("B1-QA-01: the clamp follows the WINNING display", () => {
    const parentState = (
      id: string,
      groups: StyleRule["groups"],
    ): StyleRule => ({
      id,
      target: "element",
      condition: {
        ancestor: { scope: { kind: "parent" }, atom: "hover" },
      },
      groups,
    });
    const nested = (paragraph: EditorElementNode) =>
      compileDocumentSheet(
        page({ id: "wrap", tag: "div", children: [paragraph] }),
        "preview",
      );

    it("Default Block, Hover clamp, a matching lower-ranked inline display, a higher-ranked Active Block: the clamp follows Active's Block (printed after it), never suppressed by the inline that doesn't win", () => {
      const css = nested({
        id: "p",
        tag: "p",
        text: "x",
        display: { display: "block" },
        styleRules: [
          hover("h", { typography: { lineClamp: 2 } }),
          parentState("x", { display: { display: "inline" } }),
          active("ac", { display: { display: "block" } }),
        ],
      });
      const clamps = rulesWith(css, "-webkit-line-clamp: 2");
      expect(clamps).toHaveLength(2);
      // Default's Block carries the clamp only while neither display rule above it matches.
      expect(clamps[0]).toContain(":where(*:hover)");
      expect(clamps[0]).toContain(":where(:not(.ly-n-wrap:hover *))");
      expect(clamps[0]).toContain(":where(:not(*:active))");
      // Active's Block carries it whenever Active and Hover match — the inline below it can't win then.
      expect(clamps[1]).toMatch(/:where\(\*:active\):where\(\*:hover\) \{/);
      expect(clamps[1]).not.toContain(":not(");
      expect(css.indexOf(".ly-n-p:where(:active) {")).toBeLessThan(
        css.indexOf(":where(*:active):where(*:hover)"),
      );
    });

    it("Default Inline-block, Hover clamp, Active Block: the clamp applies only while Active's Block wins", () => {
      const css = sheet({
        id: "p",
        tag: "p",
        text: "x",
        display: { display: "inline-block" },
        styleRules: [
          hover("h", { typography: { lineClamp: 2 } }),
          active("ac", { display: { display: "block" } }),
        ],
      });
      const clamps = rulesWith(css, "-webkit-line-clamp");
      expect(clamps).toHaveLength(1);
      expect(clamps[0]).toMatch(/:where\(\*:active\):where\(\*:hover\) \{/);
    });

    it("a clamp state that authors a non-block display still clamps when a higher-ranked Block wins; never when its own display wins", () => {
      const css = sheet({
        id: "p",
        tag: "p",
        text: "x",
        styleRules: [
          hover("h", {
            typography: { lineClamp: 3 },
            display: { display: "inline-block" },
          }),
          active("ac", { display: { display: "block" } }),
        ],
      });
      const clamps = rulesWith(css, "-webkit-line-clamp: 3");
      expect(clamps).toHaveLength(1);
      expect(clamps[0]).toMatch(/:where\(\*:active\):where\(\*:hover\) \{/);
    });

    it("overlapping clamps: the higher-ranked source's value wins where both match; the plain case keeps its inline form", () => {
      const css = sheet({
        id: "p",
        tag: "p",
        text: "x",
        typography: { lineClamp: 5 },
        styleRules: [
          hover("h", { typography: { lineClamp: 2 } }),
          active("ac", { typography: { lineClamp: 4 } }),
        ],
      });
      expect(css.indexOf("-webkit-line-clamp: 5")).toBeLessThan(
        css.indexOf("-webkit-line-clamp: 2"),
      );
      expect(css.indexOf("-webkit-line-clamp: 2")).toBeLessThan(
        css.indexOf("-webkit-line-clamp: 4"),
      );
      expect(css).not.toContain(":not(");
      expect(css).toMatch(
        /\.ly-n-p:where\(:active\) \{[^}]*-webkit-line-clamp: 4;/,
      );
    });

    it("removing a clamp (resetting its authored value — the model has no 'none') removes every clamp declaration; another source's clamp then applies alone", () => {
      const base: EditorElementNode = {
        id: "p",
        tag: "p",
        text: "x",
        styleRules: [
          hover("h", { typography: { lineClamp: 2 } }),
          active("ac", { display: { display: "inline" } }),
        ],
      };
      expect(sheet(base)).toContain("-webkit-line-clamp: 2");
      expect(sheet({ ...base, styleRules: [base.styleRules![1]] })).not.toMatch(
        /line-clamp|-webkit-box|overflow: hidden/,
      );
    });

    it("bounded: carriers × clamp sources rules, one :not() per display rule above the carrier", () => {
      const styleRules: StyleRule[] = [
        hover("h", { typography: { lineClamp: 2 } }),
        active("ac", {
          display: { display: "block" },
          typography: { lineClamp: 3 },
        }),
        parentState("x", { display: { display: "none" } }),
      ];
      const css = nested({ id: "p", tag: "p", text: "x", styleRules });
      const clampRules = rulesWith(css, "-webkit-line-clamp");
      // Carriers: Default, Active. Sources: Hover, Active. Default×Active is impossible (Active is its guard).
      expect(clampRules).toHaveLength(3);
      for (const rule of clampRules)
        expect(rule.split(":not(").length - 1).toBeLessThanOrEqual(2);
    });
  });
});

describe("OD-3 container typography inheritance bridge", () => {
  const card = (extra: Partial<EditorElementNode> = {}): EditorElementNode => ({
    id: "card",
    tag: "div",
    typography: {
      color: "#ffffff",
      fontFamily: "Georgia, serif",
      fontSize: { value: 30, unit: "px" },
      fontWeight: 700,
      lineHeight: { value: 1.8, unit: "unitless" },
    },
    children: [
      { id: "h", tag: "h2", text: "Title" },
      { id: "p", tag: "p", text: "Body" },
    ],
    ...extra,
  });

  it("prints the container's own typography and one bridge rule: inherit for the bridge fields only (never size or weight)", () => {
    const css = compileDocumentSheet(page(card()), "design");
    expect(css).toMatch(
      /\.ly-n-card \{[^}]*font-size: 30px;[^}]*color: #ffffff;/,
    );
    const bridge =
      /:where\(\.ly-n-card \*\):not\(\.ly-bridge-none\) \{([^}]*)\}/.exec(css);
    expect(bridge?.[1]).toContain("color: inherit;");
    expect(bridge?.[1]).toContain("font-family: inherit;");
    expect(bridge?.[1]).toContain("line-height: inherit;");
    expect(bridge?.[1]).not.toMatch(/font-size|font-weight/);
  });

  it("sits after every default presentation and before every authored rule, in Design and in Export", () => {
    const document = page(
      card({
        children: [
          { id: "p", tag: "p", text: "Body", typography: { color: "#00ff00" } },
        ],
      }),
    );
    const design = compileDocumentSheet(document, "design");
    expect(design.indexOf(":where(.ly-n-p)")).toBeLessThan(
      design.indexOf(":where(.ly-n-card *)"),
    );
    expect(design.indexOf(":where(.ly-n-card *)")).toBeLessThan(
      design.indexOf(".ly-n-p {"),
    );
    const css = exportCss(document);
    expect(css.indexOf(".ly-paragraph {")).toBeLessThan(
      css.indexOf(" *):not(.ly-bridge-none"),
    );
    expect(css.indexOf(" *):not(.ly-bridge-none")).toBeLessThan(
      css.lastIndexOf("color: #00ff00"),
    );
  });

  it("conditional container typography bridges only under its condition (Design: forced state; Preview/Export: the real one)", () => {
    const document = page(
      card({
        typography: undefined,
        styleRules: [hover("ch", { typography: { color: "#ffcc00" } })],
      }),
    );
    expect(compileDocumentSheet(document, "design")).toContain(
      ':where(.ly-n-card:where([data-ly-force~="hover"]) *):not(',
    );
    expect(compileDocumentSheet(document, "preview")).toMatch(
      /:where\(\.ly-n-card:where\(:is\(:hover[^)]*\)\) \*\):not\(|:where\(\.ly-n-card:where\(:hover\) \*\):not\(/,
    );
    expect(exportCss(document)).toContain(
      ":where(:hover) *):not(.ly-bridge-none",
    );
  });

  it("no bridge from text elements, pseudo-element rules, inactive rules, or containers authoring only size/weight", () => {
    const css = compileDocumentSheet(
      page(
        { id: "p", tag: "p", text: "x", typography: { color: "#111111" } },
        card({
          typography: { fontSize: { value: 30, unit: "px" }, fontWeight: 700 },
          styleRules: [
            {
              id: "b",
              target: "before",
              condition: { self: ["hover"] },
              groups: { typography: { color: "#ff0000" } },
            },
          ],
        }),
      ),
      "design",
    );
    expect(css).not.toContain("ly-bridge-none");
  });

  it("an edit of the container's typography recompiles only the container (descendants inherit in the browser cascade)", () => {
    const document = page(card());
    const compiler = new DocumentStyleCompiler("design");
    compiler.update(document);
    const next = page(card({ typography: { color: "#000000" } }));
    compiler.update({
      ...next,
      children: [
        { ...next.children![0], children: document.children![0].children },
      ],
    });
    expect(compiler.lastStats.compiled).toBe(1);
    expect(compiler.lastStats.changed).toBe(1);
  });
});
