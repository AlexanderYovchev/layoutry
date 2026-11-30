import { describe, expect, it } from "vitest";
import { forcedStateTargets } from "@/features/canvas/hooks/useForcedStateSimulation";
import type { EditorElementNode } from "@/features/editor/types/document";

/*
 * BC-17.5.1 QA-04 — simulation targets are recomputed from the current
 * document: never onto a deleted element or an obsolete ancestor.
 */

const PARENT_HOVER = { ancestor: { scope: { kind: "parent" as const }, atom: "hover" as const } };
const document = (withCard: boolean): EditorElementNode => ({
  id: "page-root",
  tag: "page",
  children: withCard
    ? [{ id: "card", tag: "div", children: [{ id: "img", tag: "img", src: "/a.png" }, { id: "img2", tag: "img", src: "/b.png" }] }]
    : [{ id: "img", tag: "img", src: "/a.png" }],
});

describe("forcedStateTargets (QA-04)", () => {
  it("an ancestor state forces the resolved ancestor once, shared by every selected descendant", () => {
    expect([...forcedStateTargets(document(true), ["img", "img2"], PARENT_HOVER)]).toEqual([["card", ["hover"]]]);
  });

  it("a deleted element or a removed ancestor gets no simulation", () => {
    expect(forcedStateTargets(document(true), ["gone"], { self: ["hover"] }).size).toBe(0);
    // The image was moved out of the card: its Parent is now the page, which is never a scope.
    expect(forcedStateTargets(document(false), ["img"], PARENT_HOVER).size).toBe(0);
  });

  it("Default forces nothing", () => {
    expect(forcedStateTargets(document(true), ["img"], null).size).toBe(0);
  });
});
