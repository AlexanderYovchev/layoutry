import { describe, expect, it } from "vitest";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { StyleCondition, StyleRule } from "@/features/editor/types/styleRules";
import { conditionalSizesOf } from "@/features/inspector/utils/conditionalSizingNodes";
import type { MeasuredStyles } from "@/features/inspector/utils/effectiveCss";
import { annotateSizingContext, definiteInline, minimumAuthored } from "@/features/inspector/utils/sizingContext";

/*
 * BC-17.7.E.1 (E-QA-04) — the sizing annotations of a measurement taken in a
 * state read that state's authored sizes (the condition Design simulates for
 * the selection, markup states always), not Default's: inline definiteness
 * and the D.1.2 authored-minimum flag, with ancestor conditions, Disabled
 * precedence, logical limits in a vertical writing mode, and relative units.
 */

const HOVER: StyleCondition = { self: ["hover"] };
const rule = (id: string, condition: StyleCondition, groups: StyleRule["groups"]): StyleRule => ({ id, target: "element", condition, groups });
const row = (parent: string, extra: Record<string, string> = {}) => ({ display: "block", position: "static", float: "none", "writing-mode": "horizontal-tb", "@dom-parent": parent, ...extra });

function annotate(child: EditorElementNode, condition: StyleCondition | null, childRow = row("p"), parent: Partial<EditorElementNode> = {}) {
  const documentModel: EditorElementNode = { id: "page-root", tag: "page", children: [{ id: "p", tag: "div", ...parent, children: [child] }] };
  const measured: MeasuredStyles = new Map<string, Record<string, string>>([
    ["page-root", { display: "block", "writing-mode": "horizontal-tb" }],
    ["p", row("page-root")],
    [child.id, childRow],
  ]);
  const authored = annotateSizingContext(measured, documentModel)?.get(child.id);
  const effective = annotateSizingContext(measured, documentModel, conditionalSizesOf(documentModel, [child.id], condition))?.get(child.id);
  return { authored, effective };
}

describe("BC-17.7.E.1 E-QA-04: sizing annotations follow the active condition", () => {
  it("a Hover minimum is authored while Hover is simulated (Default has none), and not in Default", () => {
    const child: EditorElementNode = { id: "c", tag: "div", styleRules: [rule("h", HOVER, { sizeConstraints: { minWidth: { value: 0, unit: "px" } } })] };
    const { authored, effective } = annotate(child, HOVER);
    expect(minimumAuthored(authored, "width")).toBe(false);
    expect(minimumAuthored(effective, "width")).toBe(true);
    expect(minimumAuthored(annotate(child, null).effective, "width")).toBe(false);
  });

  it("a Hover keyword width makes the inline size indefinite while Hover is simulated (Default px is definite)", () => {
    const child: EditorElementNode = {
      id: "c",
      tag: "div",
      size: { width: { value: 300, unit: "px" } },
      styleRules: [rule("h", HOVER, { size: { width: { keyword: "fit-content" } } })],
    };
    const { authored, effective } = annotate(child, HOVER);
    expect(definiteInline(authored)).toBe(true);
    expect(definiteInline(effective)).toBe(false);
  });

  it("Disabled from the markup applies in Default too, and outranks Hover (precedence as the sheet prints)", () => {
    const child: EditorElementNode = {
      id: "c",
      tag: "button",
      text: "Go",
      disabled: true,
      styleRules: [
        rule("h", HOVER, { sizeConstraints: { minWidth: { keyword: "auto" } } }),
        rule("d", { self: ["disabled"] }, { sizeConstraints: { minWidth: { value: 40, unit: "px" } } }),
      ],
    };
    expect(minimumAuthored(annotate(child, null).effective, "width")).toBe(true);
    expect(minimumAuthored(annotate(child, HOVER).effective, "width")).toBe(true);
  });

  it("an ancestor condition (parent hover) is read when that condition is edited", () => {
    const parentHover: StyleCondition = { ancestor: { scope: { kind: "parent" }, atom: "hover" } };
    const child: EditorElementNode = { id: "c", tag: "div", styleRules: [rule("ph", parentHover, { sizeConstraints: { minHeight: { value: 10, unit: "px" } } })] };
    expect(minimumAuthored(annotate(child, null).effective, "height")).toBe(false);
    expect(minimumAuthored(annotate(child, parentHover).effective, "height")).toBe(true);
  });

  it("a logical minimum in a state maps through a vertical writing mode (min-inline-size → height)", () => {
    const child: EditorElementNode = { id: "c", tag: "div", styleRules: [rule("h", HOVER, { logicalSize: { minInlineSize: { value: 0, unit: "px" } } })] };
    const { effective } = annotate(child, HOVER, row("p", { "writing-mode": "vertical-rl" }));
    expect(minimumAuthored(effective, "height")).toBe(true);
    expect(minimumAuthored(effective, "width")).toBe(false);
  });

  it("a relative state width keeps the parent's definiteness (a % of a definite parent stays definite)", () => {
    const child: EditorElementNode = { id: "c", tag: "div", styleRules: [rule("h", HOVER, { size: { width: { value: 50, unit: "%" } } })] };
    expect(definiteInline(annotate(child, HOVER).effective)).toBe(true);
  });
});
