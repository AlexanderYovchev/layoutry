import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DocumentStyleCompiler } from "@/features/canvas/styling/documentStyleCompiler";
import {
  counterUsage,
  deleteCounterDefinition,
  renameCounterDefinition,
} from "@/features/editor/commands/counterDefinitionCommands";
import { moveNode } from "@/features/editor/commands/documentCommands";
import { applyPseudoContent } from "@/features/editor/commands/stateStylingCommands";
import { exportHtmlCss } from "@/features/export/utils/exportHtmlCss";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { PseudoContent } from "@/features/editor/types/styleRules";

/*
 * BC-17.6 — counters and generated content at 1,000 elements with 200
 * counter references (10 counters, 20 numbered headings per section with
 * an increment and a ::before counter part each). Measures full compile,
 * one generated-content edit (incremental), counter rename, counter
 * delete (removes every reference), reparenting a numbered heading to
 * another section (its counter scope changes), usage lookup, and export.
 * Opt-in (LAYOUTRY_PERF=1): writes its measurements to $LAYOUTRY_PERF_OUT
 * (JSON). Not part of the default suite.
 */

const PERF = process.env.LAYOUTRY_PERF === "1";
const SECTIONS = 10;
const PER_SECTION = 100;
const NUMBERED_PER_SECTION = 20;

const content = (counter: string, prefix: string): PseudoContent => ({
  kind: "parts",
  parts: [
    { kind: "text", text: prefix },
    {
      kind: "counter",
      counter: { kind: "document", id: counter },
      style: { kind: "predefined", style: "decimal" },
    },
    { kind: "text", text: " · " },
  ],
});

function documentWithCounters(): EditorElementNode {
  const sections: EditorElementNode[] = [];
  for (let section = 0; section < SECTIONS; section += 1) {
    const counter = `counter-${section}`;
    const children: EditorElementNode[] = [];
    // One section element + PER_SECTION - 1 children = PER_SECTION elements per section.
    for (let index = 0; index < PER_SECTION - 1; index += 1) {
      const id = `s${section}-${index}`;
      if (index < NUMBERED_PER_SECTION)
        children.push({
          id,
          tag: "h3",
          text: `Heading ${index}`,
          counters: {
            increment: [{ counter: { kind: "document", id: counter } }],
          },
          styleRules: [
            {
              id: `${id}-b`,
              target: "before",
              condition: {},
              groups: { typography: { color: "#1d4ed8" } },
              content: content(counter, "Step "),
            },
          ],
        });
      else children.push({ id, tag: "p", text: `Paragraph ${index}` });
    }
    sections.push({
      id: `sec-${section}`,
      tag: "section",
      counters: { reset: [{ counter: { kind: "document", id: counter } }] },
      children,
    });
  }
  return {
    id: "page-root",
    tag: "page",
    styleAssets: {
      counters: Array.from({ length: SECTIONS }, (_, section) => ({
        id: `counter-${section}`,
        name: `Counter ${section}`,
      })),
    },
    children: sections,
  };
}

const stats = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  return {
    samples: values.length,
    median: Math.round(at(0.5) * 100) / 100,
    p95: Math.round(at(0.95) * 100) / 100,
  };
};

const count = (root: EditorElementNode): number =>
  1 + (root.children ?? []).reduce((sum, child) => sum + count(child), 0);

describe.skipIf(!PERF)("BC-17.6 counters and generated content cost", () => {
  it("measures", () => {
    const document = documentWithCounters();
    const result: Record<string, unknown> = {
      elements: count(document) - 1,
      counterReferences: SECTIONS * NUMBERED_PER_SECTION,
      counters: SECTIONS,
    };

    const full: number[] = [];
    let css = "";
    for (let run = 0; run < 7; run += 1) {
      const compiler = new DocumentStyleCompiler("design");
      const start = performance.now();
      compiler.update(document);
      css = compiler.printSheet();
      full.push(performance.now() - start);
    }
    result.fullCompile = {
      ms: stats(full),
      cssBytes: css.length,
      counterContentRules: (css.match(/counter\(/g) ?? []).length,
    };

    // Incremental: one ::before content edit (prefix text).
    const compiler = new DocumentStyleCompiler("design");
    compiler.update(document);
    let current = document;
    const edits: number[] = [];
    for (let run = 0; run < 30; run += 1) {
      const start = performance.now();
      const written = applyPseudoContent(
        current,
        ["s5-7"],
        "before",
        null,
        content("counter-5", run % 2 ? "Step " : "No. "),
      );
      if (written.status === "applied") current = written.document;
      compiler.update(current);
      edits.push(performance.now() - start);
    }
    result.contentEdit = { ms: stats(edits), ...compiler.lastStats };

    // Rename: only the definition's name changes (references are by id).
    const renames: number[] = [];
    for (let run = 0; run < 20; run += 1) {
      const start = performance.now();
      const renamed = renameCounterDefinition(
        current,
        "counter-3",
        run % 2 ? "Counter 3" : "Renamed 3",
      );
      if (renamed.status === "ok") current = renamed.document;
      compiler.update(current);
      renames.push(performance.now() - start);
    }
    result.renameAndRecompile = { ms: stats(renames), ...compiler.lastStats };

    // Usage lookup (the Inspector's per-definition usage count).
    const usages: number[] = [];
    let usageCount = 0;
    for (let run = 0; run < 20; run += 1) {
      const start = performance.now();
      usageCount = counterUsage(current, `counter-${run % SECTIONS}`).length;
      usages.push(performance.now() - start);
    }
    result.usageLookup = { ms: stats(usages), usersPerCounter: usageCount };

    // Reparent: a numbered heading moves to another section (scope changes).
    const moves: number[] = [];
    for (let run = 0; run < 20; run += 1) {
      const target = run % 2 ? "s1-0" : "s2-0";
      const start = performance.now();
      current = moveNode(current, "s1-5", target, "before");
      compiler.update(current);
      moves.push(performance.now() - start);
    }
    result.reparentAndRecompile = { ms: stats(moves), ...compiler.lastStats };

    // Delete: removes the definition and its 20 operations + 20 content parts.
    const deletes: number[] = [];
    let afterDelete = current;
    for (let run = 0; run < 7; run += 1) {
      const start = performance.now();
      const deleted = deleteCounterDefinition(current, "counter-9");
      if (deleted.status === "ok") afterDelete = deleted.document;
      const fresh = new DocumentStyleCompiler("design");
      fresh.update(afterDelete);
      deletes.push(performance.now() - start);
    }
    result.deleteAndRecompile = {
      ms: stats(deletes),
      referencesLeft: counterUsage(afterDelete, "counter-9").length,
    };

    // Export (separate files) of the whole document.
    const exports: number[] = [];
    let exportOk = false;
    for (let run = 0; run < 5; run += 1) {
      const start = performance.now();
      exportOk = exportHtmlCss(document, {
        mode: "separate",
        title: "perf",
      }).ok;
      exports.push(performance.now() - start);
    }
    result.export = { ms: stats(exports), ok: exportOk };

    if (process.env.LAYOUTRY_PERF_OUT)
      writeFileSync(
        process.env.LAYOUTRY_PERF_OUT,
        JSON.stringify(result, null, 2),
      );
    expect(result.elements).toBe(SECTIONS * PER_SECTION);
    expect(exportOk).toBe(true);
  });
});
