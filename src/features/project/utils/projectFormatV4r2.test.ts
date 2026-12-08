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
import {
  createProjectMetadata,
  serializeProject,
} from "@/features/project/utils/serializeProject";

/*
 * BC-17.6 — project format 4 revision 2: the ::first-letter drop cap
 * (display.float, typography.initialLetter). (4,1)→(4,2) carries content
 * forward untouched; revision 2 files with a drop cap round-trip; invalid
 * values are refused; generated content and counters are unchanged.
 */

const metadata = createProjectMetadata({
  name: "Revision 2",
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
const dropCap = (groups: Record<string, unknown>): EditorElementNode =>
  ({
    id: "p",
    tag: "p",
    text: "Once upon a time",
    styleRules: [{ id: "r", target: "first-letter", condition: {}, groups }],
  }) as EditorElementNode;

describe("format 4 revision 2 (drop cap)", () => {
  it("is reached by the steps (4,0)→(4,1)→(4,2); BC-17.7.A's (4,2)→(4,3) and BC-17.7.B's (4,3)→(4,4) and BC-17.7.D's (4,4)→(4,5) follow it", () => {
    expect(CURRENT_PROJECT_FORMAT_REVISION).toBeGreaterThanOrEqual(2);
    expect(PROJECT_REVISION_MIGRATIONS.map((step) => step.from)).toEqual([
      0, 1, 2, 3, 4,
    ]);
  });

  it("migrates a revision 1 file in memory with only the revision changed (the frozen 4.1 fixture, which has no Flow size; through (4,2)→(4,3) too)", () => {
    const text = readFileSync(
      path.join(
        process.cwd(),
        "test",
        "fixtures",
        "persistence",
        "project-4.1-component-identity.layoutry",
      ),
      "utf8",
    );
    const raw = JSON.parse(text);
    const result = migrateProjectFile(raw);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value).toEqual({ ...raw, formatRevision: 5 });
    expect(raw.formatRevision).toBe(1);
  });

  it("round-trips a floated and an initial-letter drop cap", () => {
    for (const groups of [
      { display: { float: "inline-start" } },
      { typography: { initialLetter: { lines: 3, sink: 2 } } },
    ]) {
      const text = serializeProject({
        metadata,
        document: page(dropCap(groups)),
      });
      const parsed = parseProjectFile(text);
      if (!parsed.ok) throw new Error(parsed.error.message);
      expect(
        parsed.project.document.children?.[0].styleRules?.[0].groups,
      ).toEqual(groups);
      expect(serializeProject(parsed.project)).toBe(
        text.replace('"formatRevision": 2,', '"formatRevision": 5,'),
      );
    }
  });

  it.each([
    ["an unknown float", { display: { float: "center" } }],
    ["one line", { typography: { initialLetter: { lines: 1 } } }],
    [
      "sink deeper than lines",
      { typography: { initialLetter: { lines: 2, sink: 3 } } },
    ],
    [
      "a fractional line count",
      { typography: { initialLetter: { lines: 2.5 } } },
    ],
  ])("refuses %s", (_label, groups) => {
    expect(parseProjectFile(withEnvelope(page(dropCap(groups)), {})).ok).toBe(
      false,
    );
  });

  it("the frozen revision 2 fixture (eight targets, parts content, counters, both drop cap modes) re-saves to the same bytes apart from its revision (no Flow size: (4,2)→(4,3) moves nothing)", () => {
    const text = readFileSync(
      path.join(
        process.cwd(),
        "test",
        "fixtures",
        "persistence",
        "project-4.2-pseudo-elements.layoutry",
      ),
      "utf8",
    );
    const parsed = parseProjectFile(text);
    if (!parsed.ok) throw new Error(parsed.error.message);
    expect(serializeProject(parsed.project)).toBe(
      text.replace('"formatRevision": 2,', '"formatRevision": 5,'),
    );
    const targets = new Set<string>();
    const walk = (node: EditorElementNode) => {
      node.styleRules?.forEach((rule) => targets.add(rule.target));
      node.children?.forEach(walk);
    };
    walk(parsed.project.document);
    expect([...targets].sort()).toEqual([
      "after",
      "backdrop",
      "before",
      "first-letter",
      "first-line",
      "marker",
      "placeholder",
      "selection",
    ]);
  });

  it("BC-17.6.1 QA-08F: the frozen corrections fixture (Marker content, state pseudo rules, counters, both drop caps, a component root, inactive rules) re-saves byte-exact apart from its revision and keeps every part", () => {
    const text = readFileSync(
      path.join(
        process.cwd(),
        "test",
        "fixtures",
        "persistence",
        "project-4.2-pseudo-corrections.layoutry",
      ),
      "utf8",
    );
    const parsed = parseProjectFile(text);
    if (!parsed.ok) throw new Error(parsed.error.message);
    expect(serializeProject(parsed.project)).toBe(
      text.replace('"formatRevision": 2,', '"formatRevision": 5,'),
    );
    const nodes: EditorElementNode[] = [];
    const walk = (node: EditorElementNode) => {
      nodes.push(node);
      node.children?.forEach(walk);
    };
    walk(parsed.project.document);
    const rules = nodes.flatMap((node) => node.styleRules ?? []);
    expect(
      rules
        .filter((rule) => rule.target === "marker" && rule.content)
        .map((rule) => rule.id)
        .sort(),
    ).toEqual(["li1-m", "li1-mh", "li2-m"]);
    expect(rules.find((rule) => rule.id === "h1-bh")?.condition).toEqual({
      self: ["hover"],
    });
    expect(rules.find((rule) => rule.id === "dc2-l")?.groups.display).toEqual({
      float: "inline-end",
    });
    expect(
      rules.find((rule) => rule.id === "dc3-l")?.groups.typography
        ?.initialLetter,
    ).toEqual({ lines: 3, sink: 2 });
    expect(nodes.filter((node) => node.component === "card")).toHaveLength(1);
    // Inactive authored data is kept as stored.
    expect(rules.find((rule) => rule.id === "box-c")?.condition).toEqual({
      self: ["checked"],
    });
    expect(nodes.find((node) => node.id === "li2")?.display).toEqual({
      display: "block",
    });
    expect(
      parsed.project.document.styleAssets?.counters?.map((entry) => entry.id),
    ).toEqual(["counter-steps", "counter-outline"]);
  });

  it("BC-17.6.1 QA-08F: a revision 1 file keeps its component-root metadata through the (4,1)→(4,2) and (4,2)→(4,3) steps; a newer revision (6) is refused", () => {
    const text = readFileSync(
      path.join(
        process.cwd(),
        "test",
        "fixtures",
        "persistence",
        "project-4.1-component-identity.layoutry",
      ),
      "utf8",
    );
    const parsed = parseProjectFile(text);
    if (!parsed.ok) throw new Error(parsed.error.message);
    expect(serializeProject(parsed.project)).toBe(
      text.replace('"formatRevision": 1,', '"formatRevision": 5,'),
    );
    expect(
      serializeProject(parsed.project).match(/"component": "card"/g),
    ).toHaveLength(2);
    const future = parseProjectFile(
      withEnvelope(page(), { formatRevision: 6 }),
    );
    expect(future.ok).toBe(false);
    expect(future.ok ? "" : future.error.code).toBe("unsupported-version");
  });
});
