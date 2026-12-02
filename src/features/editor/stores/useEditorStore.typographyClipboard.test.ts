import { afterEach, describe, expect, it } from "vitest";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import { createSelection } from "@/features/editor/types/selection";
import {
  canonicalConditionKey,
  type StyleCondition,
  type StyleTargetId,
} from "@/features/editor/types/styleRules";
import type { TypographySettings } from "@/features/editor/types/typography";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import { parseProjectFile } from "@/features/project/utils/parseProjectFile";
import {
  createProjectMetadata,
  serializeProject,
} from "@/features/project/utils/serializeProject";

/*
 * BC-17.7.B.1 (B-QA-06) — the CSS clipboard with the Stage B typography:
 * conditional, pseudo-element and compound section copies paste into the
 * same state/target; a whole-element copy carries Default and its rules;
 * structured lists (text shadows, features, axes) copy by value and replace
 * the field as one unit (never aliased between elements); several
 * destinations in one Undo step; other documents; notices; save/reopen of
 * the pasted result. Authored values only (nothing inherited is copied).
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
afterEach(() => useEditorStore.setState(initialState, true));

const px = (value: number) => ({ value, unit: "px" as const });
const HOVER: StyleCondition = { self: ["hover"] };
const node = (id: string) => findNodeById(store().document, id);
const load = (...children: EditorElementNode[]) =>
  store().replaceDocument({ id: "page-root", tag: "page", children });
const select = (...ids: string[]) =>
  useEditorStore.setState({
    selection: createSelection(ids, ids[ids.length - 1]),
  });
const ruleGroups = (
  id: string,
  condition: StyleCondition,
  target: StyleTargetId = "element",
) =>
  node(id)?.styleRules?.find(
    (rule) =>
      rule.target === target &&
      canonicalConditionKey(rule.condition) ===
        canonicalConditionKey(condition),
  )?.groups;

const STAGE_B: TypographySettings = {
  textTransform: "uppercase",
  wordSpacing: px(4),
  textWrap: "balance",
  textDecorationStyle: "wavy",
  textShadow: [
    {
      id: "s1",
      enabled: true,
      offsetX: px(1),
      offsetY: px(1),
      color: "#000000",
    },
    {
      id: "s2",
      enabled: false,
      offsetX: px(3),
      offsetY: px(3),
      color: "#ff0000",
    },
  ],
  fontFeatureSettings: [
    { tag: "smcp", value: 1 },
    { tag: "liga", value: 0 },
  ],
  fontVariationSettings: [{ axis: "wght", value: 650.5 }],
  fontVariantNumeric: { figure: "oldstyle-nums", slashedZero: true },
};

describe("B-QA-06 Stage B typography in the CSS clipboard", () => {
  it("a Hover section copy pastes into the destination's Hover rule only (its Default untouched); one Undo entry", () => {
    load(
      {
        id: "src",
        tag: "p",
        text: "s",
        styleRules: [
          {
            id: "h",
            target: "element",
            condition: HOVER,
            groups: { typography: STAGE_B },
          },
        ],
      },
      {
        id: "dst",
        tag: "p",
        text: "d",
        typography: { textTransform: "lowercase" },
      },
    );
    select("src");
    store().setStylingCondition(HOVER);
    store().copyStyleSection("typography");
    expect(store().styleClipboard?.condition).toEqual(HOVER);
    select("dst");
    store().setStylingCondition(HOVER);
    const pastLength = store().past.length;
    store().pasteStyleSection("typography");
    expect(ruleGroups("dst", HOVER)?.typography).toEqual(STAGE_B);
    expect(node("dst")?.typography).toEqual({ textTransform: "lowercase" });
    expect(store().past).toHaveLength(pastLength + 1);
    store().undo();
    expect(ruleGroups("dst", HOVER)).toBeUndefined();
  });

  it("a ::before section copy pastes into the destination's ::before rule (allow-listed fields only)", () => {
    load(
      {
        id: "src",
        tag: "p",
        text: "s",
        styleRules: [
          {
            id: "b",
            target: "before",
            condition: {},
            content: { kind: "empty" },
            groups: {
              typography: {
                textShadow: STAGE_B.textShadow,
                textTransform: "uppercase",
              },
            },
          },
        ],
      },
      { id: "dst", tag: "h2", text: "d" },
    );
    select("src");
    store().setStylingTarget("before");
    store().copyStyleSection("typography");
    expect(store().styleClipboard?.target).toBe("before");
    select("dst");
    store().setStylingTarget("before");
    store().pasteStyleSection("typography");
    expect(ruleGroups("dst", {}, "before")?.typography).toEqual({
      textShadow: STAGE_B.textShadow,
      textTransform: "uppercase",
    });
  });

  it("a compound-state copy (Focus + Invalid on a field) pastes into the same compound", () => {
    const compound: StyleCondition = { self: ["focus", "invalid"] };
    load(
      {
        id: "src",
        tag: "input",
        styleRules: [
          {
            id: "c",
            target: "element",
            condition: compound,
            groups: {
              typography: {
                textDecorationStyle: "wavy",
                textShadow: STAGE_B.textShadow,
              },
            },
          },
        ],
      },
      { id: "dst", tag: "input" },
    );
    select("src");
    store().setStylingCondition(compound);
    store().copyStyleSection("typography");
    select("dst");
    store().setStylingCondition(compound);
    store().pasteStyleSection("typography");
    expect(ruleGroups("dst", compound)?.typography).toEqual({
      textDecorationStyle: "wavy",
      textShadow: STAGE_B.textShadow,
    });
  });

  it("a whole-element copy carries Default and the active rules; structured lists replace the field as one unit and are never aliased", () => {
    load(
      {
        id: "src",
        tag: "p",
        text: "s",
        typography: STAGE_B,
        styleRules: [
          {
            id: "h",
            target: "element",
            condition: HOVER,
            groups: {
              typography: {
                fontVariationSettings: [{ axis: "wght", value: 900 }],
              },
            },
          },
        ],
      },
      {
        id: "d1",
        tag: "p",
        text: "1",
        typography: {
          fontFeatureSettings: [{ tag: "tnum", value: 1 }],
          color: "#123456",
        },
      },
      { id: "d2", tag: "h3", text: "2" },
    );
    select("src");
    store().copyStyle();
    select("d1", "d2");
    const pastLength = store().past.length;
    store().pasteStyle();
    expect(store().past).toHaveLength(pastLength + 1);
    for (const id of ["d1", "d2"]) {
      const typography = node(id)?.typography;
      // The copied list replaces d1's own feature list (tnum is gone), unrelated fields merge (color kept on d1).
      expect(typography?.fontFeatureSettings).toEqual(
        STAGE_B.fontFeatureSettings,
      );
      expect(typography?.textShadow).toEqual(STAGE_B.textShadow);
      expect(typography?.fontVariationSettings).toEqual([
        { axis: "wght", value: 650.5 },
      ]);
      expect(ruleGroups(id, HOVER)?.typography?.fontVariationSettings).toEqual([
        { axis: "wght", value: 900 },
      ]);
    }
    expect(node("d1")?.typography?.color).toBe("#123456");
    // By value: no list is shared between the elements or with the clipboard.
    expect(node("d1")?.typography?.textShadow).not.toBe(
      node("d2")?.typography?.textShadow,
    );
    expect(node("d1")?.typography?.textShadow).not.toBe(
      store().styleClipboard?.groups.typography?.textShadow,
    );
  });

  it("pastes into another document (the snapshot is independent of its source document)", () => {
    load({ id: "src", tag: "p", text: "s", typography: STAGE_B });
    select("src");
    store().copyStyleSection("typography");
    load({ id: "other", tag: "p", text: "o" });
    select("other");
    store().pasteStyleSection("typography");
    expect(node("other")?.typography).toEqual(STAGE_B);
  });

  it("nothing compatible (an image takes no typography): no change, no history, a notice", () => {
    load(
      { id: "src", tag: "p", text: "s", typography: STAGE_B },
      { id: "img", tag: "img", src: "" },
    );
    select("src");
    store().copyStyleSection("typography");
    select("img");
    const before = store().document;
    const pastLength = store().past.length;
    store().pasteStyleSection("typography");
    expect(store().document).toBe(before);
    expect(store().past).toHaveLength(pastLength);
    expect(store().editorNotice?.message).toBeTruthy();
  });

  it("the pasted Stage B values survive save and reopen exactly", () => {
    load(
      { id: "src", tag: "p", text: "s", typography: STAGE_B },
      { id: "dst", tag: "p", text: "d" },
    );
    select("src");
    store().copyStyle();
    select("dst");
    store().pasteStyle();
    const reopened = parseProjectFile(
      serializeProject({
        metadata: createProjectMetadata({ id: "project-1", now: new Date(0) }),
        document: store().document,
      }),
    );
    if (!reopened.ok) throw new Error("did not reopen");
    expect(findNodeById(reopened.project.document, "dst")?.typography).toEqual(
      STAGE_B,
    );
  });
});
