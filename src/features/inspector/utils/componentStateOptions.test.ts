import { describe, expect, it } from "vitest";
import { computeInactiveStyling } from "@/features/editor/rules/inactiveStyling";
import type { EditorElementNode } from "@/features/editor/types/document";
import { stylingStateOptions } from "@/features/inspector/utils/stylingSelectorOptions";

/*
 * BC-17.5.2 (D2) — the Inspector names the resolved component in the
 * Component-scope options ("Component hover — Card", "(nearest)" inside
 * nested components, "each element's own" across different ones), and an
 * unresolved Component rule is explained, kept and inactive.
 */

const page: EditorElementNode = { id: "page-root", tag: "page" };
const outer: EditorElementNode = { id: "outer", tag: "div", component: "card" };
const inner: EditorElementNode = { id: "inner", tag: "div", component: "card" };
const navbar: EditorElementNode = { id: "nav", tag: "nav", component: "navbar" };
const button: EditorElementNode = { id: "b", tag: "button", text: "Go" };
const labels = (entries: { node: EditorElementNode; ancestorsRootFirst: EditorElementNode[] }[]) =>
  stylingStateOptions(entries)
    .filter((option) => option.condition.ancestor?.scope.kind === "component")
    .map((option) => option.label);

describe("Component-scope options (D2)", () => {
  it("a newly inserted Card's descendant: Component hover — Card", () => {
    expect(labels([{ node: button, ancestorsRootFirst: [page, outer] }])).toContain("Component hover — Card");
  });

  it("nested Cards: the nearest one, said so", () => {
    expect(labels([{ node: button, ancestorsRootFirst: [page, outer, { id: "body", tag: "div" }, inner] }])).toContain("Component hover — Card (nearest)");
  });

  it("a multi-selection inside different components: each element's own", () => {
    const options = labels([
      { node: button, ancestorsRootFirst: [page, outer] },
      { node: { ...button, id: "b2" }, ancestorsRootFirst: [page, navbar] },
    ]);
    expect(options).toContain("Component hover — each element's own");
  });

  it("no component around: no Component options", () => {
    expect(labels([{ node: button, ancestorsRootFirst: [page, { id: "s", tag: "section" }] }])).toEqual([]);
  });

  it("an unresolved Component rule is kept, inactive and explained", () => {
    const orphan: EditorElementNode = {
      ...button,
      styleRules: [{ id: "r", target: "element", condition: { ancestor: { scope: { kind: "component" }, atom: "hover" } }, groups: { background: { color: "#000000" } } }],
    };
    const inactive = computeInactiveStyling(orphan, [page, { id: "s", tag: "section" }]);
    expect(inactive.rules.map((entry) => entry.ruleId)).toEqual(["r"]);
    expect(inactive.rules[0].message).toMatch(/No component .* contains this element now/);
    expect(orphan.styleRules).toHaveLength(1);
  });
});
