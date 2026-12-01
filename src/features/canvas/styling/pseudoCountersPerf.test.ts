import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DocumentStyleCompiler } from "@/features/canvas/styling/documentStyleCompiler";
import {
  counterUsage,
  createCounterDefinition,
  deleteCounterDefinition,
  removeUnusedCounterDefinitions,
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

    // BC-17.6.1 (QA-01, QA-07): ::marker content referencing counters — a
    // separate block with its own fixture (the measurements above keep the
    // BC-17.6 fixture, so they stay comparable): the same document plus 5
    // lists of 20 items whose ::marker shows "Step 0N" (100 marker references).
    const withLists: EditorElementNode = {
      ...document,
      children: [
        ...(document.children ?? []),
        ...Array.from({ length: 5 }, (_, list): EditorElementNode => ({
          id: `ul-${list}`,
          tag: "ul",
          counters: {
            reset: [{ counter: { kind: "document", id: `counter-${list}` } }],
          },
          children: Array.from(
            { length: 20 },
            (_, item): EditorElementNode => ({
              id: `li-${list}-${item}`,
              tag: "li",
              text: `Item ${item}`,
              counters: {
                increment: [
                  { counter: { kind: "document", id: `counter-${list}` } },
                ],
              },
              styleRules: [
                {
                  id: `li-${list}-${item}-m`,
                  target: "marker",
                  condition: {},
                  groups: { typography: { color: "#16a34a" } },
                  content: content(`counter-${list}`, "Step "),
                },
              ],
            }),
          ),
        })),
      ],
    };
    const markerCompiler = new DocumentStyleCompiler("design");
    const markerFull: number[] = [];
    for (let run = 0; run < 5; run += 1) {
      const fresh = new DocumentStyleCompiler("design");
      const start = performance.now();
      fresh.update(withLists);
      markerFull.push(performance.now() - start);
    }
    markerCompiler.update(withLists);
    let markers = withLists;
    const markerEdits: number[] = [];
    for (let run = 0; run < 30; run += 1) {
      const start = performance.now();
      const written = applyPseudoContent(
        markers,
        ["li-2-7"],
        "marker",
        null,
        content("counter-2", run % 2 ? "Step " : "No. "),
      );
      if (written.status === "applied") markers = written.document;
      markerCompiler.update(markers);
      markerEdits.push(performance.now() - start);
    }
    const markerEditStats = { ...markerCompiler.lastStats };
    const markerRenames: number[] = [];
    for (let run = 0; run < 20; run += 1) {
      const start = performance.now();
      const renamed = renameCounterDefinition(
        markers,
        "counter-2",
        run % 2 ? "Counter 2" : "Renamed 2",
      );
      if (renamed.status === "ok") markers = renamed.document;
      markerCompiler.update(markers);
      markerRenames.push(performance.now() - start);
    }
    const markerRenameStats = { ...markerCompiler.lastStats };
    const markerMoves: number[] = [];
    for (let run = 0; run < 20; run += 1) {
      const start = performance.now();
      markers = moveNode(
        markers,
        "li-3-19",
        run % 2 ? "li-3-18" : "li-3-0",
        "before",
      );
      markerCompiler.update(markers);
      markerMoves.push(performance.now() - start);
    }
    const markerMoveStats = { ...markerCompiler.lastStats };
    const markerDeletes: number[] = [];
    let markerDeleted = markers;
    for (let run = 0; run < 5; run += 1) {
      const start = performance.now();
      const deleted = deleteCounterDefinition(markers, "counter-4");
      if (deleted.status === "ok") markerDeleted = deleted.document;
      const fresh = new DocumentStyleCompiler("design");
      fresh.update(markerDeleted);
      markerDeletes.push(performance.now() - start);
    }
    const unused: number[] = [];
    for (let run = 0; run < 20; run += 1) {
      const withUnused = createCounterDefinition(
        markers,
        `Unused ${run}`,
        `counter-unused-${run}`,
      );
      if (withUnused.status !== "ok") continue;
      const start = performance.now();
      const cleaned = removeUnusedCounterDefinitions(withUnused.document);
      unused.push(performance.now() - start);
      expect(
        cleaned.status === "ok" &&
          cleaned.document.styleAssets?.counters?.length,
      ).toBe(SECTIONS);
    }
    result.marker = {
      elements: count(withLists) - 1,
      markerReferences: 100,
      fullCompile: { ms: stats(markerFull) },
      markerContentEdit: { ms: stats(markerEdits), ...markerEditStats },
      renameWithMarkers: { ms: stats(markerRenames), ...markerRenameStats },
      reorderListItem: { ms: stats(markerMoves), ...markerMoveStats },
      deleteWithMarkersAndRecompile: {
        ms: stats(markerDeletes),
        referencesLeft: counterUsage(markerDeleted, "counter-4").length,
      },
      removeUnused: { ms: stats(unused) },
    };

    if (process.env.LAYOUTRY_PERF_OUT)
      writeFileSync(
        process.env.LAYOUTRY_PERF_OUT,
        JSON.stringify(result, null, 2),
      );
    expect(result.elements).toBe(SECTIONS * PER_SECTION);
    expect(exportOk).toBe(true);
  });
});
