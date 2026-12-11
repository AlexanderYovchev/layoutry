import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { EditorElementNode } from "@/features/editor/types/document";
import { exportHtmlCss } from "@/features/export/utils/exportHtmlCss";
import { CURRENT_PROJECT_FORMAT_REVISION } from "@/features/project/types/projectFile";
import { parseProjectFile } from "@/features/project/utils/parseProjectFile";
import {
  migrateProjectFile,
  PROJECT_REVISION_MIGRATIONS,
} from "@/features/project/utils/projectFormatMigrations";
import {
  createProjectMetadata,
  serializeProject,
} from "@/features/project/utils/serializeProject";

/*
 * BC-17.7.A — project format 4 revision 3: the BC-17.7 styling model.
 * (4,2)→(4,3) relocates every Flow `dimensions` record to the independent
 * `size` (px) + `flowOffset` (non-zero only) in one bounded traversal and
 * changes nothing else; every older format reaches 4.3; a newer revision is
 * refused; forged or unrepresentable files fail cleanly; generated output
 * of historical files is byte-identical (frozen 4.2 export files).
 */

const fixtureDir = path.join(process.cwd(), "test", "fixtures", "persistence");
const fixture = (name: string) =>
  readFileSync(path.join(fixtureDir, name), "utf8");

const metadata = createProjectMetadata({
  name: "Revision 3",
  now: new Date("2026-12-01T00:00:00.000Z"),
});
const page = (...children: unknown[]) => ({
  id: "page-root",
  tag: "page",
  children,
});
const envelope = (document: unknown, revision: number) =>
  JSON.stringify({
    ...JSON.parse(
      serializeProject({
        metadata,
        document: { id: "page-root", tag: "page", children: [] },
      }),
    ),
    formatRevision: revision,
    document,
  });
const dims = (
  preferredWidth: number,
  preferredHeight: number,
  offsetX = 0,
  offsetY = 0,
) => ({ preferredWidth, preferredHeight, offsetX, offsetY });

/** Independently of the migration: the expected relocation of a raw file. */
function relocate(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(relocate);
  if (typeof value !== "object" || value === null) return value;
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (key !== "dimensions") {
      out[key] = relocate(child);
      continue;
    }
    const { preferredWidth, preferredHeight, offsetX, offsetY } =
      child as Record<string, number>;
    out.size = {
      width: { value: preferredWidth, unit: "px" },
      height: { value: preferredHeight, unit: "px" },
    };
    if (offsetX !== 0 || offsetY !== 0)
      out.flowOffset = { x: offsetX, y: offsetY };
  }
  return out;
}

function walk(
  node: EditorElementNode,
  visit: (node: EditorElementNode) => void,
) {
  visit(node);
  node.children?.forEach((child) => walk(child, visit));
}

describe("format 4 revision 3 (BC-17.7 styling model)", () => {
  it("is the current revision, reached by the steps (4,0)→(4,1)→(4,2)→(4,3)", () => {
    // BC-17.7.B added (4,3)→(4,4) (sideways writing modes) and BC-17.7.D (4,4)→(4,5) (min() grid breadth) after this step.
    expect(CURRENT_PROJECT_FORMAT_REVISION).toBe(5);
    expect(PROJECT_REVISION_MIGRATIONS.map((step) => step.from)).toEqual([
      0, 1, 2, 3, 4,
    ]);
  });

  it("migrates the frozen 4.2 Flow-size fixture exactly: size + non-zero flowOffset, ids, rule ids and everything else unchanged; the input is untouched", () => {
    const text = fixture("project-4.2-flow-sizes.layoutry");
    const raw: Record<string, unknown> = JSON.parse(text);
    const before = JSON.stringify(raw);
    const result = migrateProjectFile(raw);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value).toEqual({
      ...(relocate(raw) as Record<string, unknown>),
      formatRevision: 5,
    });
    expect(JSON.stringify(raw)).toBe(before);
    expect(text.match(/"dimensions"/g)?.length).toBeGreaterThanOrEqual(9);
    expect(JSON.stringify(result.value)).not.toContain("dimensions");
    // A west/north resize shift survives; a zero pair isn't stored.
    const parsed = parseProjectFile(text);
    if (!parsed.ok) throw new Error(parsed.error.message);
    const byId = new Map<string, EditorElementNode>();
    walk(parsed.project.document, (node) => byId.set(node.id, node));
    expect(byId.get("flow-offset")?.flowOffset).toEqual({ x: 12, y: -8 });
    expect(byId.get("flow-west")?.flowOffset).toEqual({ x: -20, y: 0 });
    expect(byId.get("flow-box")?.flowOffset).toBeUndefined();
    expect(byId.get("flow-box")?.size).toEqual({
      width: { value: 320, unit: "px" },
      height: { value: 200, unit: "px" },
    });
    expect(byId.get("flow-box")?.styleRules?.[0].id).toBe("flow-box-h");
    expect(byId.get("free-kid")?.freeLayout).toEqual({
      x: 24,
      y: 30,
      width: 120,
      height: 80,
    });
    expect(byId.get("free-kid")?.size).toBeUndefined();
  });

  /*
   * BC-17.7.E.1.2 (E11-QA-01, owner decision E11-OD-1 Option B, 2026-12-10): the only authorized change to this
   * export since 6b9a041. The Hover rule's legacy max-width now composes with the explicitly sized box's Flow
   * containment exactly as a Default max-width does (the box stays inside its parent while hovered; it used to
   * drop the 100% containment). The frozen file is never regenerated (fixtures README): the expected export is
   * its bytes with exactly these edits, so any other difference still fails.
   */
  const AUTHORIZED_FLOW_SIZES_EXPORT_CHANGES: Readonly<Record<string, readonly (readonly [string, string])[]>> = {
    "styles.css": [
      [
        ".ly-node-2:where(:hover) {\n  max-width: 500px;\n  background-color: #bae6fd;\n}",
        ".ly-node-2:where(:hover) {\n  background-color: #bae6fd;\n  max-width: min(100%, 500px);\n}",
      ],
    ],
  };

  it("exports the migrated 4.2 fixture byte-identically to what 6b9a041 exported (frozen export files), apart from the authorized E11-QA-01 change", () => {
    const parsed = parseProjectFile(fixture("project-4.2-flow-sizes.layoutry"));
    if (!parsed.ok) throw new Error(parsed.error.message);
    const result = exportHtmlCss(parsed.project.document, { mode: "separate" });
    expect(result.ok).toBe(true);
    // No interactions in the fixture: exactly the two files a static page exports.
    expect(result.files.map((file) => file.path).sort()).toEqual([
      "index.html",
      "styles.css",
    ]);
    for (const file of result.files) {
      let expected = fixture(`project-4.2-flow-sizes.export.${file.path}`);
      for (const [before, after] of AUTHORIZED_FLOW_SIZES_EXPORT_CHANGES[file.path] ?? []) {
        // Each authorized change applies to exactly one place of the frozen bytes.
        expect(expected.split(before)).toHaveLength(2);
        expected = expected.replace(before, after);
      }
      expect(file.content).toBe(expected);
    }
  });

  it("opens every older frozen file at 4.3 with no dimensions record left", () => {
    for (const name of [
      "project-1.1-every-element.layoutry",
      "native-site-original-1.3.layoutry",
      "project-2-spacing-zero.layoutry",
      "project-2-legacy-pagination.layoutry",
      "project-3-pagination.layoutry",
      "project-4.0-styling-foundation.layoutry",
      "project-4.1-component-identity.layoutry",
      "project-4.2-pseudo-elements.layoutry",
      "project-4.2-pseudo-corrections.layoutry",
      "project-4.2-flow-sizes.layoutry",
    ]) {
      const parsed = parseProjectFile(fixture(name));
      expect(parsed.ok, name).toBe(true);
      if (!parsed.ok) continue;
      const saved = serializeProject(parsed.project);
      expect(saved, name).toContain('"formatRevision": 5,');
      expect(saved, name).not.toContain('"dimensions"');
    }
  });

  it("the frozen 4.3 fixture (every new field family and rule group) re-saves to the same bytes apart from its revision (BC-17.7.B: 4.4; BC-17.7.D: 4.5)", () => {
    const text = fixture("project-4.3-styling-model.layoutry");
    const parsed = parseProjectFile(text);
    if (!parsed.ok) throw new Error(parsed.error.message);
    expect(serializeProject(parsed.project)).toBe(
      text.replace('"formatRevision": 3,', '"formatRevision": 5,'),
    );
    const nodes: EditorElementNode[] = [];
    walk(parsed.project.document, (node) => nodes.push(node));
    const byId = new Map(nodes.map((node) => [node.id, node]));
    expect(byId.get("size-kw")?.size).toEqual({
      width: { keyword: "fit-content" },
      height: { keyword: "auto" },
    });
    expect(
      byId.get("type-ext")?.typography?.textShadow?.map((entry) => entry.id),
    ).toEqual(["ts-1", "ts-2"]);
    expect(byId.get("type-ext")?.typography?.fontVariationSettings).toEqual([
      { axis: "wght", value: 650 },
      { axis: "GRAD", value: -50 },
    ]);
    expect(byId.get("grid-ext")?.flowLayout?.grid?.areas?.[1]).toEqual([
      "side",
      "main",
      "main",
      ".",
    ]);
    expect(byId.get("normal-flow")?.flowLayout?.display).toBe("normal");
    expect(byId.get("box-ext")?.scroll?.scrollbar?.webkit?.size).toBe(10);
    expect(
      Object.keys(byId.get("box-ext")?.styleRules?.[0].groups ?? {}).sort(),
    ).toEqual(["aspectRatio", "borderImage", "columns", "scroll", "size"]);
  });

  it("renders the legacy forms and, since BC-17.7.B, the typography extensions and, since BC-17.7.C, the Flexbox/Grid extensions and, since BC-17.7.D, the typed sizes (B2-OD-2 activation); every other new value is kept but prints nothing (persisted-only until its stage)", () => {
    const parsed = parseProjectFile(
      fixture("project-4.3-styling-model.layoutry"),
    );
    if (!parsed.ok) throw new Error(parsed.error.message);
    const result = exportHtmlCss(parsed.project.document, {
      mode: "standalone",
    });
    expect(result.ok).toBe(true);
    const html = result.files.map((file) => file.content).join("\n");
    expect(html).toMatch(/width: 320px/);
    // The fixture's own distinctive values (the base stylesheet itself names some of these properties).
    // BC-17.7.B: the fixture paragraph's typography extensions now print.
    for (const printed of [
      "text-shadow",
      '"wght" 650',
      '"smcp" 1',
      "sesame",
      "tabular-nums",
      // BC-17.7.C (intended compatibility change, owner decision B2-OD-2):
      // the fixture's stored Flexbox/Grid values now render.
      "fit-content(20rem)",
      "repeat(auto-fill, 80px)",
      'grid-template-areas: "head head head head" "side main main .";',
      "grid-auto-flow: row dense;",
      "grid-area: main;",
      "grid-column: 2 / 4;",
      "grid-template-columns: subgrid;",
      "order: -1",
      "flex-basis: 30%",
      "row-gap: 1rem",
      "column-gap: 2vw",
      // BC-17.7.D (intended compatibility change, B2-OD-2): the fixture's stored
      // typed sizes now render — per-axis values, flex-shrink:0 only for a length,
      // containment only on authored axes, typed min/max and logical sizes.
      "width: 50%; height: 40dvh; flex-shrink: 0; max-width: 100%; max-height: 100%;",
      "width: fit-content; height: auto; max-width: 100%; max-height: 100%;",
      "width: 24rem; flex-shrink: 0; max-width: 100%;",
      "max-width: 90vw; min-width: min-content; min-height: 40px; inline-size: 30svw; max-block-size: max-content;",
    ])
      expect(html.replace(/\s+/g, " "), printed).toContain(printed);
    for (const unprinted of [
      "border-image",
      "scroll-snap",
      "scrollbar-color",
      "#64748b",
      "column-count",
      "column-rule",
      "cursor.png",
      "clear: both",
      "inline-start",
    ])
      expect(html, unprinted).not.toContain(unprinted);
  });

  it("refuses a newer revision (4.6; BC-17.7.D made 4.5 current)", () => {
    const result = parseProjectFile(envelope(page(), 6));
    expect(result.ok ? "" : result.error.code).toBe("unsupported-version");
  });

  it("refuses forged revision 2 files (migration-failed) and structurally invalid ones (invalid-structure) instead of guessing", () => {
    const failing = [
      page({
        id: "a",
        tag: "div",
        children: [],
        size: { width: { value: 10, unit: "px" } },
      }),
      page({
        id: "a",
        tag: "div",
        children: [],
        scroll: { behavior: "smooth" },
      }),
      // A.1 (A-QA-01): structurally invalid records (3/5 keys, a string)
      // are left for the strict schema → invalid-structure, as at 6b9a041.
      // A.1 (A-QA-01): negative/large historically valid numbers now migrate
      // exactly (projectFormatV4r3Compatibility.test.ts) — no longer here.
    ];
    for (const document of failing) {
      const result = parseProjectFile(envelope(document, 2));
      expect(result.ok ? "" : result.error.code, JSON.stringify(document)).toBe(
        "migration-failed",
      );
    }
    for (const dimensions of [
      { preferredWidth: 10, preferredHeight: 10, offsetX: 0 },
      { ...dims(10, 10), extra: 1 },
      "320x200",
    ]) {
      const result = parseProjectFile(
        envelope(page({ id: "a", tag: "div", children: [], dimensions }), 2),
      );
      expect(result.ok ? "" : result.error.code).toBe("invalid-structure");
    }
    // A revision 3 file can't carry the old record (strict schema).
    const stale = parseProjectFile(
      envelope(
        page({ id: "a", tag: "div", children: [], dimensions: dims(10, 10) }),
        3,
      ),
    );
    expect(stale.ok ? "" : stale.error.code).toBe("invalid-structure");
  });

  it("drops a zero (and negative-zero) offset pair and keeps a single-axis offset", () => {
    const text = envelope(
      page(
        { id: "z", tag: "div", children: [], dimensions: dims(10, 20, -0, 0) },
        { id: "y", tag: "div", children: [], dimensions: dims(10, 20, 0, 5) },
        {
          id: "nested",
          tag: "div",
          children: [
            {
              id: "deep",
              tag: "div",
              children: [],
              dimensions: dims(1, 2, 3, 4),
            },
          ],
        },
      ),
      2,
    );
    const parsed = parseProjectFile(text);
    if (!parsed.ok) throw new Error(parsed.error.message);
    const [z, y, nested] = parsed.project.document.children ?? [];
    expect(z.flowOffset).toBeUndefined();
    expect(
      Object.is(
        z.size?.width && "value" in z.size.width ? z.size.width.value : NaN,
        10,
      ),
    ).toBe(true);
    expect(y.flowOffset).toEqual({ x: 0, y: 5 });
    expect(nested.children?.[0].flowOffset).toEqual({ x: 3, y: 4 });
  });

  it("migrates and validates a large revision 2 document quickly (one bounded traversal)", () => {
    const children = Array.from({ length: 2000 }, (_, at) => ({
      id: `n${at}`,
      tag: "div",
      children: [],
      dimensions: dims(100 + (at % 50), 40, at % 3, 0),
    }));
    const text = envelope(page(...children), 2);
    const started = performance.now();
    const parsed = parseProjectFile(text);
    const elapsed = performance.now() - started;
    expect(parsed.ok).toBe(true);
    // Generous bound against pathological (quadratic) behaviour, not a benchmark.
    expect(elapsed).toBeLessThan(5000);
  });
});
