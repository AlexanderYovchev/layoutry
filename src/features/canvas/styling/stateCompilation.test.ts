import { describe, expect, it } from "vitest";
import { forcedStateTargets } from "@/features/canvas/hooks/useForcedStateSimulation";
import {
  compileDocumentSheet,
  DocumentStyleCompiler,
} from "@/features/canvas/styling/documentStyleCompiler";
import { orderedRules } from "@/features/canvas/styling/compileNodeStyle";
import { atomSelector } from "@/features/canvas/styling/stateSelectors";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { StateAtom, StyleRule } from "@/features/editor/types/styleRules";
import { exportHtmlCss } from "@/features/export/utils/exportHtmlCss";

/*
 * BC-17.5 — the compiler side of state styling: the atom → selector table
 * on each surface, Design-only forced selectors, compound ordering,
 * ancestor selectors and their invalidation (incremental = full rebuild
 * after reparenting), and no editor simulation in Preview or Export.
 */

const rule = (
  id: string,
  condition: StyleRule["condition"],
  color: string,
): StyleRule => ({
  id,
  target: "element",
  condition,
  groups: { background: { color } },
});
const element = { tag: "button", customProgress: false };

describe("atom → selector table (Report 1 §6.10)", () => {
  const ENABLED: StateAtom[] = [
    "hover",
    "focus",
    "focus-visible",
    "focus-within",
    "active",
    "checked",
    "indeterminate",
    "invalid",
    "required",
    "read-only",
    "placeholder-shown",
    "disabled",
    "current",
  ];
  it("Preview and Export use the real selector of every enabled atom", () => {
    expect(
      Object.fromEntries(
        ENABLED.map((atom) => [atom, atomSelector(atom, "preview", element)]),
      ),
    ).toEqual({
      hover: ":hover",
      focus: ":focus",
      "focus-visible": ":focus-visible",
      "focus-within": ":focus-within",
      active: ":active",
      checked: ":checked",
      indeterminate: ":indeterminate",
      invalid: ":invalid",
      required: ":required",
      "read-only": ":read-only",
      "placeholder-shown": ":placeholder-shown",
      disabled: ':is(:disabled, [aria-disabled="true"])',
      current: '[aria-current]:not([aria-current="false"])',
    });
    for (const atom of ENABLED)
      expect(atomSelector(atom, "export", element)).toBe(
        atomSelector(atom, "preview", element),
      );
  });

  it("Design: interaction atoms are forced-only (real hover never applies); document-attribute atoms are truthful or forced", () => {
    expect(atomSelector("hover", "design", element)).toBe(
      '[data-ly-force~="hover"]',
    );
    expect(atomSelector("focus-visible", "design", element)).toBe(
      '[data-ly-force~="focus-visible"]',
    );
    expect(atomSelector("disabled", "design", element)).toBe(
      ':is(:is(:disabled, [aria-disabled="true"]), [data-ly-force~="disabled"])',
    );
    expect(atomSelector("checked", "design", element)).toBe(
      ':is(:checked, [data-ly-force~="checked"])',
    );
  });
});

describe("precedence (Report 1 §6.4, as revised by owner decision D3 in BC-17.5.2)", () => {
  it("orders an element's rules by rank, and compounds by highest atom, atom count, then lexically", () => {
    const rules = [
      rule("dis", { self: ["disabled"] }, "#1"),
      rule("cmp-hc", { self: ["hover", "checked"] }, "#2"),
      rule("chk", { self: ["checked"] }, "#3"),
      rule("hov", { self: ["hover"] }, "#4"),
      rule("cmp-fc", { self: ["focus-visible", "checked"] }, "#5"),
      rule("inv", { self: ["invalid"] }, "#6"),
      rule(
        "anc",
        { ancestor: { scope: { kind: "parent" }, atom: "hover" } },
        "#7",
      ),
    ];
    // Both compounds' highest atom is Checked and both have two atoms, so the canonical key decides ("focus-visible+checked" < "hover+checked").
    expect(orderedRules(rules).map((entry) => entry.id)).toEqual([
      "anc",
      "hov",
      "chk",
      // BC-17.5.2 (D3): Invalid (12) now ranks below the curated compounds (13); Disabled stays last (14).
      "inv",
      "cmp-fc",
      "cmp-hc",
      "dis",
    ]);
  });

  it("the printed sheet follows the rank order regardless of authoring order (Disabled after Hover, compound after Checked)", () => {
    const document: EditorElementNode = {
      id: "page-root",
      tag: "page",
      children: [
        {
          id: "cb",
          tag: "input",
          inputType: "checkbox",
          styleRules: [
            rule("dis", { self: ["disabled"] }, "#000001"),
            rule("cmp", { self: ["hover", "checked"] }, "#000002"),
            rule("chk", { self: ["checked"] }, "#000003"),
            rule("hov", { self: ["hover"] }, "#000004"),
          ],
        },
      ],
    };
    const css = compileDocumentSheet(document, "preview");
    const at = (color: string) => css.indexOf(color);
    expect(at("#000004")).toBeLessThan(at("#000003"));
    expect(at("#000003")).toBeLessThan(at("#000002"));
    expect(at("#000002")).toBeLessThan(at("#000001"));
  });
});

describe("ancestor conditions", () => {
  const tree = (parentOfImage: "card" | "other"): EditorElementNode => ({
    id: "page-root",
    tag: "page",
    children: [
      {
        id: "card",
        tag: "div",
        children:
          parentOfImage === "card"
            ? [
                {
                  id: "img",
                  tag: "img",
                  src: "https://example.com/a.png",
                  styleRules: [
                    {
                      id: "a",
                      target: "element",
                      condition: {
                        ancestor: { scope: { kind: "parent" }, atom: "hover" },
                      },
                      groups: { transform: { scale: 1.1 } },
                    },
                  ],
                },
              ]
            : [],
      },
      {
        id: "other",
        tag: "section",
        children:
          parentOfImage === "other"
            ? [
                {
                  id: "img",
                  tag: "img",
                  src: "https://example.com/a.png",
                  styleRules: [
                    {
                      id: "a",
                      target: "element",
                      condition: {
                        ancestor: { scope: { kind: "parent" }, atom: "hover" },
                      },
                      groups: { transform: { scale: 1.1 } },
                    },
                  ],
                },
              ]
            : [],
      },
    ],
  });

  it("targets the resolved ancestor's class, forced in Design and real in Preview", () => {
    expect(compileDocumentSheet(tree("card"), "preview")).toContain(
      ".ly-n-card:hover *",
    );
    expect(compileDocumentSheet(tree("card"), "design")).toContain(
      '.ly-n-card[data-ly-force~="hover"] *',
    );
  });

  it("reparenting re-resolves the ancestor: incremental compilation equals a full rebuild", () => {
    for (const surface of ["design", "preview"] as const) {
      const compiler = new DocumentStyleCompiler(surface);
      compiler.update(tree("card"));
      compiler.update(tree("other"));
      expect(compiler.printSheet()).toBe(
        compileDocumentSheet(tree("other"), surface),
      );
      expect(compiler.printSheet()).toContain(
        surface === "design"
          ? '.ly-n-other[data-ly-force~="hover"] *'
          : ".ly-n-other:hover *",
      );
      expect(compiler.printSheet()).not.toContain(".ly-n-card:hover");
      expect(compiler.printSheet()).not.toContain(".ly-n-card[data-ly-force");
    }
  });

  it("an ancestor rule that resolves to nothing is kept in the document but not printed", () => {
    const document: EditorElementNode = {
      id: "page-root",
      tag: "page",
      children: [
        {
          id: "p",
          tag: "p",
          text: "x",
          styleRules: [
            rule(
              "a",
              { ancestor: { scope: { kind: "component" }, atom: "hover" } },
              "#abcdef",
            ),
          ],
        },
      ],
    };
    expect(compileDocumentSheet(document, "preview")).not.toContain("#abcdef");
  });
});

describe("forced-state isolation", () => {
  const document: EditorElementNode = {
    id: "page-root",
    tag: "page",
    children: [
      {
        id: "card",
        tag: "div",
        children: [
          {
            id: "b",
            tag: "button",
            text: "Go",
            outline: { style: "solid" },
            styleRules: [
              rule("h", { self: ["hover"] }, "#1d4ed8"),
              rule(
                "a",
                { ancestor: { scope: { kind: "parent" }, atom: "hover" } },
                "#00aa00",
              ),
            ],
          },
        ],
      },
    ],
  };

  it("Preview and Export never contain the forced attribute", () => {
    expect(compileDocumentSheet(document, "preview")).not.toContain(
      "data-ly-force",
    );
    const exported = exportHtmlCss(document, {
      mode: "separate",
      title: "BC-17.5",
    });
    for (const file of exported.files)
      expect(file.content, file.path).not.toContain("data-ly-force");
    const css =
      exported.files.find((file) => file.path.endsWith(".css"))?.content ?? "";
    expect(css).toContain(":hover");
  });

  it("the simulation targets the selected element, or the resolved ancestor for an ancestor state", () => {
    expect([
      ...forcedStateTargets(document, ["b"], { self: ["hover"] }),
    ]).toEqual([["b", ["hover"]]]);
    expect([
      ...forcedStateTargets(document, ["b"], {
        ancestor: { scope: { kind: "parent" }, atom: "hover" },
      }),
    ]).toEqual([["card", ["hover"]]]);
    // A condition the element can't have simulates nothing.
    expect(
      forcedStateTargets(document, ["card"], { self: ["checked"] }).size,
    ).toBe(0);
    expect(forcedStateTargets(document, ["b"], null).size).toBe(0);
  });
});
