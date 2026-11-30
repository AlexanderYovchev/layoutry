import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DocumentStyleCompiler } from "@/features/canvas/styling/documentStyleCompiler";
import { applyInCondition } from "@/features/editor/commands/stateStylingCommands";
import { applySectionSettings } from "@/features/editor/commands/sectionSettingsCommands";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { StyleRule } from "@/features/editor/types/styleRules";

/*
 * BC-17.5 — compile cost of state rules at ~1,000 elements × 3 rules
 * (roadmap BC-17.5 field 12). Opt-in (LAYOUTRY_PERF=1): writes its
 * measurements to $LAYOUTRY_PERF_OUT (JSON). Not part of the default suite.
 */

const PERF = process.env.LAYOUTRY_PERF === "1";

function documentWith(rulesPerElement: number): EditorElementNode {
  const cards: EditorElementNode[] = [];
  for (let card = 0; card < 333; card += 1) {
    const children: EditorElementNode[] = [];
    for (let index = 0; index < 2; index += 1) {
      const id = `n-${card}-${index}`;
      const tag = index === 0 ? "button" : "p";
      const allRules: StyleRule[] = [
        {
          id: `${id}-h`,
          target: "element",
          condition: { self: ["hover"] },
          groups: {
            background: { color: "#1d4ed8" },
            typography: { color: "#ffffff" },
          },
        },
        index === 0
          ? {
              id: `${id}-f`,
              target: "element",
              condition: { self: ["focus-visible"] },
              groups: {
                outline: {
                  width: { value: 2, unit: "px" },
                  style: "solid",
                  color: "#93c5fd",
                },
              },
            }
          : {
              id: `${id}-a`,
              target: "element",
              condition: { self: ["active"] },
              groups: { transform: { scale: 0.98 } },
            },
        {
          id: `${id}-p`,
          target: "element",
          condition: { ancestor: { scope: { kind: "parent" }, atom: "hover" } },
          groups: { filters: { opacity: 90 } },
        },
      ];
      const rules = allRules.slice(0, rulesPerElement);
      children.push({
        id,
        tag,
        text: `Item ${card}`,
        background: { color: "#e0f2fe" },
        ...(rules.length > 0 ? { styleRules: rules } : {}),
      });
    }
    const allCardRules: StyleRule[] = [
      {
        id: `card-${card}-h`,
        target: "element",
        condition: { self: ["hover"] },
        groups: { background: { color: "#f8fafc" } },
      },
      {
        id: `card-${card}-fw`,
        target: "element",
        condition: { self: ["focus-within"] },
        groups: {
          outline: { width: { value: 1, unit: "px" }, style: "solid" },
        },
      },
      {
        id: `card-${card}-p`,
        target: "element",
        condition: { ancestor: { scope: { kind: "parent" }, atom: "hover" } },
        groups: {
          boxShadow: [
            {
              id: "s",
              enabled: true,
              inset: false,
              blur: { value: 4, unit: "px" },
              color: "#00000022",
            },
          ],
        },
      },
    ];
    const cardRules = allCardRules.slice(0, rulesPerElement);
    cards.push({
      id: `card-${card}`,
      tag: "div",
      spacing: { padding: { top: 4 } },
      children,
      ...(cardRules.length > 0 ? { styleRules: cardRules } : {}),
    });
  }
  return {
    id: "page-root",
    tag: "page",
    children: [{ id: "wrap", tag: "section", children: cards }],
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

function replace(
  root: EditorElementNode,
  id: string,
  update: (node: EditorElementNode) => EditorElementNode,
): EditorElementNode {
  if (root.id === id) return update(root);
  if (!root.children) return root;
  let changed = false;
  const children = root.children.map((child) => {
    const next = replace(child, id, update);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...root, children } : root;
}

describe.skipIf(!PERF)("BC-17.5 state styling compile cost", () => {
  it("measures", () => {
    const result: Record<string, unknown> = {};
    for (const [label, rules] of [
      ["noRules", 0],
      ["threeRules", 3],
    ] as const) {
      const document = documentWith(rules);
      const full: number[] = [];
      let css = "";
      let ruleCount = 0;
      for (let run = 0; run < 7; run += 1) {
        const compiler = new DocumentStyleCompiler("design");
        const start = performance.now();
        compiler.update(document);
        css = compiler.printSheet();
        full.push(performance.now() - start);
        ruleCount = (css.match(/\{/g) ?? []).length;
      }
      result[label] = {
        elements: 1 + 1 + 333 * 3,
        authoredRules: rules * 999,
        fullCompileMs: stats(full),
        ruleCount,
        cssBytes: css.length,
      };
    }

    // Incremental: one field of one Hover rule.
    const document = documentWith(3);
    const compiler = new DocumentStyleCompiler("design");
    compiler.update(document);
    const edits: number[] = [];
    let current = document;
    let lastStats = compiler.lastStats;
    for (let run = 0; run < 30; run += 1) {
      current = replace(current, "n-100-0", (node) => ({
        ...node,
        styleRules: node.styleRules?.map((rule) =>
          rule.id === "n-100-0-h"
            ? {
                ...rule,
                groups: {
                  ...rule.groups,
                  background: { color: run % 2 ? "#1d4ed8" : "#1e40af" },
                },
              }
            : rule,
        ),
      }));
      const start = performance.now();
      compiler.update(current);
      edits.push(performance.now() - start);
      lastStats = compiler.lastStats;
    }
    result.singleFieldEdit = { ms: stats(edits), ...lastStats };

    // Ancestor invalidation: move a child to another card (its Parent-hover rule re-resolves).
    const moves: number[] = [];
    let moveStats = compiler.lastStats;
    for (let run = 0; run < 20; run += 1) {
      const from = run % 2 ? "card-201" : "card-200";
      const to = run % 2 ? "card-200" : "card-201";
      let moved: EditorElementNode | undefined;
      let next = replace(current, from, (card) => {
        moved = card.children?.[0];
        return { ...card, children: card.children?.slice(1) };
      });
      if (moved) {
        const child = moved;
        next = replace(next, to, (card) => ({
          ...card,
          children: [child, ...(card.children ?? [])],
        }));
      }
      current = next;
      const start = performance.now();
      compiler.update(current);
      moves.push(performance.now() - start);
      moveStats = compiler.lastStats;
    }
    result.ancestorInvalidation = { ms: stats(moves), ...moveStats };

    // Multi-selection state edit: one field on 10 elements' Hover rules (store command path).
    const ids = Array.from({ length: 10 }, (_, index) => `n-${300 + index}-0`);
    const bulk: number[] = [];
    for (let run = 0; run < 20; run += 1) {
      const start = performance.now();
      const routed = applyInCondition(
        current,
        ids,
        { self: ["hover"] },
        (doc) =>
          applySectionSettings(doc, ids, "outlineField", {
            field: "offset",
            value: { value: run % 3, unit: "px" },
          }),
      );
      bulk.push(performance.now() - start);
      if (routed.status === "applied") current = routed.document;
    }
    result.multiSelectionStateEdit = { ms: stats(bulk) };
    const start = performance.now();
    compiler.update(current);
    result.multiSelectionRecompile = {
      ms: Math.round((performance.now() - start) * 100) / 100,
      ...compiler.lastStats,
    };

    if (process.env.LAYOUTRY_PERF_OUT)
      writeFileSync(
        process.env.LAYOUTRY_PERF_OUT,
        JSON.stringify(result, null, 2),
      );
    expect(result.threeRules).toBeDefined();
  });
});
