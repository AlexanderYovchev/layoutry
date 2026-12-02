// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  compileDocumentSheet,
  DocumentStyleCompiler,
} from "@/features/canvas/styling/documentStyleCompiler";
import { typographyExtensionDeclarations } from "@/features/canvas/styling/typographyDeclarations";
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
const decls = (
  typography: TypographySettings,
  lineClamp = true,
  authoredOverflow = false,
) =>
  typographyExtensionDeclarations(typography, {
    lineClamp,
    authoredOverflow,
  }).map(([property, value]) => `${property}: ${value}`);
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

  it("line clamp: the -webkit- sequence first; an overflow the same rule authors is left to it", () => {
    expect(decls({ lineClamp: 3 })).toEqual([
      "display: -webkit-box",
      "-webkit-box-orient: vertical",
      "-webkit-line-clamp: 3",
      "overflow: hidden",
    ]);
    expect(decls({ lineClamp: 3 }, true, true)).not.toContain(
      "overflow: hidden",
    );
    expect(decls({ lineClamp: 3 }, false)).toEqual([]);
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
  it("a Default clamp stays active while a state authors a display (that state's display wins while it matches)", () => {
    const css = sheet({
      id: "p",
      tag: "p",
      text: "x",
      typography: { lineClamp: 2 },
      styleRules: [hover("h", { display: { display: "none" } })],
    });
    expect(css).toContain("-webkit-line-clamp: 2");
    expect(css.indexOf("display: none")).toBeGreaterThan(
      css.indexOf("display: -webkit-box"),
    );
  });
  it("a state clamp is inactive when Default or any state authors a display (its generated display would override it)", () => {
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
          hover("h", { typography: { lineClamp: 2 } }),
          {
            id: "f",
            target: "element",
            condition: { self: ["focus"] },
            groups: { display: { display: "inline-block" } },
          },
        ],
      }),
    ).not.toContain("line-clamp");
    expect(
      sheet({
        id: "p",
        tag: "p",
        text: "x",
        styleRules: [hover("h", { typography: { lineClamp: 2 } })],
      }),
    ).toContain("-webkit-line-clamp: 2");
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
      /:where\(\.ly-n-card \*\):not\(\.ly-bridge-none, button, input, select, textarea, option\) \{([^}]*)\}/.exec(
        css,
      );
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
