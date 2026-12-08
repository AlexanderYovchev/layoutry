import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { EditorElementNode } from "@/features/editor/types/document";
import { CURRENT_PROJECT_FORMAT_REVISION } from "@/features/project/types/projectFile";
import { parseProjectFile } from "@/features/project/utils/parseProjectFile";
import {
  migrateProjectFile,
  PROJECT_REVISION_MIGRATIONS,
} from "@/features/project/utils/projectFormatMigrations";
import { serializeProject } from "@/features/project/utils/serializeProject";
import { exportHtmlCss } from "@/features/export/utils/exportHtmlCss";

/*
 * BC-17.7.B (B-R1) — project format 4 revision 4: the sideways-rl /
 * sideways-lr writing modes (an enum widening, after a three-engine visual
 * check). The (4,3)→(4,4) step changes no content; a file claiming an older
 * revision that already holds a sideways writing mode (element, rule, style
 * assets) is refused as forged; 4.5 is refused; the frozen 4.4 typography
 * fixture round-trips byte-exact; every older frozen fixture reaches 4.4.
 */

const fixtureDir = path.join(process.cwd(), "test", "fixtures", "persistence");
const fixture = (name: string) =>
  readFileSync(path.join(fixtureDir, name), "utf8");
type Raw = Record<string, unknown>;
const withRevision = (text: string, revision: number) =>
  text.replace(/"formatRevision": \d+,/, `"formatRevision": ${revision},`);
const setDocument = (text: string, change: (document: Raw) => void) => {
  const file = JSON.parse(text) as Raw;
  change(file.document as Raw);
  return JSON.stringify(file);
};
const codeOf = (text: string) => {
  const result = parseProjectFile(text);
  return result.ok ? "ok" : result.error.code;
};

describe("format 4 revision 4 (BC-17.7.B sideways writing modes)", () => {
  it("is reached by (4,3)→(4,4); BC-17.7.D's (4,4)→(4,5) follows it", () => {
    expect(CURRENT_PROJECT_FORMAT_REVISION).toBe(5);
    expect(PROJECT_REVISION_MIGRATIONS.map((step) => step.from)).toEqual([
      0, 1, 2, 3, 4,
    ]);
  });

  it("the frozen 4.4 typography fixture re-saves to the very same bytes apart from its revision (BC-17.7.D: 4.5) and keeps every Stage B field, rule and list id", () => {
    const text = fixture("project-4.4-typography.layoutry");
    const parsed = parseProjectFile(text);
    if (!parsed.ok) throw new Error(parsed.error.message);
    expect(serializeProject(parsed.project)).toBe(text.replace('"formatRevision": 4,', '"formatRevision": 5,'));
    const byId = new Map<string, EditorElementNode>();
    const walk = (node: EditorElementNode) => {
      byId.set(node.id, node);
      node.children?.forEach(walk);
    };
    walk(parsed.project.document);
    expect(byId.get("sideways")?.typography?.writingMode).toBe("sideways-lr");
    expect(byId.get("vertical")?.typography?.writingMode).toBe("sideways-rl");
    expect(
      byId
        .get("type-b")
        ?.typography?.textShadow?.map((entry) => [entry.id, entry.enabled]),
    ).toEqual([
      ["ts-a", true],
      ["ts-b", false],
    ]);
    expect(byId.get("type-b")?.typography?.fontFeatureSettings).toEqual([
      { tag: "liga", value: 0 },
      { tag: "salt", value: 2 },
    ]);
    expect(byId.get("type-b")?.typography?.fontVariationSettings).toEqual([
      { axis: "wght", value: 550.5 },
      { axis: "GRAD", value: -25 },
    ]);
    expect(byId.get("type-b")?.styleRules?.map((rule) => rule.id)).toEqual([
      "type-b-first-line",
      "type-b-hover",
    ]);
  });

  it("the (4,3)→(4,4) step is content-neutral: the frozen 4.3 fixture differs only in its revision", () => {
    const text = fixture("project-4.3-styling-model.layoutry");
    const raw = JSON.parse(text) as Raw;
    const before = structuredClone(raw);
    const result = migrateProjectFile(raw);
    if (!result.ok) throw new Error(result.error.message);
    // (4,4)→(4,5) is content-neutral too (BC-17.7.D).
    expect(result.value).toEqual({ ...before, formatRevision: 5 });
    expect(raw).toEqual(before);
  });

  it("refuses a sideways writing mode in a file that claims revision 3 or older — element, rule, keyframe stop or preset", () => {
    const base = fixture("project-4.3-styling-model.layoutry");
    const sideways = { writingMode: "sideways-rl" };
    const cases: [string, (document: Raw) => void][] = [
      ["element", (document) => void (document.typography = sideways)],
      [
        "rule",
        (document) =>
          void (document.styleRules = [
            {
              id: "r1",
              target: "element",
              condition: {},
              groups: { typography: sideways },
            },
          ]),
      ],
      [
        "keyframe stop",
        (document) =>
          void (document.styleAssets = {
            keyframes: [
              {
                id: "k1",
                name: "spin",
                stops: [{ offset: 0, groups: { typography: sideways } }],
              },
            ],
          }),
      ],
      [
        "preset",
        (document) =>
          void (document.styleAssets = {
            presets: [
              {
                id: "p1",
                library: "project",
                name: "Side",
                kind: "typography",
                payload: { groups: { typography: sideways } },
                createdAt: "2026-12-02T00:00:00.000Z",
                updatedAt: "2026-12-02T00:00:00.000Z",
              },
            ],
          }),
      ],
    ];
    for (const [label, change] of cases) {
      const children = (document: Raw) => (document.children as Raw[])[0];
      expect(
        codeOf(setDocument(base, (document) => change(children(document)))),
        label,
      ).toBe("migration-failed");
    }
    // A revision 2 file passes (2→3) first, then (3→4) refuses it too.
    expect(
      codeOf(withRevision(fixture("project-4.4-typography.layoutry"), 2)),
    ).toBe("migration-failed");
  });

  it("vertical-rl / vertical-lr keep opening from every older revision; 4.6 is refused (BC-17.7.D made 4.5 current)", () => {
    const base = fixture("project-4.3-styling-model.layoutry");
    expect(
      codeOf(
        setDocument(
          base,
          (document) =>
            void ((document.children as Raw[])[0].typography = {
              writingMode: "vertical-lr",
            }),
        ),
      ),
    ).toBe("ok");
    expect(
      codeOf(withRevision(fixture("project-4.4-typography.layoutry"), 6)),
    ).toBe("unsupported-version");
  });

  it("exports the sideways writing modes as authored (Design, Preview and Export share the compiler)", () => {
    const parsed = parseProjectFile(fixture("project-4.4-typography.layoutry"));
    if (!parsed.ok) throw new Error(parsed.error.message);
    const css = exportHtmlCss(parsed.project.document, { mode: "separate" })
      .files.map((file) => file.content)
      .join("\n");
    expect(css).toContain("writing-mode: sideways-lr;");
    expect(css).toContain("writing-mode: sideways-rl;");
  });
});
