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
