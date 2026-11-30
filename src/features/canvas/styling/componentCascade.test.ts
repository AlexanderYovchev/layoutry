import { describe, expect, it } from "vitest";
import { compileDocumentSheet, DocumentStyleCompiler } from "@/features/canvas/styling/documentStyleCompiler";
import { conditionBucket, orderedRules } from "@/features/canvas/styling/stateSelectors";
import { STYLE_BUCKET } from "@/features/canvas/styling/styleIr";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { StyleCondition, StyleRule } from "@/features/editor/types/styleRules";
import { exportHtmlCss } from "@/features/export/utils/exportHtmlCss";
import { effectiveStateNode, effectiveStateStyling } from "@/features/inspector/utils/stateEffectiveStyling";
import { stateValueNote } from "@/features/inspector/utils/stateValueSources";

/*
 * BC-17.5.2 — D2 in the shared compiler (Component scope = nearest marked
 * root; structural changes re-resolve; incremental = full rebuild; no
 * identity in the export) and D3 (curated compounds above Invalid,
 * Disabled above everything; per-property cascade).
 */

const rule = (id: string, condition: StyleCondition, groups: StyleRule["groups"]): StyleRule => ({ id, target: "element", condition, groups });
const COMPONENT_HOVER: StyleCondition = { ancestor: { scope: { kind: "component" }, atom: "hover" } };
const button = (): EditorElementNode => ({ id: "btn", tag: "button", text: "Go", styleRules: [rule("ch", COMPONENT_HOVER, { background: { color: "#1d4ed8" } })] });
const card = (id: string, children: EditorElementNode[]): EditorElementNode => ({ id, tag: "div", component: "card", children });
const page = (...children: EditorElementNode[]): EditorElementNode => ({ id: "page-root", tag: "page", children: [{ id: "wrap", tag: "section", children }] });

describe("Component scope in the compiler (D2)", () => {
  it("nested cards: the rule hangs on the NEAREST card, in Preview and Design", () => {
    const document = page(card("outer", [{ id: "body", tag: "div", children: [card("inner", [{ id: "content", tag: "div", children: [button()] }])] }]));
    const preview = compileDocumentSheet(document, "preview");
    expect(preview).toContain(".ly-n-inner:hover *");
    expect(preview).not.toContain(".ly-n-outer:hover");
    expect(compileDocumentSheet(document, "design")).toContain('.ly-n-inner[data-ly-force~="hover"] *');
  });

  it("structural changes re-resolve; the incremental sheet equals a full rebuild after every step; an unresolved rule is kept but not printed, and returns", () => {
    const steps: [string, EditorElementNode][] = [
      ["inside A", page(card("a", [button()]), card("b", []))],
      ["moved within A", page(card("a", [{ id: "wrapper", tag: "div", children: [button()] }]), card("b", []))],
      ["moved into B", page(card("a", []), card("b", [button()]))],
      ["moved out of every component", page(card("a", []), card("b", []), button())],
      ["back inside (A nested in B)", page(card("b", [card("a", [button()])]))],
      ["whole component moved", page({ id: "aside", tag: "aside", children: [card("a", [button()])] })],
      ["root deleted", page({ id: "aside", tag: "aside", children: [button()] })],
      ["undo (root back)", page({ id: "aside", tag: "aside", children: [card("a", [button()])] })],
    ];
    const expected: Record<string, string | null> = {
      "inside A": "a",
      "moved within A": "a",
      "moved into B": "b",
      "moved out of every component": null,
      "back inside (A nested in B)": "a",
      "whole component moved": "a",
      "root deleted": null,
      "undo (root back)": "a",
    };
    for (const surface of ["design", "preview"] as const) {
      const compiler = new DocumentStyleCompiler(surface);
      for (const [label, document] of steps) {
        compiler.update(document);
        const sheet = compiler.printSheet();
        expect(sheet, `${surface}: ${label}`).toBe(compileDocumentSheet(document, surface));
        const owner = expected[label];
        if (owner === null) expect(sheet, label).not.toContain("#1d4ed8");
        else expect(sheet, label).toMatch(new RegExp(`\\.ly-n-${owner}(:hover|\\[data-ly-force~="hover"\\]) \\*`));
      }
    }
  });

  it("a duplicated card resolves on its own (two cards, two selectors, one rule each)", () => {
    const duplicate = card("a2", [{ ...button(), id: "btn2", styleRules: [rule("ch2", COMPONENT_HOVER, { background: { color: "#1d4ed8" } })] }]);
    const sheet = compileDocumentSheet(page(card("a", [button()]), duplicate), "preview");
    expect(sheet).toContain(".ly-n-a:hover *");
    expect(sheet).toContain(".ly-n-a2:hover *");
  });

  it("export: component identity never appears in HTML or JS; markup with and without markers is identical; the ancestor CSS works without it", () => {
    const marked = page(card("a", [button()]));
    const unmarked: EditorElementNode = JSON.parse(JSON.stringify(marked, (key: string, value: unknown) => (key === "component" ? undefined : value)));
    const files = exportHtmlCss(marked, { mode: "separate" }).files;
    const plain = exportHtmlCss(unmarked, { mode: "separate" }).files;
    const text = (list: typeof files, suffix: string) => list.filter((file) => file.path.endsWith(suffix)).map((file) => file.content).join("\n");
    for (const suffix of [".html", ".js"]) {
      expect(text(files, suffix)).not.toMatch(/component|"card"|data-ly-force/);
      expect(text(files, suffix).replace(/ class="[^"]*"/g, "")).toBe(text(plain, suffix).replace(/ class="[^"]*"/g, ""));
    }
    // The rule is active only with identity, and exports as an ordinary generated-class ancestor selector.
    expect(text(files, ".css")).toMatch(/\.ly-node-\d+:hover \*/);
    expect(text(files, ".css")).toContain("#1d4ed8");
    expect(text(plain, ".css")).not.toContain("#1d4ed8");
  });
});

describe("revised precedence (D3)", () => {
  it("rank table: Invalid 12 < curated compound 13 < Disabled 14; every other rank unchanged", () => {
    expect([STYLE_BUCKET.invalid, STYLE_BUCKET.compound, STYLE_BUCKET.disabled]).toEqual([12, 13, 14]);
    expect([STYLE_BUCKET.base, STYLE_BUCKET.ancestor, STYLE_BUCKET.hover, STYLE_BUCKET["focus-within"], STYLE_BUCKET.focus, STYLE_BUCKET["focus-visible"], STYLE_BUCKET.active]).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect([STYLE_BUCKET.open, STYLE_BUCKET.expanded, STYLE_BUCKET.selected, STYLE_BUCKET.current, STYLE_BUCKET.checked, STYLE_BUCKET.indeterminate, STYLE_BUCKET["placeholder-shown"], STYLE_BUCKET.required, STYLE_BUCKET["read-only"]]).toEqual([8, 8, 9, 9, 10, 10, 11, 11, 11]);
    expect(conditionBucket({ self: ["focus", "invalid"] })).toBe(13);
    expect(conditionBucket({ self: ["invalid"] })).toBe(12);
  });

  it("Case A/B: Focus + Invalid wins the property both set; Invalid's other properties stay (per property, no group replacement)", () => {
    const field: EditorElementNode = {
      id: "f",
      tag: "input",
      inputType: "email",
      styleRules: [
        rule("inv", { self: ["invalid"] }, { outline: { color: "#f97316", width: { value: 2, unit: "px" }, style: "solid" }, background: { color: "#fff7ed" } }),
        rule("cmp", { self: ["focus", "invalid"] }, { outline: { color: "#dc2626" } }),
      ],
    };
    const sheet = compileDocumentSheet(page(field), "preview");
    const invalidAt = sheet.indexOf("#f97316");
    const compoundAt = sheet.indexOf("#dc2626");
    expect(invalidAt).toBeGreaterThan(-1);
    expect(compoundAt).toBeGreaterThan(invalidAt);
    // The model cascade under the Focus + Invalid simulation: compound colour, Invalid width/style/background.
    const effective = effectiveStateNode(field, effectiveStateStyling(field, [], { self: ["focus", "invalid"] }));
    expect(effective.outline).toEqual({ color: "#dc2626", width: { value: 2, unit: "px" }, style: "solid" });
    expect(effective.background).toEqual({ color: "#fff7ed" });
    // The Inspector no longer calls Invalid the winner: editing Invalid, the compound is a conditional override of the colour only.
    const note = stateValueNote(field, [], { self: ["invalid"] }, ["outline", "background"]);
    expect(note.conditional).toEqual([{ field: "Outline color", by: "Focus + Invalid" }]);
    expect(note.overridden).toEqual([]);
    const compoundNote = stateValueNote(field, [], { self: ["focus", "invalid"] }, ["outline", "background"]);
    expect(compoundNote.inherited.map((entry) => `${entry.field}=${entry.source}`)).toEqual(
      expect.arrayContaining(["Outline width=Invalid", "Outline style=Invalid", "Background color=Invalid"]),
    );
    expect(compoundNote.overridden).toEqual([]);
  });

  it("Case C: Disabled stays above every compound (rank contract; no curated compound can coexist with a real Disabled in the registry)", () => {
    const ordered = orderedRules([
      rule("dis", { self: ["disabled"] }, {}),
      rule("cmp", { self: ["hover", "checked"] }, {}),
      rule("inv", { self: ["invalid"] }, {}),
    ]);
    expect(ordered.map((entry) => entry.id)).toEqual(["inv", "cmp", "dis"]);
  });

  it("Case D/E/F/H: Checked + Hover over Checked; Focus visible over Hover; own Hover over ancestor hover; a partly matched compound doesn't apply", () => {
    const box: EditorElementNode = {
      id: "cb",
      tag: "input",
      inputType: "checkbox",
      checked: true,
      styleRules: [
        rule("chk", { self: ["checked"] }, { outline: { color: "#16a34a" } }),
        rule("hc", { self: ["hover", "checked"] }, { outline: { color: "#14532d" } }),
        rule("hov", { self: ["hover"] }, { outline: { color: "#2563eb" } }),
        rule("fv", { self: ["focus-visible"] }, { outline: { color: "#9333ea" } }),
        rule("anc", { ancestor: { scope: { kind: "parent" }, atom: "hover" } }, { outline: { color: "#000000" } }),
      ],
    };
    const parent: EditorElementNode = { id: "p", tag: "div" };
    const colour = (condition: StyleCondition, node = box) => effectiveStateNode(node, effectiveStateStyling(node, [{ id: "page-root", tag: "page" }, parent], condition)).outline?.color;
    expect(colour({ self: ["hover"] })).toBe("#14532d"); // checked is real → the compound applies and wins
    // On the checked box Checked (10) outranks Focus visible (6).
    expect(colour({ self: ["focus-visible"] })).toBe("#16a34a");
    // Unchecked: Hover + Checked doesn't apply (H), own Hover wins over the ancestor (F).
    const unchecked = { ...box, checked: undefined };
    expect(colour({ self: ["hover"] }, unchecked)).toBe("#2563eb");
    expect(colour({ ancestor: { scope: { kind: "parent" }, atom: "hover" } }, unchecked)).toBe("#000000");
    // E: Focus visible (6) is emitted after Hover (3), so it wins when both really apply (Preview/Export).
    expect(colour({ self: ["focus-visible"] }, unchecked)).toBe("#9333ea");
    const order = orderedRules(box.styleRules ?? []).map((entry) => entry.id);
    expect(order.indexOf("fv")).toBeGreaterThan(order.indexOf("hov"));
    expect(order.indexOf("hov")).toBeGreaterThan(order.indexOf("anc"));
    expect(order.indexOf("hc")).toBeGreaterThan(order.indexOf("chk"));
  });
});

describe("live styling under the revised precedence (Case J)", () => {
  it("a live compound edit (style-rule slice: the node is compiled live) prints after Invalid and below Disabled", async () => {
    const { useEditorStore, selectActiveLiveGesture } = await import("@/features/editor/stores/useEditorStore");
    const initial = useEditorStore.getState();
    try {
      const field: EditorElementNode = {
        id: "f",
        tag: "input",
        inputType: "email",
        styleRules: [
          rule("inv", { self: ["invalid"] }, { filters: { opacity: 50 }, background: { color: "#fff7ed" } }),
          rule("cmp", { self: ["focus", "invalid"] }, { filters: { opacity: 80 } }),
        ],
      };
      const store = () => useEditorStore.getState();
      store().replaceDocument(page(field));
      useEditorStore.setState({ selection: { ids: ["f"], primaryId: "f" } });
      store().setStylingCondition({ self: ["focus", "invalid"] });
      const compiler = new DocumentStyleCompiler("preview");
      compiler.update(store().document);
      store().beginTransaction();
      store().setElementFiltersLive("f", { opacity: 30 });
      const gesture = selectActiveLiveGesture(store());
      expect(gesture?.slices).toEqual({ f: "style-rule" });
      // The live view excludes style-rule nodes from the committed set (useDocumentStyleSheet), so the LIVE node compiles.
      compiler.update(store().document, { nodeIds: new Set(), committedNode: () => undefined });
      const sheet = compiler.printSheet();
      expect(sheet).toBe(compileDocumentSheet(store().document, "preview"));
      expect(sheet.indexOf("opacity: 0.3")).toBeGreaterThan(sheet.indexOf("opacity: 0.5"));
      expect(sheet).toContain("#fff7ed"); // Invalid's other property stays
      store().restoreLiveBackgrounds();
      store().cancelTransaction();
      expect(findRule(store().document, "cmp")?.groups.filters).toEqual({ opacity: 80 });
    } finally {
      useEditorStore.setState(initial, true);
    }
  });
});

function findRule(document: EditorElementNode, id: string): StyleRule | undefined {
  for (const node of [document, ...(document.children ?? []).flatMap(function all(child): EditorElementNode[] {
    return [child, ...(child.children ?? []).flatMap(all)];
  })])
    for (const entry of node.styleRules ?? []) if (entry.id === id) return entry;
  return undefined;
}
