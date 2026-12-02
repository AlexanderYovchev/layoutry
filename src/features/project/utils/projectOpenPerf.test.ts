// @vitest-environment node
/*
 * BC-17.7.A.1 (A-QA-07) — the project open/validation benchmark, kept as the
 * BC-17.25 comparison method. Opt-in (LAYOUTRY_PERF=1), not part of any
 * default run. Documents: 10 sections × N elements, four profiles (bare,
 * typography-heavy, sizing-heavy, mixed); measures node-schema validation,
 * opening a historical 4.2 file (migration included), opening a current file,
 * the migration traversal alone and JSON.parse. 3 warm-up runs, 9 samples,
 * median/min/max. Results: LAYOUTRY_PERF_OUT (JSON) or the console. Method
 * and A.1 numbers: docs/reports/BC-17.7.A.1-Performance-Verification.txt.
 */
import { writeFileSync } from "node:fs";
import { it } from "vitest";
import { editorElementNodeSchema } from "@/features/editor/schemas/editorDocumentSchema";
import { parseProjectFile } from "@/features/project/utils/parseProjectFile";
import { migrateProjectFile } from "@/features/project/utils/projectFormatMigrations";
import { CURRENT_PROJECT_FORMAT_REVISION } from "@/features/project/types/projectFile";
import {
  createProjectMetadata,
  serializeProject,
} from "@/features/project/utils/serializeProject";

const PERF = process.env.LAYOUTRY_PERF === "1";
type N = Record<string, unknown>;
const SECTIONS = 10;
const px = (value: number) => ({ value, unit: "px" });
function node(kind: string, i: number): N {
  const base: N = {
    id: `n${i}`,
    tag: kind === "typo" || (kind === "mixed" && i % 3 === 0) ? "p" : "div",
  };
  if (base.tag === "p") base.text = `Item ${i}`;
  else base.children = [];
  if (kind === "typo" || (kind === "mixed" && i % 3 === 0))
    base.typography = {
      fontSize: px(12 + (i % 6)),
      color: "#1f2937",
      lineHeight: { value: 1.4, unit: "unitless" },
      fontWeight: 400,
    };
  if (kind === "size" || (kind === "mixed" && i % 3 === 1)) {
    base.dimensions = {
      preferredWidth: 100 + (i % 50),
      preferredHeight: 40,
      offsetX: i % 3 === 1 ? 2 : 0,
      offsetY: 0,
    };
    base.sizeConstraints = { minWidth: 20, maxWidth: 800 };
  }
  if (kind === "mixed") {
    base.background = { color: i % 2 ? "#e0f2fe" : "#fef3c7" };
    if (i % 3 === 2) {
      base.border = { top: { width: px(1), style: "solid", color: "#94a3b8" } };
      base.borderRadius = { topLeft: px(4) };
    }
    if (i % 10 === 0)
      base.styleRules = [
        {
          id: `r${i}`,
          target: "element",
          condition: { self: ["hover"] },
          groups: {
            background: { color: "#000" },
            typography: { color: "#fff" },
          },
        },
      ];
  }
  return base;
}
function document42(kind: string, total: number): N {
  const per = Math.floor(total / SECTIONS);
  return {
    id: "page-root",
    tag: "page",
    children: Array.from({ length: SECTIONS }, (_, s) => ({
      id: `s${s}`,
      tag: "section",
      children: Array.from({ length: per }, (_, i) => node(kind, s * per + i)),
    })),
  };
}
/** The 4.3 form (dimensions → size + flowOffset), as the migration produces it. */
function to43(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(to43);
  if (typeof value !== "object" || value === null) return value;
  const out: N = {};
  for (const [key, child] of Object.entries(value)) {
    if (key !== "dimensions") {
      out[key] = to43(child);
      continue;
    }
    const d = child as Record<string, number>;
    out.size = { width: px(d.preferredWidth), height: px(d.preferredHeight) };
    if (d.offsetX || d.offsetY) out.flowOffset = { x: d.offsetX, y: d.offsetY };
  }
  return out;
}
const envelope = JSON.parse(
  serializeProject({
    metadata: createProjectMetadata({ name: "Bench", now: new Date(0) }),
    document: { id: "page-root", tag: "page", children: [] },
  }),
) as N;
const fileText = (document: unknown, revision: number) =>
  JSON.stringify({ ...envelope, formatRevision: revision, document });

function measure(fn: () => void, rounds = 9) {
  for (let w = 0; w < 3; w += 1) fn();
  const samples: number[] = [];
  for (let r = 0; r < rounds; r += 1) {
    const t = performance.now();
    fn();
    samples.push(performance.now() - t);
  }
  samples.sort((a, b) => a - b);
  return {
    n: rounds,
    median: +samples[rounds >> 1].toFixed(2),
    min: +samples[0].toFixed(2),
    max: +samples[rounds - 1].toFixed(2),
  };
}

it.skipIf(!PERF)(
  "project open and validation benchmark",
  () => {
    const current = CURRENT_PROJECT_FORMAT_REVISION;
    const out: Record<string, unknown> = {
      revision: current,
      node: process.version,
    };
    for (const total of [1000, 5000, 19000]) {
      for (const kind of ["bare", "typo", "size", "mixed"]) {
        const doc42 = document42(kind, total);
        const docCurrent = current >= 3 ? to43(doc42) : doc42;
        const ok = editorElementNodeSchema.safeParse(docCurrent).success;
        if (!ok) throw new Error(`${kind} invalid`);
        out[`validate:${kind}:${total}`] = measure(() =>
          editorElementNodeSchema.safeParse(docCurrent),
        );
      }
      const mixed42 = fileText(document42("mixed", total), 2);
      const mixedCurrent =
        current >= 3 ? fileText(to43(document42("mixed", total)), 3) : mixed42;
      for (const text of [mixed42, mixedCurrent])
        if (!parseProjectFile(text).ok) throw new Error("open failed");
      out[`openHistorical42:mixed:${total}`] = measure(() =>
        parseProjectFile(mixed42),
      );
      out[`openCurrent:mixed:${total}`] = measure(() =>
        parseProjectFile(mixedCurrent),
      );
      if (current >= 3) {
        const fresh = () => JSON.parse(mixed42) as object;
        const copies = Array.from({ length: 12 }, fresh);
        let at = 0;
        out[`migrateOnly:mixed:${total}`] = measure(
          () => void migrateProjectFile(copies[at++]),
        );
        out[`jsonParse:mixed:${total}`] = measure(
          () => void JSON.parse(mixed42),
        );
      }
    }
    const target = process.env.LAYOUTRY_PERF_OUT;
    if (target) writeFileSync(target, JSON.stringify(out, null, 1));
    else console.log(JSON.stringify(out, null, 1));
  },
  600_000,
); // opt-in benchmark: ~35 s on the A.1 machine
