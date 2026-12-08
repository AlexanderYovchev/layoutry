import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { EditorElementNode } from "@/features/editor/types/document";
import { CURRENT_PROJECT_FORMAT_REVISION } from "@/features/project/types/projectFile";
import { parseProjectFile } from "@/features/project/utils/parseProjectFile";
import {
  hasRevision5Content,
  migrateProjectFile,
  PROJECT_REVISION_MIGRATIONS,
} from "@/features/project/utils/projectFormatMigrations";
import { serializeProject } from "@/features/project/utils/serializeProject";
import { exportHtmlCss } from "@/features/export/utils/exportHtmlCss";

/*
 * BC-17.7.D (OD-C1-1 Option B, owner-approved) — project format 4
 * revision 5: the typed min() grid breadth. The (4,4)→(4,5) step changes no
 * content and never converts an existing track; a file that claims
 * revision 4 or older but already holds a min() breadth (element template,
 * implicit tracks, rule or preset) is refused as forged; 4.6 is refused; the
 * frozen 4.5 fixture round-trips byte-exact and exports min().
 */

const fixtureDir = path.join(process.cwd(), "test", "fixtures", "persistence");
const fixture = (name: string) => readFileSync(path.join(fixtureDir, name), "utf8");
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
const MIN = { kind: "min", lengths: [{ value: 160, unit: "px" }, { value: 100, unit: "%" }] };
const minColumns = { columns: [{ id: "t1", kind: "track", size: { kind: "minmax", min: MIN, max: { kind: "fr", fr: 1 } } }] };
const grid = (extra: Raw) => ({ display: "grid", grid: { columns: 3, rows: "auto", rowGap: 0, columnGap: 0, ...extra } });

describe("format 4 revision 5 (BC-17.7.D min() grid breadth)", () => {
  it("is current and reached by (4,4)→(4,5)", () => {
    expect(CURRENT_PROJECT_FORMAT_REVISION).toBe(5);
    expect(PROJECT_REVISION_MIGRATIONS.at(-1)?.from).toBe(4);
  });

  it("the frozen 4.5 fixture re-saves to the very same bytes and keeps every min() track and Stage D size", () => {
    const text = fixture("project-4.5-grid-min.layoutry");
    const parsed = parseProjectFile(text);
    if (!parsed.ok) throw new Error(parsed.error.message);
    expect(serializeProject(parsed.project)).toBe(text);
    const byId = new Map<string, EditorElementNode>();
    const walk = (node: EditorElementNode) => {
      byId.set(node.id, node);
      node.children?.forEach(walk);
    };
    walk(parsed.project.document);
    expect(byId.get("cards")?.flowLayout?.grid?.template?.columns?.[0]).toMatchObject({ kind: "repeat", count: "auto-fill" });
    expect(byId.get("sized")?.size).toEqual({ width: { value: 50, unit: "%" }, height: { keyword: "fit-content" } });
    expect(byId.get("logical")?.position?.insetLogical).toEqual({ inlineStart: { value: 8, unit: "px" } });
  });

  it("the (4,4)→(4,5) step is content-neutral: the frozen 4.4 fixture differs only in its revision", () => {
    const raw = JSON.parse(fixture("project-4.4-typography.layoutry")) as Raw;
    const before = structuredClone(raw);
    const result = migrateProjectFile(raw);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value).toEqual({ ...before, formatRevision: 5 });
    expect(raw).toEqual(before);
  });

  it("refuses a min() breadth in a file that claims revision 4 or older — element template, implicit tracks, rule and preset", () => {
    const base = fixture("project-4.4-typography.layoutry");
    const cases: [string, (child: Raw) => void][] = [
      ["element template", (child) => void (child.flowLayout = grid({ template: minColumns }))],
      ["implicit rows", (child) => void (child.flowLayout = grid({ autoRows: [{ kind: "minmax", min: MIN, max: { kind: "keyword", keyword: "auto" } }] }))],
      [
        "rule",
        (child) =>
          void (child.styleRules = [{ id: "r1", target: "element", condition: { self: ["hover"] }, groups: { flowLayout: { grid: { template: minColumns } } } }]),
      ],
    ];
    for (const [label, change] of cases) {
      expect(codeOf(setDocument(base, (document) => change((document.children as Raw[])[0]))), label).toBe("migration-failed");
    }
    const preset = setDocument(base, (document) => {
      document.styleAssets = {
        presets: [
          {
            id: "p1",
            library: "project",
            name: "Cards",
            kind: "category",
            payload: { groups: { flowLayout: { grid: { template: minColumns } } } },
            createdAt: "2026-12-08T00:00:00.000Z",
            updatedAt: "2026-12-08T00:00:00.000Z",
          },
        ],
      };
    });
    expect(hasRevision5Content(JSON.parse(preset).document)).toBe(true);
    expect(codeOf(preset)).toBe("migration-failed");
    // The fixture itself, relabelled as revision 4 (or 2), is refused too.
    expect(codeOf(withRevision(fixture("project-4.5-grid-min.layoutry"), 4))).toBe("migration-failed");
    expect(codeOf(withRevision(fixture("project-4.5-grid-min.layoutry"), 2))).toBe("migration-failed");
  });

  it("a malformed min() is refused even at revision 5 (exactly two lengths, size units only)", () => {
    const base = fixture("project-4.5-grid-min.layoutry");
    const bad = (lengths: unknown) =>
      setDocument(base, (document) => {
        const cards = (document.children as Raw[])[0];
        cards.flowLayout = grid({ template: { columns: [{ id: "t1", kind: "track", size: { kind: "min", lengths } }] } });
      });
    expect(codeOf(bad([{ value: 160, unit: "px" }]))).not.toBe("ok");
    expect(codeOf(bad([{ value: 160, unit: "px" }, { value: 1, unit: "fr" }]))).not.toBe("ok");
    expect(codeOf(bad([{ value: 160, unit: "px" }, { value: 100, unit: "%" }]))).toBe("ok");
  });

  it("4.6 is refused", () => {
    expect(codeOf(withRevision(fixture("project-4.5-grid-min.layoutry"), 6))).toBe("unsupported-version");
  });

  it("exports min() exactly as authored (Design, Preview and Export share the compiler)", () => {
    const parsed = parseProjectFile(fixture("project-4.5-grid-min.layoutry"));
    if (!parsed.ok) throw new Error(parsed.error.message);
    const css = exportHtmlCss(parsed.project.document, { mode: "separate" })
      .files.map((file) => file.content)
      .join("\n");
    expect(css).toContain("repeat(auto-fill, minmax(min(160px, 100%), 1fr))");
    expect(css).toContain("minmax(min(120px, 50vh), auto)");
  });
});
