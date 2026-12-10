// @vitest-environment node
import { describe, expect, it } from "vitest";
import { compileDocumentSheet, DocumentStyleCompiler } from "@/features/canvas/styling/documentStyleCompiler";
import type { EditorElementNode } from "@/features/editor/types/document";
import { DEFAULT_GRID_SETTINGS, type GridContainerSettings } from "@/features/editor/types/flowLayout";

/*
 * BC-17.7.C — a grid item's fill depends on its parent Grid's
 * justify-items / align-items, so the incremental compiler keys a child on
 * that alignment: changing it recompiles exactly the grid and its direct
 * children (never unrelated nodes), and the result always equals a fresh
 * full compilation.
 */

function documentWith(grid: Partial<GridContainerSettings>, items = 3, others = 50): EditorElementNode {
  return {
    id: "page-root",
    tag: "page",
    children: [
      {
        id: "grid",
        tag: "div",
        flowLayout: { display: "grid", grid: { ...DEFAULT_GRID_SETTINGS, ...grid } },
        children: Array.from({ length: items }, (_, index) => ({ id: `item-${index}`, tag: "div", children: [] })),
      },
      ...Array.from({ length: others }, (_, index) => ({ id: `other-${index}`, tag: "p", text: "x" })),
    ],
  };
}

describe("grid item alignment invalidation (BC-17.7.C)", () => {
  it("recompiles only the grid and its items when the grid's item alignment changes", () => {
    const compiler = new DocumentStyleCompiler("design");
    compiler.update(documentWith({}));
    const aligned = documentWith({ justifyItems: "center" });
    compiler.update(aligned);
    // Equal style inputs are not recompiled (structural comparison); the grid changed and its items' context key changed.
    expect(compiler.lastStats.compiled).toBe(1 + 3);
    expect(compiler.printSheet()).toBe(compileDocumentSheet(aligned, "design"));
    expect(compiler.printSheet()).toMatch(/max-width: 100%/);
  });

  it("matches a full compilation across item-alignment edits on both editor surfaces", () => {
    for (const surface of ["design", "preview"] as const) {
      const compiler = new DocumentStyleCompiler(surface);
      for (const grid of [{}, { alignItems: "end" as const }, { justifyItems: "start" as const, alignItems: "center" as const }, {}]) {
        const document = documentWith(grid, 2, 2);
        compiler.update(document);
        expect(compiler.printSheet()).toBe(compileDocumentSheet(document, surface));
      }
    }
  });
});

describe("BC-17.7.E.1.1 E1-QA-04: a parent's conditional item alignment — edit, removal and activity", () => {
  const withRules = (tag: string, rules: EditorElementNode["styleRules"]): EditorElementNode => ({
    id: "page-root",
    tag: "page",
    children: [
      {
        id: "grid",
        tag,
        flowLayout: { display: "grid", grid: { ...DEFAULT_GRID_SETTINGS } },
        ...(rules ? { styleRules: rules } : {}),
        children: [
          { id: "item-a", tag: "div", children: [] },
          { id: "item-b", tag: "div", children: [], styleRules: [{ id: "ia", target: "element", condition: { self: ["active"] }, groups: { size: { height: { value: 10, unit: "px" } } } }] },
        ],
      },
      ...Array.from({ length: 20 }, (_, index) => ({ id: `other-${index}`, tag: "p", text: "x" })),
    ],
  });
  const hover = (justifyItems: "center" | "end") => [{ id: "ph", target: "element" as const, condition: { self: ["hover" as const] }, groups: { flowLayout: { grid: { justifyItems } } } }];
  const focus = [{ id: "pf", target: "element" as const, condition: { self: ["focus" as const] }, groups: { flowLayout: { grid: { justifyItems: "center" as const } } } }];

  it("a parent rule edit, then its removal, recompiles the grid and its items only and equals a full compilation", () => {
    for (const surface of ["design", "preview"] as const) {
      const compiler = new DocumentStyleCompiler(surface);
      compiler.update(withRules("div", hover("center")));
      for (const document of [withRules("div", hover("end")), withRules("div", undefined), withRules("div", hover("center"))]) {
        compiler.update(document);
        expect(compiler.lastStats.compiled).toBeLessThanOrEqual(1 + 2);
        expect(compiler.printSheet()).toBe(compileDocumentSheet(document, surface));
      }
    }
  });

  it("a parent rule that becomes active without changing (a component-scope rule once a form encloses the grid) re-reaches its items", () => {
    const scoped = [{ id: "pc", target: "element" as const, condition: { ancestor: { scope: { kind: "component" as const }, atom: "hover" as const } }, groups: { flowLayout: { grid: { justifyItems: "center" as const } } } }];
    const bare = withRules("div", scoped);
    const grid = bare.children?.[0];
    if (!grid) throw new Error("fixture");
    const inForm: EditorElementNode = { ...bare, children: [{ id: "form", tag: "form", children: [grid] }, ...(bare.children ?? []).slice(1)] };
    for (const surface of ["design", "preview"] as const) {
      const compiler = new DocumentStyleCompiler(surface);
      compiler.update(bare);
      compiler.update(inForm);
      expect(compiler.printSheet()).toBe(compileDocumentSheet(inForm, surface));
      compiler.update(bare);
      expect(compiler.printSheet()).toBe(compileDocumentSheet(bare, surface));
    }
  });

});
