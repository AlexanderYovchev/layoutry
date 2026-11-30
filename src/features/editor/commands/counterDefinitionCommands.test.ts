import { describe, expect, it } from "vitest";
import {
  checkCounterName,
  counterUsage,
  createCounterDefinition,
  deleteCounterDefinition,
  removeUnusedCounterDefinitions,
  renameCounterDefinition,
} from "@/features/editor/commands/counterDefinitionCommands";
import type { EditorElementNode } from "@/features/editor/types/document";

/* BC-17.4 — counter definition management (P-4, Report 1 §4.11.1/§4.11.5): stable ids, validated names, no dangling references. */

const doc: EditorElementNode = {
  id: "page-root",
  tag: "page",
  styleAssets: {
    counters: [
      { id: "c1", name: "Steps" },
      { id: "c2", name: "Unused" },
    ],
  },
  children: [
    {
      id: "list",
      tag: "div",
      counters: { reset: [{ counter: { kind: "document", id: "c1" } }] },
    },
    {
      id: "item",
      tag: "p",
      text: "x",
      counters: {
        increment: [
          { counter: { kind: "document", id: "c1" }, value: 1 },
          { counter: { kind: "builtin", name: "list-item" } },
        ],
      },
    },
  ],
};

describe("counter definitions", () => {
  it("validates names: empty, too long, control characters and duplicates (normalized) are refused", () => {
    expect(checkCounterName(doc, "  ").ok).toBe(false);
    expect(checkCounterName(doc, "x".repeat(65)).ok).toBe(false);
    expect(checkCounterName(doc, "a\u0007b").ok).toBe(false);
    expect(checkCounterName(doc, "  STEPS ").ok).toBe(false);
    expect(checkCounterName(doc, "Figures")).toEqual({
      ok: true,
      name: "Figures",
    });
  });

  it("creates a definition with a fresh id and leaves elements untouched", () => {
    const result = createCounterDefinition(doc, "Figures", "c1");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.id).not.toBe("c1");
    expect(
      result.document.styleAssets?.counters?.map(
        (definition) => definition.name,
      ),
    ).toEqual(["Steps", "Unused", "Figures"]);
    expect(result.document.children).toBe(doc.children);
  });

  it("renaming keeps every reference (stable id), and a case-only rename is allowed", () => {
    const result = renameCounterDefinition(doc, "c1", "steps");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.document.styleAssets?.counters?.[0]).toEqual({
      id: "c1",
      name: "steps",
    });
    expect(result.document.children).toBe(doc.children);
    expect(renameCounterDefinition(doc, "c1", "Unused").status).toBe("invalid");
  });

  it("deleting removes the definition and every reference in one result; nothing dangles", () => {
    expect(counterUsage(doc, "c1")).toEqual(["list", "item"]);
    const result = deleteCounterDefinition(doc, "c1");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.document.styleAssets?.counters).toEqual([
      { id: "c2", name: "Unused" },
    ]);
    const [list, item] = result.document.children ?? [];
    expect(list.counters).toBeUndefined();
    expect(item.counters).toEqual({
      increment: [{ counter: { kind: "builtin", name: "list-item" } }],
    });
    expect(counterUsage(result.document, "c1")).toEqual([]);
  });

  it("Remove unused counters keeps referenced definitions only", () => {
    const result = removeUnusedCounterDefinitions(doc);
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.document.styleAssets?.counters).toEqual([
      { id: "c1", name: "Steps" },
    ]);
  });
});
