import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compileDocumentSheet, DocumentStyleCompiler } from "@/features/canvas/styling/documentStyleCompiler";
import { resolveAncestorScope } from "@/features/editor/rules/inactiveStyling";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { StyleRule } from "@/features/editor/types/styleRules";
import { findAncestorChain } from "@/features/editor/utils/findNodeById";
import { stylingStateOptions } from "@/features/inspector/utils/stylingSelectorOptions";
import { parseProjectFile } from "@/features/project/utils/parseProjectFile";
import { createProjectMetadata, serializeProject } from "@/features/project/utils/serializeProject";

/*
 * BC-17.5.2 — opt-in (LAYOUTRY_PERF=1) measurements for component identity:
 * 1,000 elements in 250 nested Card pairs (outer card > body > inner card >
 * button), every button with 3 rules (Component hover, Hover,
 * Focus visible). Results to $LAYOUTRY_PERF_OUT (JSON).
 */

const run = process.env.LAYOUTRY_PERF ? describe : describe.skip;
const rule = (id: string, condition: StyleRule["condition"], color: string): StyleRule => ({ id, target: "element", condition, groups: { background: { color } } });

function documentWith(marked: boolean): EditorElementNode {
  const children: EditorElementNode[] = [];
  for (let index = 0; index < 250; index += 1) {
    const button: EditorElementNode = {
      id: `b-${index}`,
      tag: "button",
      text: `Button ${index}`,
      styleRules: [
        rule(`b-${index}-c`, { ancestor: { scope: { kind: "component" }, atom: "hover" } }, "#1d4ed8"),
        rule(`b-${index}-h`, { self: ["hover"] }, "#2563eb"),
        rule(`b-${index}-f`, { self: ["focus-visible"] }, "#1e40af"),
      ],
    };
    const inner: EditorElementNode = { id: `in-${index}`, tag: "div", ...(marked ? { component: "card" as const } : {}), children: [button] };
    children.push({ id: `out-${index}`, tag: "div", ...(marked ? { component: "card" as const } : {}), children: [{ id: `body-${index}`, tag: "div", children: [inner] }] });
  }
  return { id: "page-root", tag: "page", children: [{ id: "wrap", tag: "section", children }] };
}

const stats = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  return { samples: values.length, median: Math.round(at(0.5) * 100) / 100, p95: Math.round(at(0.95) * 100) / 100 };
};
const time = (fn: () => void) => {
  const start = performance.now();
  fn();
  return performance.now() - start;
};

run("component identity performance (BC-17.5.2)", () => {
  it("measures", () => {
    const marked = documentWith(true);
    const unmarked = documentWith(false);
    const full = (document: EditorElementNode) => stats(Array.from({ length: 7 }, () => time(() => compileDocumentSheet(document, "design"))));
    const fullMarked = full(marked);
    const fullUnmarked = full(unmarked);

    const ancestors = Array.from({ length: 250 }, (_, index) => findAncestorChain(marked, `b-${index}`).reverse());
    const resolution = stats(Array.from({ length: 20 }, () => time(() => ancestors.forEach((chain) => resolveAncestorScope({ kind: "component" }, chain)))));

    // Reparent: move button 0 from its inner card into the next outer card's body.
    const compiler = new DocumentStyleCompiler("design");
    compiler.update(marked);
    // As the store's move command builds it: only the changed path is new, unchanged subtrees are shared.
    const wrap = marked.children?.[0];
    const sections = wrap?.children ?? [];
    const firstInner = sections[0]?.children?.[0]?.children?.[0];
    const firstButton = firstInner?.children?.[0];
    const secondBody = sections[1]?.children?.[0];
    const forwardDocument: EditorElementNode = (() => {
      if (!wrap || !firstInner || !firstButton || !secondBody) throw new Error("fixture");
      const outer0 = sections[0];
      const outer1 = sections[1];
      const body0 = outer0.children?.[0];
      if (!body0) throw new Error("fixture");
      const newOuter0 = { ...outer0, children: [{ ...body0, children: [{ ...firstInner, children: [] }] }] };
      const newOuter1 = { ...outer1, children: [{ ...secondBody, children: [...(secondBody.children ?? []), firstButton] }] };
      return { ...marked, children: [{ ...wrap, children: [newOuter0, newOuter1, ...sections.slice(2)] }] };
    })();
    const moved = (forward: boolean): EditorElementNode => (forward ? forwardDocument : marked);
    const reparent: number[] = [];
    let last = { visited: 0, compiled: 0, changed: 0 };
    for (let n = 0; n < 20; n += 1) {
      const next = moved(n % 2 === 0);
      reparent.push(time(() => compiler.update(next)));
      last = { visited: compiler.lastStats.visited, compiled: compiler.lastStats.compiled, changed: compiler.lastStats.changed };
      expect(compiler.printSheet()).toBe(compileDocumentSheet(next, "design"));
    }

    const revision0 = JSON.stringify({ ...JSON.parse(serializeProject({ metadata: createProjectMetadata({ name: "perf", now: new Date(0) }), document: unmarked })), formatRevision: 0 });
    const migration = stats(Array.from({ length: 7 }, () => time(() => expect(parseProjectFile(revision0).ok).toBe(true))));
    const current = serializeProject({ metadata: createProjectMetadata({ name: "perf", now: new Date(0) }), document: unmarked });
    const loadCurrent = stats(Array.from({ length: 7 }, () => time(() => expect(parseProjectFile(current).ok).toBe(true))));

    const options = stats(Array.from({ length: 50 }, () => time(() => stylingStateOptions([{ node: { id: "b-100", tag: "button" }, ancestorsRootFirst: ancestors[100] }]))));

    const result = { fullCompileMarked: fullMarked, fullCompileUnmarked: fullUnmarked, componentResolution250: resolution, reparentIncremental: { ...stats(reparent), last }, migrationRevision0: migration, loadRevision1: loadCurrent, componentStateOptions: options };
    if (process.env.LAYOUTRY_PERF_OUT) writeFileSync(process.env.LAYOUTRY_PERF_OUT, JSON.stringify(result, null, 2));
  });
});
