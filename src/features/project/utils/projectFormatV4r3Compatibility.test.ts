import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  gridChildExtensionFields,
  gridExtensionFields,
  typographyExtensionFields,
} from "@/features/editor/schemas/extendedStylingSchemas";
import type { EditorElementNode } from "@/features/editor/types/document";
import { exportHtmlCss } from "@/features/export/utils/exportHtmlCss";
import { parseProjectFile } from "@/features/project/utils/parseProjectFile";
import {
  FORMAT_4_3_GRID_CHILD_FIELDS,
  FORMAT_4_3_GRID_CONTAINER_FIELDS,
  FORMAT_4_3_RULE_GROUP_KEYS,
  FORMAT_4_3_TYPOGRAPHY_FIELDS,
  migrateProjectFile,
} from "@/features/project/utils/projectFormatMigrations";
import { STYLE_RULE_GROUP_KEYS } from "@/features/editor/types/styleRules";

/*
 * BC-17.7.A.1 (A-QA-01) — historical migration compatibility.
 *
 * The validity oracle is revision 2's own contract: its strict schema took
 * `dimensions` as exactly four required finite numbers (6b9a041
 * editorDocumentSchema: preferredWidth/preferredHeight/offsetX/offsetY:
 * finite). Every value that contract accepted must migrate to 4.3 with the
 * same numbers; only what it refused (and forged revision 3 content) may
 * fail. The files here are SCHEMA-VALID SYNTHETIC COMPATIBILITY FIXTURES:
 * the frozen 6b9a041 file project-4.2-flow-sizes.layoutry with one
 * element's numbers replaced in-test (the frozen file itself is never
 * modified). The same synthetic files were opened with the 6b9a041 loader
 * and exported by the 6b9a041 exporter for the A.1 report: all accepted,
 * and this build's export of each is byte-identical.
 */

const fixtureDir = path.join(process.cwd(), "test", "fixtures", "persistence");
const frozen = (name: string) =>
  readFileSync(path.join(fixtureDir, name), "utf8");
const BASE = frozen("project-4.2-flow-sizes.layoutry");

type Raw = Record<string, unknown>;
function findRaw(node: Raw, id: string): Raw | undefined {
  if (node.id === id) return node;
  for (const child of (node.children as Raw[] | undefined) ?? []) {
    const found = findRaw(child, id);
    if (found) return found;
  }
  return undefined;
}
function find(node: EditorElementNode, id: string): EditorElementNode {
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    try {
      return find(child, id);
    } catch {
      // keep looking
    }
  }
  throw new Error(`no ${id}`);
}
/** The frozen 4.2 file with one element changed (text, so non-JSON numbers can be written too). */
function variant(id: string, change: (node: Raw) => void): string {
  const file = JSON.parse(BASE) as Raw;
  const node = findRaw(file.document as Raw, id);
  if (!node) throw new Error(id);
  change(node);
  return JSON.stringify(file);
}
const dims = (
  preferredWidth: number,
  preferredHeight: number,
  offsetX = 0,
  offsetY = 0,
) => ({ preferredWidth, preferredHeight, offsetX, offsetY });
const sizeValue = (axis: unknown) =>
  typeof axis === "object" && axis !== null && "value" in axis
    ? axis.value
    : undefined;

function open(text: string) {
  const result = parseProjectFile(text);
  if (!result.ok)
    throw new Error(`${result.error.code}: ${result.error.message}`);
  return result.project.document;
}
const codeOf = (text: string) => {
  const result = parseProjectFile(text);
  return result.ok ? "ok" : result.error.code;
};

describe("A-QA-01: every historically valid dimensions record migrates with its numbers unchanged", () => {
  const cases: [string, ReturnType<typeof dims>][] = [
    ["ordinary px", dims(320, 200)],
    ["zero size", dims(0, 0)],
    ["fractional size and offsets", dims(123.456, 78.9, 0.25, -0.75)],
    ["positive and negative offsets", dims(240, 120, 37, -1234)],
    [
      "the old authoring boundary",
      dims(1_000_000, 1_000_000, 1_000_000, -1_000_000),
    ],
    [
      "above the new authoring range (Inspector field had no maximum)",
      dims(5_000_000, 1_000_001),
    ],
    ["offsets beyond ±1,000,000", dims(10, 10, 2_000_000, -3_000_000)],
    [
      "negative size (schema-valid, printed and ignored by the browser)",
      dims(-5, -0.5),
    ],
    [
      "the largest finite number",
      dims(Number.MAX_VALUE, 1, -Number.MAX_VALUE, 0),
    ],
    ["exponent notation in CSS (1e21+)", dims(1e21, 2e-7)],
  ];
  for (const [label, record] of cases)
    it(label, () => {
      const document = open(
        variant("flow-offset", (node) => {
          node.dimensions = record;
        }),
      );
      const node = find(document, "flow-offset");
      expect(
        Object.is(sizeValue(node.size?.width), record.preferredWidth),
      ).toBe(true);
      expect(
        Object.is(sizeValue(node.size?.height), record.preferredHeight),
      ).toBe(true);
      expect(node.size).toEqual({
        width: { value: record.preferredWidth, unit: "px" },
        height: { value: record.preferredHeight, unit: "px" },
      });
      if (record.offsetX === 0 && record.offsetY === 0)
        expect(node.flowOffset).toBeUndefined();
      else
        expect(node.flowOffset).toEqual({
          x: record.offsetX,
          y: record.offsetY,
        });
      expect("dimensions" in node).toBe(false);
    });

  it("negative zero: an offset pair of zeros is dropped (printed nothing then), a −0 size keeps its JSON value 0", () => {
    const text = variant("flow-offset", (node) => {
      node.dimensions = dims(10, 20, 0, 0);
    }).replace(
      '"preferredWidth":10,"preferredHeight":20,"offsetX":0,"offsetY":0',
      '"preferredWidth":10,"preferredHeight":-0,"offsetX":-0,"offsetY":-0',
    );
    expect(text).toContain('"preferredHeight":-0');
    const node = find(open(text), "flow-offset");
    expect(node.flowOffset).toBeUndefined();
    // The −0 is carried exactly as revision 2 held it in memory, and saves as 0.
    expect(Object.is(sizeValue(node.size?.height), -0)).toBe(true);
    expect(JSON.stringify(node.size?.height)).toBe('{"value":0,"unit":"px"}');
  });

  it("renders the same CSS declarations as revision 2 printed them (width/height/margins from the same numbers)", () => {
    const document = open(
      variant("flow-offset", (node) => {
        node.dimensions = dims(-5, 5_000_000.5, 12.5, -2_000_000);
      }),
    );
    const css = exportHtmlCss(document, { mode: "separate" }).files.find(
      (file) => file.path.endsWith(".css"),
    )?.content;
    expect(css).toContain("width: -5px;");
    expect(css).toContain("height: 5000000.5px;");
    expect(css).toContain("margin-left: 12.5px;");
    expect(css).toContain("margin-top: -2000000px;");
  });

  it("keeps component identity, rule ids, interactions, counters and every other field of a migrated element", () => {
    const component = JSON.parse(
      frozen("project-4.1-component-identity.layoutry"),
    ) as Raw;
    const roots: Raw[] = [];
    const collect = (node: Raw) => {
      if (node.component !== undefined) roots.push(node);
      for (const child of (node.children as Raw[] | undefined) ?? [])
        collect(child);
    };
    collect(component.document as Raw);
    expect(roots.length).toBeGreaterThan(0);
    const before = structuredClone(roots[0]);
    roots[0].dimensions = dims(-12, 3_000_000, 1.5, -7);
    const migrated = migrateProjectFile(structuredClone(component));
    if (!migrated.ok) throw new Error(migrated.error.message);
    const migratedFile = migrated.value as Raw;
    const node = findRaw(migratedFile.document as Raw, String(before.id));
    const { size, flowOffset, ...rest } = node ?? {};
    expect(rest).toEqual(before);
    expect(size).toEqual({
      width: { value: -12, unit: "px" },
      height: { value: 3_000_000, unit: "px" },
    });
    expect(flowOffset).toEqual({ x: 1.5, y: -7 });
    // The rule ids of the frozen 4.2 file survive too.
    const flowBox = find(open(BASE), "flow-box");
    expect(flowBox.styleRules?.map((rule) => rule.id)).toEqual(["flow-box-h"]);
  });
});

describe("A-QA-01: only what revision 2 itself refused, and forged revision 3 content, fail — the input is never touched", () => {
  const invalid: [string, (node: Raw) => void][] = [
    [
      "three keys",
      (node) =>
        void (node.dimensions = {
          preferredWidth: 1,
          preferredHeight: 1,
          offsetX: 0,
        }),
    ],
    [
      "five keys",
      (node) => void (node.dimensions = { ...dims(1, 1), extra: 0 }),
    ],
    ["a string", (node) => void (node.dimensions = "320x200")],
    ["null", (node) => void (node.dimensions = null)],
    ["an array", (node) => void (node.dimensions = [1, 1, 0, 0])],
    [
      "a numeric string",
      (node) =>
        void (node.dimensions = { ...dims(1, 1), preferredWidth: "10" }),
    ],
  ];
  for (const [label, change] of invalid)
    it(`structurally invalid: ${label} — invalid-structure, the code 6b9a041 gave`, () => {
      expect(codeOf(variant("flow-offset", change))).toBe("invalid-structure");
    });

  it("non-finite numbers (JSON 1e400 parses to Infinity) — revision 2 refused them too", () => {
    const text = variant("flow-offset", (node) => {
      node.dimensions = dims(777, 1);
    }).replace('"preferredWidth":777', '"preferredWidth":1e400');
    expect(codeOf(text)).toBe("invalid-structure");
  });

  it("conflicting representations: a revision 2 file with both dimensions and size, and a revision 3 file with dimensions", () => {
    expect(
      codeOf(
        variant("flow-offset", (node) => {
          node.size = { width: { value: 1, unit: "px" } };
        }),
      ),
    ).toBe("migration-failed");
    const file = JSON.parse(BASE) as Raw;
    file.formatRevision = 3;
    expect(codeOf(JSON.stringify(file))).toBe("invalid-structure");
  });

  const forged: [string, (node: Raw) => void][] = [
    [
      "a 4.3 element field (columns)",
      (node) => void (node.columns = { count: 2 }),
    ],
    [
      "a 4.3 typography field",
      (node) => void (node.typography = { textWrap: "balance" }),
    ],
    [
      "textAlign start",
      (node) => void (node.typography = { textAlign: "start" }),
    ],
    ["display.clear", (node) => void (node.display = { clear: "both" })],
    ['display.float "none"', (node) => void (node.display = { float: "none" })],
    [
      "an image cursor",
      (node) =>
        void (node.display = {
          cursor: {
            image: { kind: "image", src: "a.png" },
            fallback: "pointer",
          },
        }),
    ],
    [
      "an elliptical radius",
      (node) =>
        void (node.borderRadius = {
          topLeft: { x: { value: 1, unit: "px" }, y: { value: 2, unit: "px" } },
        }),
    ],
    [
      "a typed size constraint",
      (node) => void (node.sizeConstraints = { maxWidth: { keyword: "none" } }),
    ],
    [
      "a typed logical size",
      (node) =>
        void (node.logicalSize = { inlineSize: { value: 10, unit: "dvw" } }),
    ],
    [
      'flowLayout.display "normal"',
      (node) => void (node.flowLayout = { display: "normal" }),
    ],
    [
      "a 4.3 rule group",
      (node) =>
        void (node.styleRules = [
          {
            id: "r1",
            target: "element",
            condition: { self: ["hover"] },
            groups: { size: { width: { value: 1, unit: "px" } } },
          },
        ]),
    ],
    [
      "a 4.3 field inside a rule's group",
      (node) =>
        void (node.styleRules = [
          {
            id: "r1",
            target: "element",
            condition: { self: ["hover"] },
            groups: { typography: { lineClamp: 2 } },
          },
        ]),
    ],
  ];
  for (const [label, change] of forged)
    it(`forged revision 3 content in a revision 2 file: ${label}`, () => {
      expect(codeOf(variant("flow-offset", change))).toBe("migration-failed");
    });

  it("forged content inside style assets (a keyframe stop) is refused too", () => {
    const text = variant("page-root", (node) => {
      node.styleAssets = {
        keyframes: [
          {
            id: "k1",
            name: "pulse",
            stops: [
              {
                offset: 0,
                groups: { borderImage: { boxDecorationBreak: "clone" } },
              },
            ],
          },
        ],
      };
    });
    expect(codeOf(text)).toBe("migration-failed");
  });

  it("a failing migration leaves the parsed input object exactly as it was (the file is never written)", () => {
    const raw = JSON.parse(
      variant("flow-offset", (node) => {
        node.columns = { count: 2 };
      }),
    ) as Raw;
    const before = structuredClone(raw);
    const result = migrateProjectFile(raw);
    expect(result.ok).toBe(false);
    expect(raw).toEqual(before);
  });

  it("the frozen revision 3 lists match the schema's extension field sets (drift guard)", () => {
    expect([...FORMAT_4_3_TYPOGRAPHY_FIELDS].sort()).toEqual(
      Object.keys(typographyExtensionFields).sort(),
    );
    expect([...FORMAT_4_3_RULE_GROUP_KEYS]).toEqual(
      STYLE_RULE_GROUP_KEYS.slice(17),
    );
    expect([...FORMAT_4_3_GRID_CONTAINER_FIELDS].sort()).toEqual(
      Object.keys(gridExtensionFields).sort(),
    );
    expect([...FORMAT_4_3_GRID_CHILD_FIELDS].sort()).toEqual(
      Object.keys(gridChildExtensionFields).sort(),
    );
  });
});
