import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { compileDocumentSheet } from "@/features/canvas/styling/documentStyleCompiler";
import {
  registerDocumentSaveLimitGuard,
  subtreeHasEmbeddedData,
} from "@/features/editor/rules/documentSaveLimitGuard";
import { editorElementNodeSchema } from "@/features/editor/schemas/editorDocumentSchema";
import type { EditorElementNode } from "@/features/editor/types/document";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import { exportHtmlCss } from "@/features/export/utils/exportHtmlCss";
import { documentFitsProjectFile } from "@/features/project/rules/projectSaveLimit";
import { parseProjectFile } from "@/features/project/utils/parseProjectFile";
import {
  createProjectMetadata,
  serializeProject,
} from "@/features/project/utils/serializeProject";
import { COPY_TOO_LARGE_NOTICE, useEditorStore } from "./useEditorStore";

/*
 * BC-17.7.A.1 (A-QA-03) — the format 4.3 image sources (border-image image
 * source, image cursor) are SELF-CONTAINED strings under the existing
 * background-image rule: no separately stored asset, no reference to
 * discover or clean up. They must therefore meet exactly the background
 * image's persistence policy, travel with the element through copy,
 * duplicate, save, reopen, Undo and Redo, and count toward the project
 * size limit wherever a copy is checked. Rendering and the export URL
 * policy (http/https/data:image only) are BC-17.7.G: until then neither
 * surface prints them — verified here, not claimed as a feature.
 */

const initialState = useEditorStore.getState();
const store = () => useEditorStore.getState();
afterEach(() => useEditorStore.setState(initialState, true));

const SMALL_PNG = "data:image/png;base64,iVBORw0KGgo=";
const bigDataUrl = (fill: string) =>
  "data:image/png;base64," + fill.repeat(7_000_000);
const borderImageBox = (id: string, src: string): EditorElementNode => ({
  id,
  tag: "div",
  children: [],
  borderImage: {
    source: { kind: "image", src },
    slice: {
      sides: {
        top: { number: 30 },
        right: { number: 30 },
        bottom: { number: 30 },
        left: { number: 30 },
      },
    },
  },
});
const cursorRuleBox = (id: string, src: string): EditorElementNode => ({
  id,
  tag: "div",
  children: [],
  styleRules: [
    {
      id: `${id}-r`,
      target: "element",
      condition: { self: ["hover"] },
      groups: {
        display: {
          cursor: {
            image: { kind: "image", src },
            hotspot: { x: 4, y: 4 },
            fallback: "pointer",
          },
        },
      },
    },
  ],
});
const load = (children: EditorElementNode[]) =>
  store().replaceDocument({ id: "page-root", tag: "page", children });
const metadata = createProjectMetadata({ id: "project-1", now: new Date(0) });
function saveAndReopen(
  document: EditorElementNode = store().document,
): EditorElementNode {
  const reopened = parseProjectFile(serializeProject({ metadata, document }));
  if (!reopened.ok) throw new Error(reopened.error.message);
  return reopened.project.document;
}
const countWith = (src: string) => {
  let count = 0;
  const visit = (node: EditorElementNode) => {
    if (JSON.stringify({ ...node, children: undefined }).includes(src))
      count += 1;
    node.children?.forEach(visit);
  };
  visit(store().document);
  return count;
};

describe("A-QA-03: the embedded-data scan sees every CSS image source (save-limit checks on copy)", () => {
  it("border-image and image-cursor data: sources, in base groups and in style rules — and a rule's background image (missed before A.1)", () => {
    expect(subtreeHasEmbeddedData(borderImageBox("a", SMALL_PNG))).toBe(true);
    expect(subtreeHasEmbeddedData(cursorRuleBox("b", SMALL_PNG))).toBe(true);
    expect(
      subtreeHasEmbeddedData({
        id: "c",
        tag: "div",
        children: [],
        display: {
          cursor: {
            image: { kind: "image", src: ` ${SMALL_PNG}` },
            fallback: "default",
          },
        },
      }),
    ).toBe(true);
    expect(
      subtreeHasEmbeddedData({
        id: "d",
        tag: "div",
        children: [],
        styleRules: [
          {
            id: "d-r",
            target: "element",
            condition: { self: ["hover"] },
            groups: {
              background: { image: SMALL_PNG },
              borderImage: { boxDecorationBreak: "clone" },
            },
          },
        ],
      }),
    ).toBe(true);
    expect(
      subtreeHasEmbeddedData({
        id: "root",
        tag: "div",
        children: [borderImageBox("e", SMALL_PNG)],
      }),
    ).toBe(true);
    // Remote, relative and gradient sources aren't embedded data.
    expect(
      subtreeHasEmbeddedData(
        borderImageBox("f", "https://example.com/frame.png"),
      ),
    ).toBe(false);
    expect(subtreeHasEmbeddedData(cursorRuleBox("g", "cursors/hand.png"))).toBe(
      false,
    );
    expect(
      subtreeHasEmbeddedData({
        id: "h",
        tag: "div",
        children: [],
        display: { cursor: "pointer" },
      }),
    ).toBe(false);
  });
});

describe("A-QA-03: copies that would exceed the project size limit are refused", () => {
  let unregister: () => void;
  beforeEach(() => {
    unregister = registerDocumentSaveLimitGuard(documentFitsProjectFile);
  });
  afterEach(() => unregister());

  for (const [label, make] of [
    [
      "a large embedded border-image source",
      (src: string) => borderImageBox("big", src),
    ],
    [
      "a large embedded image cursor in a Hover rule",
      (src: string) => cursorRuleBox("big", src),
    ],
  ] as const)
    it(`duplicate and paste of ${label}: refused with the notice, no change, no history`, () => {
      const src = bigDataUrl("A");
      load([make(src)]);
      store().selectElement("big");
      store().duplicateSelection();
      expect(countWith(src)).toBe(2);
      expect(() => saveAndReopen()).not.toThrow();

      const before = { document: store().document, past: store().past };
      store().duplicateSelection();
      expect(store().document).toBe(before.document);
      expect(store().past).toBe(before.past);
      expect(store().editorNotice?.message).toBe(COPY_TOO_LARGE_NOTICE);

      store().copySelection();
      store().pasteClipboard();
      expect(store().document).toBe(before.document);
      expect(store().past).toBe(before.past);
    });
});

describe("A-QA-03: the image sources travel with the element and keep the background-image policy", () => {
  it("duplicate and copy/paste keep the source (fresh element and rule ids), Undo/Redo restore exactly, save/reopen round-trips", () => {
    load([
      borderImageBox("frame", SMALL_PNG),
      cursorRuleBox("hand", SMALL_PNG),
    ]);
    const history = store().past.length;
    store().selectElement("frame");
    store().duplicateSelection();
    store().selectElement("hand");
    store().copySelection();
    store().pasteClipboard();
    expect(store().past.length).toBe(history + 2);
    // Paste lands inside the selected container, so look at the whole tree.
    const everyNode: EditorElementNode[] = [];
    const collect = (current: EditorElementNode) => {
      everyNode.push(current);
      current.children?.forEach(collect);
    };
    collect(store().document);
    const copies = everyNode.filter((child) =>
      JSON.stringify({ ...child, children: undefined }).includes(SMALL_PNG),
    );
    expect(copies).toHaveLength(4);
    expect(new Set(copies.map((child) => child.id)).size).toBe(4);
    const ruleIds = copies.flatMap(
      (child) => child.styleRules?.map((rule) => rule.id) ?? [],
    );
    expect(new Set(ruleIds).size).toBe(ruleIds.length);
    expect(saveAndReopen()).toEqual(store().document);

    const after = store().document;
    store().undo();
    store().undo();
    expect(store().document.children).toEqual([
      borderImageBox("frame", SMALL_PNG),
      cursorRuleBox("hand", SMALL_PNG),
    ]);
    expect(findNodeById(store().document, "frame")).toEqual(
      borderImageBox("frame", SMALL_PNG),
    );
    store().redo();
    store().redo();
    expect(store().document).toEqual(after);
  });

  it("persistence acceptance equals the background image's for every source string (one rule, no parallel policy)", () => {
    const sources = [
      SMALL_PNG,
      "data:image/svg+xml;utf8,<svg/>",
      "data:text/html;base64,PGgxPg==",
      "data:image/png;base64,@@not-base64@@",
      "https://example.com/a.png",
      "//cdn.example.com/a.webp",
      "images/frame.png",
      "javascript:alert(1)",
      "blob:https://example.com/123",
      'a.png") ; background: url("evil',
      "a.png\\",
      "a b.png",
      "a.png'",
      "`a.png`",
      "",
      "   ",
    ];
    const accepted = (node: EditorElementNode) =>
      editorElementNodeSchema.safeParse(node).success;
    for (const src of sources) {
      const background = accepted({
        id: "n",
        tag: "div",
        children: [],
        background: { image: src },
      });
      // An empty background image is a cleared field; an image SOURCE can't be empty.
      const expected = src.trim() === "" ? false : background;
      expect(
        accepted(borderImageBox("n", src)),
        `border-image ${JSON.stringify(src)}`,
      ).toBe(expected);
      expect(
        accepted(cursorRuleBox("n", src)),
        `cursor ${JSON.stringify(src)}`,
      ).toBe(expected);
    }
  });

  it("nothing is printed in Design, Preview or Export until BC-17.7.G (unsafe schemes never reach CSS)", () => {
    const document: EditorElementNode = {
      id: "page-root",
      tag: "page",
      children: [
        borderImageBox("frame", "javascript:alert(1)"),
        cursorRuleBox("hand", "data:text/html;base64,PGgxPg=="),
      ],
    };
    for (const surface of ["design", "preview"] as const) {
      const sheet = compileDocumentSheet(document, surface);
      expect(sheet).not.toContain("javascript:");
      expect(sheet).not.toContain("data:text/html");
      expect(sheet).not.toContain("border-image");
    }
    const exported = exportHtmlCss(document, { mode: "standalone" });
    const all = exported.files.map((file) => file.content).join("\n");
    expect(all).not.toContain("javascript:");
    expect(all).not.toContain("data:text/html");
    expect(all).not.toContain("border-image");
  });
});
