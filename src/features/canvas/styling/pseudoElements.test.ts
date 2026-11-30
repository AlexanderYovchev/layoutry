import { describe, expect, it } from "vitest";
import { escapeCssString } from "@/features/canvas/styling/cssEscape";
import { compileDocumentSheet } from "@/features/canvas/styling/documentStyleCompiler";
import { contentValue } from "@/features/canvas/styling/groupDeclarations";
import type { EditorElementNode } from "@/features/editor/types/document";
import type {
  PseudoContent,
  StyleRule,
} from "@/features/editor/types/styleRules";
import { exportHtmlCss } from "@/features/export/utils/exportHtmlCss";

/*
 * BC-17.6 — pseudo-elements in the shared compiler (native selectors,
 * states on the originating element, content, the drop cap and its
 * paragraph containment) and the escaping fuzz (Report 1 §11): every
 * printed string is ONE CSS string token that decodes back to the input,
 * and nothing can close the <style> element, in Design and in the export.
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

describe("pseudo-element selectors (native, on the originating element)", () => {
  it("prints all eight targets with their native pseudo-element; states and ancestors sit on the originating element", () => {
    const document = page(
      {
        id: "b",
        tag: "button",
        text: "Go",
        styleRules: [
          rule("b1", "before", {}, {}, { kind: "empty" }),
          rule(
            "b2",
            "after",
            { self: ["hover"] },
            { transform: { translateX: 4 } },
            { kind: "parts", parts: [{ kind: "glyph", glyph: "arrow-right" }] },
          ),
        ],
      },
      {
        id: "i",
        tag: "input",
        inputType: "text",
        placeholder: "Name",
        styleRules: [
          rule(
            "i1",
            "placeholder",
            { self: ["focus"] },
            { typography: { color: "#64748b" } },
          ),
        ],
      },
      {
        id: "u",
        tag: "ul",
        children: [
          {
            id: "li",
            tag: "li",
            text: "One",
            styleRules: [
              rule("l1", "marker", {}, { typography: { color: "#dc2626" } }),
            ],
          },
        ],
      },
      {
        id: "p",
        tag: "p",
        text: "Para",
        styleRules: [
          rule("p1", "selection", {}, { background: { color: "#fef08a" } }),
          rule("p2", "first-line", {}, { typography: { fontWeight: 700 } }),
          rule("p3", "first-letter", {}, { typography: { color: "#1d4ed8" } }),
        ],
      },
      {
        id: "d",
        tag: "dialog",
        styleRules: [rule("d1", "backdrop", {}, { filters: { opacity: 50 } })],
      },
      {
        id: "card",
        tag: "div",
        component: "card",
        children: [
          {
            id: "k",
            tag: "p",
            text: "Child",
            styleRules: [
              rule(
                "k1",
                "before",
                { ancestor: { scope: { kind: "component" }, atom: "hover" } },
                {},
                { kind: "parts", parts: [{ kind: "glyph", glyph: "star" }] },
              ),
            ],
          },
        ],
      },
    );
    const preview = compileDocumentSheet(document, "preview");
    expect(preview).toMatch(/\.ly-n-b::before\s*\{[^}]*content: ""/);
    expect(preview).toMatch(
      /\.ly-n-b:where\(:hover\)::after\s*\{[^}]*content: "→"/,
    );
    expect(preview).toMatch(/\.ly-n-i:where\(:focus\)::placeholder/);
    expect(preview).toMatch(/\.ly-n-li::marker/);
    expect(preview).toMatch(/\.ly-n-p::selection/);
    expect(preview).toMatch(/\.ly-n-p::first-line/);
    expect(preview).toMatch(/\.ly-n-p::first-letter/);
    expect(preview).toMatch(/\.ly-n-d::backdrop/);
    expect(preview).toMatch(
      /\.ly-n-card:hover \*\)?::before|\.ly-n-k:where\(\.ly-n-card:hover \*\)::before/,
    );
    // Design forces the state through the editor attribute; Preview never sees it.
    expect(compileDocumentSheet(document, "design")).toContain(
      '[data-ly-force~="hover"]',
    );
    expect(preview).not.toContain("data-ly-force");
  });

  it("a first-line rule on a Flexbox container is kept but not printed (inactive context)", () => {
    const flex: EditorElementNode = {
      id: "f",
      tag: "div",
      flowLayout: {
        display: "flex",
        flex: {
          direction: "row",
          wrap: "nowrap",
          justifyContent: "start",
          alignItems: "stretch",
          rowGap: 0,
          columnGap: 0,
        },
      },
      styleRules: [
        rule("f1", "first-line", {}, { typography: { color: "#ff0000" } }),
      ],
    };
    expect(compileDocumentSheet(page(flex), "preview")).not.toContain(
      "::first-line",
    );
  });
});

describe("generated content printing", () => {
  const context = {
    parentLayoutMode: "flow" as const,
    isPreview: true,
    counterIdentifiers: new Map([["counter-steps", "c-steps"]]),
  };
  it("text, glyphs, counter() and counters() with separator and style; empty is an empty string", () => {
    expect(contentValue({ kind: "empty" }, context)).toBe('""');
    expect(
      contentValue(
        {
          kind: "parts",
          parts: [
            { kind: "text", text: "Step " },
            {
              kind: "counter",
              counter: steps,
              style: { kind: "predefined", style: "decimal-leading-zero" },
            },
          ],
        },
        context,
      ),
    ).toBe('"Step " counter(c-steps, decimal-leading-zero)');
    expect(
      contentValue(
        {
          kind: "parts",
          parts: [
            {
              kind: "counters",
              counter: steps,
              separator: ".",
              style: { kind: "predefined", style: "decimal" },
            },
            { kind: "text", text: " " },
          ],
        },
        context,
      ),
    ).toBe('counters(c-steps, ".", decimal) " "');
  });

  it("the alternative-text syntax is emitted only for decorative glyphs (Report 1 §10.2)", () => {
    expect(
      contentValue(
        {
          kind: "parts",
          parts: [{ kind: "glyph", glyph: "check" }],
          altText: "",
        },
        context,
      ),
    ).toBe('"✓" / ""');
    expect(
      contentValue(
        { kind: "parts", parts: [{ kind: "text", text: "New" }], altText: "x" },
        context,
      ),
    ).toBe('"New"');
  });
});

describe("drop cap and containment (Report 1 §5.6, §10.3)", () => {
  it("a floated ::first-letter prints its float, and the paragraph becomes a flow-root", () => {
    const sheet = compileDocumentSheet(
      page({
        id: "p",
        tag: "p",
        text: "Once",
        styleRules: [
          rule(
            "p1",
            "first-letter",
            {},
            {
              display: { float: "inline-start" },
              typography: { fontSize: { value: 48, unit: "px" } },
            },
          ),
        ],
      }),
      "preview",
    );
    expect(sheet).toMatch(
      /\.ly-n-p::first-letter\s*\{[^}]*float: inline-start/,
    );
    expect(sheet).toMatch(/\.ly-n-p\s*\{[^}]*display: flow-root/);
  });

  it("initial-letter prints the standard and -webkit- forms; no containment for it; none for an inline-block paragraph", () => {
    const sheet = compileDocumentSheet(
      page({
        id: "p",
        tag: "p",
        text: "Once",
        styleRules: [
          rule(
            "p1",
            "first-letter",
            {},
            { typography: { initialLetter: { lines: 3, sink: 2 } } },
          ),
        ],
      }),
      "preview",
    );
    expect(sheet).toContain("initial-letter: 3 2");
    expect(sheet).toContain("-webkit-initial-letter: 3 2");
    expect(sheet).not.toContain("flow-root");
    const inlineBlock = compileDocumentSheet(
      page({
        id: "q",
        tag: "p",
        text: "Once",
        display: { display: "inline-block" },
        styleRules: [
          rule("q1", "first-letter", {}, { display: { float: "left" } }),
        ],
      }),
      "preview",
    );
    expect(inlineBlock).not.toContain("flow-root");
  });
});

/** Decodes one CSS string token (CSS Syntax §4.3.5) — the reference the fuzz compares against. */
function decodeCssString(token: string): string {
  expect(token.startsWith('"') && token.endsWith('"')).toBe(true);
  const body = token.slice(1, -1);
  let out = "";
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index];
    if (char !== "\\") {
      out += char;
      continue;
    }
    const hex = /^[0-9a-fA-F]{1,6} ?/.exec(body.slice(index + 1));
    if (hex) {
      out += String.fromCodePoint(Number.parseInt(hex[0].trim(), 16));
      index += hex[0].length;
    } else {
      out += body[index + 1];
      index += 1;
    }
  }
  return out;
}

/** One CSS string token: quotes only at the ends, no raw newline / CR / LS / PS / control character inside. */
const LINE_SEPARATORS = String.fromCharCode(0x2028, 0x2029);
const ONE_STRING_TOKEN = new RegExp(
  '^"(?:[^"\\\\\\x00-\\x1f\\x7f' +
    LINE_SEPARATORS +
    ']|\\\\[0-9a-fA-F]{1,6} ?|\\\\[^0-9a-fA-F\\n\\r\\f])*"$',
  "u",
);

describe("escaping fuzz (no breakout)", () => {
  const nasty = [
    `"`,
    `'`,
    `\\`,
    `a"b'c\\d`,
    "line\nbreak",
    "carriage\rreturn",
    "tab\tand\u0000nul\u001fend\u007f",
    "line\u2028separator\u2029paragraph",
    "</style><script>alert(1)</script>",
    "</STYLE >",
    "a; color: red; }",
    "} body { background: url(https://evil.example) } .x {",
    "@import url(evil.css);",
    "<img src=x onerror=alert(1)>",
    "/* comment */",
    "emoji 🎉 and ünïcödé",
    "lone \ud800 surrogate",
    "\udfff",
  ];

  it("escapeCssString yields one string token that decodes to the input (lone surrogates become U+FFFD)", () => {
    for (const text of nasty) {
      const token = escapeCssString(text);
      expect(token, JSON.stringify(text)).toMatch(ONE_STRING_TOKEN);
      expect(token.toLowerCase()).not.toContain("</style");
      const expected = text.replace(
        /[\ud800-\udfff]/g,
        (char, offset: number, whole: string) => {
          const code = char.charCodeAt(0);
          const next = whole.charCodeAt(offset + 1);
          const prev = whole.charCodeAt(offset - 1);
          if (code < 0xdc00 && next >= 0xdc00 && next <= 0xdfff) return char;
          if (code >= 0xdc00 && prev >= 0xd800 && prev < 0xdc00) return char;
          return "�";
        },
      );
      expect(decodeCssString(token)).toBe(expected);
    }
  });

  it("text parts, separators and alternative text can't break out of the Design sheet or the exported page", () => {
    const parts: PseudoContent = {
      kind: "parts",
      parts: nasty
        .flatMap((text, index) => [
          { kind: "text" as const, text: text || "x" },
          ...(index % 3 === 0
            ? [
                {
                  kind: "counters" as const,
                  counter: steps,
                  separator: text,
                  style: {
                    kind: "predefined" as const,
                    style: "decimal" as const,
                  },
                },
              ]
            : []),
          { kind: "glyph" as const, glyph: "check" as const },
        ])
        .slice(0, 16),
      altText: "</style>alt",
    };
    const document = page({
      id: "h",
      tag: "h2",
      text: "Title",
      counters: { increment: [{ counter: steps }] },
      styleRules: [rule("h1", "before", {}, {}, parts)],
    });
    const design = compileDocumentSheet(document, "design");
    const exported = exportHtmlCss(document, { mode: "standalone" })
      .files.map((file) => file.content)
      .join("\n");
    for (const text of [design, exported]) {
      expect(
        text.toLowerCase().match(/<\/style/g)?.length ?? 0,
      ).toBeLessThanOrEqual(text === exported ? 1 : 0);
      expect(text).not.toContain("<script>alert");
      expect(text).not.toContain("https://evil.example) }");
    }
    // The content declaration is one value of string tokens, counters() and the alt part.
    const declaration = /content: (.*?);\n/.exec(design)?.[1] ?? "";
    expect(declaration.length).toBeGreaterThan(0);
    const tokens =
      declaration.match(
        /"(?:[^"\\]|\\.)*"|counters\(c-[a-z0-9-]+, "(?:[^"\\]|\\.)*", decimal\)|\//g,
      ) ?? [];
    expect(tokens.join(" ")).toBe(declaration);
  });
});
