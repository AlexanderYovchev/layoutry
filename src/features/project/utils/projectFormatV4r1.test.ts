import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createElementNode } from "@/features/editor/factories/elementFactories";
import type { EditorElementNode } from "@/features/editor/types/document";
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
 * BC-17.5.2 (owner decision D2) — project format 4 revision 1: component-
 * root identity. (4,0)→(4,1) carries content forward untouched (no
 * classification of old unmarked compositions); revision 1 files with
 * markers round-trip exactly; unknown or misplaced markers are refused;
 * a newer revision is refused, never stripped.
 */

const fixture = (name: string) =>
  readFileSync(
    path.join(process.cwd(), "test", "fixtures", "persistence", name),
    "utf8",
  );
const metadata = createProjectMetadata({
  name: "Revision 1",
  now: new Date("2026-11-30T00:00:00.000Z"),
});
const page = (...children: EditorElementNode[]): EditorElementNode => ({
  id: "page-root",
  tag: "page",
  children,
});
const withEnvelope = (
  document: EditorElementNode,
  envelope: Record<string, unknown>,
) =>
  JSON.stringify({
    ...JSON.parse(serializeProject({ metadata, document: page() })),
    ...envelope,
    document,
  });

describe("format 4 revision 1 (component identity)", () => {
  it("is registered as the step (4,0)→(4,1); later revisions follow it (BC-17.6: (4,1)→(4,2); BC-17.7.A: (4,2)→(4,3); BC-17.7.B: (4,3)→(4,4); BC-17.7.D: (4,4)→(4,5))", () => {
    expect(CURRENT_PROJECT_FORMAT_REVISION).toBeGreaterThanOrEqual(1);
    expect(PROJECT_REVISION_MIGRATIONS.map((step) => step.from)).toEqual([
      0, 1, 2, 3, 4,
    ]);
  });

  it("migrates a revision 0 file in memory: only formatRevision changes, unmarked compositions stay unmarked, the input is untouched", () => {
    const legacyCard: EditorElementNode = {
      id: "card-1",
      tag: "div",
      background: { color: "#ffffff" },
      children: [{ id: "h-1", tag: "h3", text: "Title" }],
    };
    const raw = JSON.parse(
      withEnvelope(page(legacyCard), { formatRevision: 0 }),
    );
    const result = migrateProjectFile(raw);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value).toEqual({
      ...raw,
      formatRevision: CURRENT_PROJECT_FORMAT_REVISION,
    });
    expect(raw.formatRevision).toBe(0);
    const parsed = parseProjectFile(JSON.stringify(raw));
    if (!parsed.ok) throw new Error(parsed.error.message);
    expect(parsed.project.document.children?.[0]).toEqual(legacyCard);
    expect(parsed.project.document.children?.[0].component).toBeUndefined();
  });

  it("keeps the revision 0 Pagination marker valid", () => {
    const pagination = createElementNode("pagination");
    const parsed = parseProjectFile(
      withEnvelope(page(pagination), { formatRevision: 0 }),
    );
    if (!parsed.ok) throw new Error(parsed.error.message);
    expect(parsed.project.document.children?.[0].component).toBe("pagination");
  });

  it("the frozen revision 1 fixture (nested Cards, a Navbar, an unmarked legacy card) re-saves to the same bytes apart from its revision", () => {
    const text = fixture("project-4.1-component-identity.layoutry");
    const parsed = parseProjectFile(text);
    if (!parsed.ok) throw new Error(parsed.error.message);
    expect(serializeProject(parsed.project)).toBe(
      text.replace(
        '"formatRevision": 1,',
        `"formatRevision": ${CURRENT_PROJECT_FORMAT_REVISION},`,
      ),
    );
    const markers: string[] = [];
    const walk = (node: EditorElementNode) => {
      if (node.component) markers.push(`${node.id}:${node.component}`);
      node.children?.forEach(walk);
    };
    walk(parsed.project.document);
    expect(markers.map((entry) => entry.split(":")[1])).toEqual([
      "card",
      "card",
      "navbar",
    ]);
    expect(markers.some((entry) => entry.startsWith("legacy-card"))).toBe(
      false,
    );
  });

  it.each([
    ["an unknown marker", { id: "x", tag: "div", component: "widget" }],
    [
      "a marker on a tag it doesn't belong to",
      { id: "x", tag: "p", text: "Hi", component: "card" },
    ],
    ["a non-string marker", { id: "x", tag: "div", component: 1 }],
  ])("refuses %s", (_label, node) => {
    const text = JSON.stringify({
      ...JSON.parse(withEnvelope(page(), {})),
      document: { id: "page-root", tag: "page", children: [node] },
    });
    const parsed = parseProjectFile(text);
    expect(parsed.ok).toBe(false);
  });

  it("refuses a newer revision (never strips it)", () => {
    const parsed = parseProjectFile(
      withEnvelope(page(createElementNode("basicCard")), {
        formatRevision: CURRENT_PROJECT_FORMAT_REVISION + 1,
      }),
    );
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.error.code).toBe("unsupported-version");
      expect(parsed.error.message).toContain(
        `format 4, revision ${CURRENT_PROJECT_FORMAT_REVISION + 1}`,
      );
    }
  });
});
