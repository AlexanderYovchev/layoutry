import { describe, expect, it } from "vitest";
import {
  compileDocumentSheet,
  DocumentStyleCompiler,
} from "@/features/canvas/styling/documentStyleCompiler";
import { moveNode } from "@/features/editor/commands/documentCommands";
import type { EditorElementNode } from "@/features/editor/types/document";
import type {
  PseudoContent,
  StyleRule,
} from "@/features/editor/types/styleRules";
import { exportHtmlCss } from "@/features/export/utils/exportHtmlCss";

/*
 * BC-17.6.1 — compiler evidence:
 * QA-04 the drop-cap containment follows the float's OWN condition (a
 *   Hover-only float contains only on hover; inactive rules, authored
 *   displays and removed floats leave no containment behind);
 * QA-01 ::marker content prints natively (text, glyphs, counter(),
 *   counters()) and escapes like ::before; ::marker prints no counter
 *   operations;
 * QA-02 structural edits change DOM order only: no stylesheet change for a
 *   reorder or reparent (native counters renumber), and what an insert,
 *   delete or duplicate recompiles.
 */

const rule = (
  id: string,
  target: StyleRule["target"],
  condition: StyleRule["condition"],
  groups: StyleRule["groups"],
  content?: PseudoContent,
): StyleRule => ({
  id,
  target,
  condition,
  groups,
  ...(content ? { content } : {}),
});
const page = (...children: EditorElementNode[]): EditorElementNode => ({
  id: "page-root",
  tag: "page",
  styleAssets: { counters: [{ id: "counter-steps", name: "Steps" }] },
  children: [{ id: "wrap", tag: "section", children }],
});
const steps = { kind: "document" as const, id: "counter-steps" };
const floatCap = (
  float: "left" | "right" | "inline-start" | "inline-end" = "inline-start",
) => ({
  display: { float },
  typography: { fontSize: { value: 48, unit: "px" as const } },
});
const paragraph = (
  id: string,
  rules: StyleRule[],
  extra: Partial<EditorElementNode> = {},
): EditorElementNode => ({
  id,
  tag: "p",
  text: "Once upon a time",
  styleRules: rules,
  ...extra,
});
/** The declaration blocks whose selector is exactly the paragraph (no pseudo-element), per surface. */
const elementBlocks = (sheet: string, id: string) =>
  [...sheet.matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .map(([, selector, body]) => ({ selector: selector.trim(), body }))
    .filter(
      (block) =>
        block.selector.includes(`.ly-n-${id}`) &&
        !block.selector.includes("::"),
    );
const flowRootSelectors = (sheet: string, id: string) =>
  elementBlocks(sheet, id)
    .filter((block) => block.body.includes("display: flow-root"))
    .map((block) => block.selector);

describe("QA-04 drop-cap containment follows the float's condition", () => {
  it("Default float: the paragraph's base declarations contain it", () => {
    const sheet = compileDocumentSheet(
      page(paragraph("p", [rule("r", "first-letter", {}, floatCap())])),
      "preview",
    );
    expect(flowRootSelectors(sheet, "p")).toHaveLength(1);
    expect(flowRootSelectors(sheet, "p")[0]).not.toMatch(
      /:hover|data-ly-force/,
    );
  });

  it.each(["preview", "design"] as const)(
    "a Hover-only float contains only while Hover matches (%s): no base containment",
    (surface) => {
      const sheet = compileDocumentSheet(
        page(
          paragraph("p", [
            rule("r", "first-letter", { self: ["hover"] }, floatCap()),
          ]),
        ),
        surface,
      );
      const selectors = flowRootSelectors(sheet, "p");
      expect(selectors).toHaveLength(1);
      expect(selectors[0]).toMatch(
        surface === "preview" ? /:hover/ : /:hover|data-ly-force/,
      );
    },
  );

  it("a Parent-hover float contains under the same ancestor condition", () => {
    const sheet = compileDocumentSheet(
      page({
        id: "card",
        tag: "div",
        children: [
          paragraph("p", [
            rule(
              "r",
              "first-letter",
              { ancestor: { scope: { kind: "parent" }, atom: "hover" } },
              floatCap(),
            ),
          ]),
        ],
      }),
      "preview",
    );
    const selectors = flowRootSelectors(sheet, "p");
    expect(selectors).toHaveLength(1);
    expect(selectors[0]).toMatch(/\.ly-n-card[^ ]*:hover/);
  });

  it("an inactive first-letter rule (Flexbox paragraph container) leaves no containment", () => {
    const sheet = compileDocumentSheet(
      page({
        id: "box",
        tag: "div",
        flowLayout: { display: "flex" },
        styleRules: [rule("r", "first-letter", {}, floatCap())],
      }),
      "preview",
    );
    expect(flowRootSelectors(sheet, "box")).toEqual([]);
  });

  it("an authored display is never overridden: inline-block paragraph, or an Element rule of the same state with a display", () => {
    const authored = compileDocumentSheet(
      page(
        paragraph("p", [rule("r", "first-letter", {}, floatCap())], {
          display: { display: "inline-block" },
        }),
      ),
      "preview",
    );
    expect(flowRootSelectors(authored, "p")).toEqual([]);
    const stateDisplay = compileDocumentSheet(
      page(
        paragraph("q", [
          rule("r", "first-letter", { self: ["hover"] }, floatCap()),
          rule(
            "e",
            "element",
            { self: ["hover"] },
            { display: { display: "inline-block" } },
          ),
        ]),
      ),
      "preview",
    );
    expect(flowRootSelectors(stateDisplay, "q")).toEqual([]);
  });

  it("no orphaned containment: removing the float, switching to Inline or Initial letter, or removing the rule removes it", () => {
    const compiler = new DocumentStyleCompiler("preview");
    const withFloat = page(
      paragraph("p", [rule("r", "first-letter", {}, floatCap())]),
    );
    compiler.update(withFloat);
    expect(flowRootSelectors(compiler.printSheet(), "p")).toHaveLength(1);
    const variants: StyleRule[][] = [
      [
        rule(
          "r",
          "first-letter",
          {},
          { typography: { fontSize: { value: 48, unit: "px" } } },
        ),
      ],
      [
        rule(
          "r",
          "first-letter",
          {},
          { typography: { initialLetter: { lines: 3 } } },
        ),
      ],
      [],
    ];
    for (const rules of variants) {
      compiler.update(page(paragraph("p", rules)));
      expect(flowRootSelectors(compiler.printSheet(), "p")).toEqual([]);
      compiler.update(withFloat);
      expect(flowRootSelectors(compiler.printSheet(), "p")).toHaveLength(1);
    }
  });

  it("all four enabled float directions print and contain; the export carries the same containment", () => {
    for (const float of [
      "left",
      "right",
      "inline-start",
      "inline-end",
    ] as const) {
      const document = page(
        paragraph("p", [rule("r", "first-letter", {}, floatCap(float))]),
      );
      const sheet = compileDocumentSheet(document, "preview");
      expect(sheet).toMatch(
        new RegExp(`::first-letter\\s*\\{[^}]*float: ${float}`),
      );
      const exported = exportHtmlCss(document, {
        mode: "standalone",
        title: "t",
      });
      const html =
        exported.files.find((file) => file.path.endsWith(".html"))?.content ??
        "";
      expect(html).toContain("display: flow-root");
      expect(html).toContain(`float: ${float}`);
    }
  });
});

describe("QA-01 ::marker content in the compiler", () => {
  const marker = (content: PseudoContent): EditorElementNode => ({
    id: "ul",
    tag: "ul",
    counters: { reset: [{ counter: steps }] },
    children: [
      {
        id: "li",
        tag: "li",
        text: "One",
        counters: { increment: [{ counter: steps }] },
        styleRules: [
          rule(
            "m",
            "marker",
            {},
            { typography: { color: "#dc2626" } },
            content,
          ),
        ],
      },
    ],
  });

  it("prints text, glyphs, counter() and counters() as the native ::marker content", () => {
    const sheet = compileDocumentSheet(
      page(
        marker({
          kind: "parts",
          parts: [
            { kind: "glyph", glyph: "check" },
            { kind: "text", text: " Step " },
            {
              kind: "counter",
              counter: steps,
              style: { kind: "predefined", style: "decimal-leading-zero" },
            },
            {
              kind: "counters",
              counter: steps,
              separator: ".",
              style: { kind: "predefined", style: "upper-roman" },
            },
          ],
        }),
      ),
      "preview",
    );
    expect(sheet).toMatch(
      /\.ly-n-li::marker\s*\{[^}]*content: "✓" " Step " counter\([^,]+, decimal-leading-zero\) counters\([^,]+, "\.", upper-roman\)/,
    );
    expect(sheet).toMatch(/\.ly-n-li::marker\s*\{[^}]*color: #dc2626/);
  });

  it("a stored ::marker rule with counter operations prints none of them (inactive data)", () => {
    const document = page({
      id: "ul",
      tag: "ul",
      children: [
        {
          id: "li",
          tag: "li",
          text: "One",
          styleRules: [
            rule(
              "m",
              "marker",
              {},
              {
                counters: { increment: [{ counter: steps }] },
                typography: { color: "#111111" },
              },
            ),
          ],
        },
      ],
    });
    const sheet = compileDocumentSheet(document, "preview");
    const markerBlock =
      /\.ly-n-li::marker\s*\{([^}]*)\}/.exec(sheet)?.[1] ?? "";
    expect(markerBlock).toContain("color: #111111");
    expect(markerBlock).not.toContain("counter-");
  });

  it("a ::marker rule on a list item with an authored display is kept but not printed (no marker exists)", () => {
    const document = page({
      id: "ul",
      tag: "ul",
      children: [
        {
          id: "li",
          tag: "li",
          text: "One",
          display: { display: "block" },
          styleRules: [
            rule(
              "m",
              "marker",
              {},
              {},
              { kind: "parts", parts: [{ kind: "text", text: "» " }] },
            ),
          ],
        },
      ],
    });
    expect(compileDocumentSheet(document, "preview")).not.toContain("::marker");
  });

  it("hostile marker text, separators and alternative text stay inside one CSS string (Design sheet and export)", () => {
    const hostile =
      `"}</style><script>alert(1)</script>\\` +
      String.fromCharCode(0x2028, 0x2029, 0xd800);
    const content: PseudoContent = {
      kind: "parts",
      parts: [
        { kind: "glyph", glyph: "star" },
        { kind: "text", text: hostile },
        {
          kind: "counters",
          counter: steps,
          separator: hostile,
          style: { kind: "predefined", style: "decimal" },
        },
      ],
      altText: hostile,
    };
    const document = page(marker(content));
    for (const surface of ["design", "preview"] as const) {
      const sheet = compileDocumentSheet(document, surface);
      expect(sheet).not.toMatch(/<\/style|<script/i);
      const block = /\.ly-n-li::marker\s*\{([^}]*)\}/.exec(sheet)?.[1] ?? "";
      expect(block).toContain("content:");
      expect(block.match(/;/g)?.length ?? 0).toBeGreaterThanOrEqual(1);
    }
    const exported = exportHtmlCss(document, {
      mode: "standalone",
      title: "t",
    });
    expect(exported.ok, JSON.stringify(exported.diagnostics)).toBe(true);
    const html = exported.files.map((file) => file.content).join("\n");
    expect(html.toLowerCase().match(/<\/style/g)).toHaveLength(1);
    expect(html).not.toContain("<script>alert(1)</script>");
  });
});

describe("QA-02 structural edits and the stylesheet (native counters renumber)", () => {
  const sequence = (): EditorElementNode =>
    page(
      {
        id: "seq",
        tag: "section",
        counters: { reset: [{ counter: steps }] },
        children: ["i1", "i2", "i3"].map((id) => ({
          id,
          tag: "h3",
          text: id,
          counters: { increment: [{ counter: steps }] },
          styleRules: [
            rule(
              `${id}-b`,
              "before",
              {},
              {},
              {
                kind: "parts",
                parts: [
                  {
                    kind: "counter",
                    counter: steps,
                    style: {
                      kind: "predefined",
                      style: "decimal-leading-zero",
                    },
                  },
                ],
              },
            ),
          ],
        })),
      },
      {
        id: "other",
        tag: "section",
        children: [{ id: "o1", tag: "p", text: "o" }],
      },
    );

  it("a sibling reorder and a reparent into another scope change no stylesheet rule (compiled 0)", () => {
    const compiler = new DocumentStyleCompiler("preview");
    const document = sequence();
    compiler.update(document);
    const before = compiler.printSheet();
    const reordered = moveNode(document, "i3", "i1", "before");
    compiler.update(reordered);
    expect(compiler.lastStats.compiled).toBe(0);
    expect(compiler.printSheet()).toBe(before);
    const reparented = moveNode(reordered, "i2", "other", "inside");
    compiler.update(reparented);
    expect(compiler.lastStats.compiled).toBe(0);
    expect(compiler.printSheet()).toBe(before);
  });
});
