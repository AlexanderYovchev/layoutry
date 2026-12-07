import { describe, expect, it } from "vitest";
import type { EditorElementNode } from "@/features/editor/types/document";
import { DEFAULT_GRID_SETTINGS, type GridContainerSettings } from "@/features/editor/types/flowLayout";
import { compareContainerLayouts } from "@/features/inspector/utils/layoutComparison";
import { isSectionUniform } from "@/features/inspector/utils/sectionUniformity";

/*
 * BC-17.7.C (QA-03): multi-selection compares layouts structurally (entry
 * ids ignored, a preset equal to the list it prints, a fixed repeat equal
 * to its expansion) and reports Unknown where only layout could decide.
 */

const grid = (id: string, extra: Partial<GridContainerSettings>): EditorElementNode => ({
  id,
  tag: "div",
  flowLayout: { display: "grid", grid: { ...DEFAULT_GRID_SETTINGS, ...extra } },
});
const statusOf = (nodes: EditorElementNode[], label: string) => compareContainerLayouts(nodes)?.find((line) => line.label === label)?.status;
const flexible = { kind: "minmax", min: { kind: "length", length: { value: 0, unit: "px" } }, max: { kind: "fr", fr: 1 } } as const;

describe("layout uniformity and comparison (BC-17.7.C)", () => {
  it("track entry ids never make two layouts differ; a preset equals its typed list", () => {
    const a = grid("a", { template: { columns: [{ id: "x1", kind: "repeat", count: 2, tracks: [{ kind: "fr", fr: 1 }] }] } });
    const b = grid("b", { template: { columns: [{ id: "y1", kind: "track", size: { kind: "fr", fr: 1 } }, { id: "y2", kind: "track", size: { kind: "fr", fr: 1 } }] } });
    expect(isSectionUniform("layout", [a, b], [undefined, undefined])).toBe(true);
    const preset = grid("c", { columns: 3 });
    const typed = grid("d", { columns: 1, template: { columns: [{ id: "z", kind: "repeat", count: 3, tracks: [flexible] }] } });
    expect(isSectionUniform("layout", [preset, typed], [undefined, undefined])).toBe(true);
    expect(isSectionUniform("layout", [preset, grid("e", { columns: 2 })], [undefined, undefined])).toBe(false);
  });

  it("reports Shared, Mixed and Unknown per aspect, never a guessed value", () => {
    const fixed = grid("a", { columns: 3, rowGap: 16 });
    const autoFill = grid("b", { template: { columns: [{ id: "r", kind: "repeat", count: "auto-fill", tracks: [{ kind: "length", length: { value: 100, unit: "px" } }] }] }, rowGap: { value: 1, unit: "rem" } });
    expect(statusOf([fixed, autoFill], "Column tracks")).toBe("Unknown");
    expect(statusOf([fixed, autoFill], "Gaps")).toBe("Unknown");
    expect(statusOf([fixed, autoFill], "Row tracks")).toBe("Shared");
    expect(statusOf([fixed, grid("c", { columns: 2 })], "Column tracks")).toBe("Mixed");
    expect(statusOf([fixed, grid("d", { areas: [["a"]] })], "Named areas")).toBe("Mixed");
  });

  it("is null for mixed displays or Free containers", () => {
    expect(compareContainerLayouts([grid("a", {}), { id: "f", tag: "div", flowLayout: { display: "flex" } }])).toBeNull();
    expect(compareContainerLayouts([grid("a", {}), { ...grid("b", {}), layoutMode: "free" }])).toBeNull();
  });
});
