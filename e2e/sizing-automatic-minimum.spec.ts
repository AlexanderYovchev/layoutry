import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { effectiveSizeValue } from "../src/features/inspector/utils/sizeEffectiveValues";
import { DOM_PARENT_KEY, MIN_AUTHORED_KEY, SIZING_CONTEXT_PROPERTIES } from "../src/features/inspector/utils/sizingContext";

/*
 * BC-17.7.D.1.2 (D11-QA-01) — the automatic minimum size ("min-width/min-height: auto") as each engine
 * lays it out, connected case by case to the PRODUCTION normalization (effectiveSizeValue → automaticMinimum).
 *
 * Each case renders two identical twins, each in its own copy of the same parent: "a" keeps the automatic
 * minimum, "b" has min-* 0. Both are under pressure in the probed axis (content 300px, available 100px), so
 * the twins render differently exactly when the automatic minimum is content-based. The rows the Inspector's
 * shared pass would read (the same computed properties, the DOM-parent annotation, and the authored-minimum
 * annotation annotateSizingContext writes from the document: "b" authors its 0, "a" authors nothing) go to
 * effectiveSizeValue in Node:
 * - production "0px" (Shared with b's 0) requires SAME geometry — otherwise a false zero (a defect);
 * - a content-based identity ("auto@<id>": Unknown beside 0) is correct for DIFFERENT and conservative for
 *   SAME;
 * - undefined is Unknown (conservative).
 * No app is loaded: plain HTML, real engine geometry, the production function.
 */

const OUT = path.join("test-results", "bc17-7-d12");
const CONTENT = `<div style="width:300px;height:300px;flex:none"></div>`;

interface Case {
  id: string;
  axis: "width" | "height";
  description: string;
  parent: string;
  element: string;
}

const OVERFLOWS: readonly [string, string][] = [
  ["visible", "overflow:visible"],
  ["clip", "overflow:clip"],
  ["hidden", "overflow:hidden"],
  ["auto", "overflow:auto"],
  ["scroll", "overflow:scroll"],
  ["x-hidden y-visible", "overflow-x:hidden;overflow-y:visible"],
  ["x-visible y-hidden", "overflow-x:visible;overflow-y:hidden"],
  ["x-clip y-visible", "overflow-x:clip;overflow-y:visible"],
  ["x-visible y-clip", "overflow-x:visible;overflow-y:clip"],
  ["x-clip y-auto", "overflow-x:clip;overflow-y:auto"],
];

function cases(): Case[] {
  const out: Case[] = [];
  const each = (prefix: string, axis: "width" | "height", description: string, parent: string, element: string) => {
    for (const [name, overflow] of OVERFLOWS) out.push({ id: `${prefix} ${name}`, axis, description: `${description}, ${name}`, parent, element: `${element};${overflow}` });
  };
  const H = "writing-mode:horizontal-tb";
  const V = "writing-mode:vertical-rl";
  // Flexbox main axis (content-based unless a scroll container).
  each("F1", "width", "flex row item, main axis (width)", `display:flex;width:100px;height:400px;align-items:flex-start;${H}`, "flex:0 1 auto");
  each("F2", "height", "flex column item, main axis (height)", `display:flex;flex-direction:column;width:400px;height:100px;align-items:flex-start;${H}`, "flex:0 1 auto");
  each("F3", "height", "flex row item in vertical-rl, main axis (height)", `display:flex;width:400px;height:100px;align-items:flex-start;${V}`, "flex:0 1 auto");
  // Flexbox cross axis.
  out.push({ id: "F4", axis: "height", description: "flex row item, cross axis (height), stretched", parent: `display:flex;width:400px;height:100px;${H}`, element: "flex:none;width:50px" });
  out.push({ id: "F5", axis: "height", description: "flex row item, cross axis (height), aspect-ratio 1, width 100", parent: `display:flex;width:400px;height:400px;align-items:flex-start;${H}`, element: "flex:none;width:100px;aspect-ratio:1" });
  out.push({ id: "F5 hidden", axis: "height", description: "flex row item, cross axis, aspect-ratio 1, overflow hidden", parent: `display:flex;width:400px;height:400px;align-items:flex-start;${H}`, element: "flex:none;width:100px;aspect-ratio:1;overflow:hidden" });
  out.push({ id: "F6", axis: "width", description: "flex column item, cross axis (width), height 100, aspect-ratio 1", parent: `display:flex;flex-direction:column;width:400px;height:400px;align-items:flex-start;${H}`, element: "flex:none;height:100px;aspect-ratio:1" });
  // Grid.
  each("G1", "width", "grid item in a 1fr column (auto minimum track)", `display:grid;grid-template-columns:1fr;width:100px;${H}`, "");
  out.push({ id: "G2", axis: "width", description: "grid item in a minmax(0,1fr) column", parent: `display:grid;grid-template-columns:minmax(0,1fr);width:100px;${H}`, element: "" });
  out.push({ id: "G3", axis: "width", description: "grid item in a fixed 100px column", parent: `display:grid;grid-template-columns:100px;width:100px;${H}`, element: "" });
  each("G4", "height", "grid item in a 1fr row (auto minimum track)", `display:grid;grid-template-rows:1fr;height:100px;width:400px;${H}`, "");
  each("G5", "height", "grid item in vertical-rl, 1fr column (inline = height)", `display:grid;grid-template-columns:1fr;height:100px;width:400px;${V}`, "");
  // Block flow.
  out.push({ id: "B1", axis: "width", description: "block child, width axis", parent: `display:block;width:100px;${H}`, element: "width:50px" });
  out.push({ id: "B2", axis: "height", description: "block child, height 50", parent: `display:block;width:400px;${H}`, element: "height:50px" });
  each("B3", "height", "block child, width 100, aspect-ratio 1 (height ratio-dependent)", `display:block;width:400px;${H}`, "width:100px;aspect-ratio:1");
  out.push({ id: "B4", axis: "width", description: "block child, height 100, aspect-ratio 1, width auto (width axis)", parent: `display:block;width:400px;${H}`, element: "height:100px;aspect-ratio:1" });
  out.push({ id: "B5", axis: "width", description: "block child, width 100, aspect-ratio 1 (non-ratio-dependent width axis)", parent: `display:block;width:400px;${H}`, element: "width:100px;aspect-ratio:1" });
  out.push({ id: "B6", axis: "width", description: "vertical-rl block child, height 100, aspect-ratio 1 (width ratio-dependent)", parent: `display:block;height:400px;${V}`, element: "height:100px;aspect-ratio:1" });
  out.push({ id: "B7", axis: "height", description: "position:relative block child, width 100, aspect-ratio 1", parent: `display:block;width:400px;${H}`, element: "position:relative;width:100px;aspect-ratio:1" });
  // Positioned (out of flow).
  out.push({ id: "P1", axis: "width", description: "absolute child, width 50", parent: `display:block;position:relative;width:400px;height:400px;${H}`, element: "position:absolute;left:0;top:0;width:50px" });
  out.push({ id: "P2", axis: "height", description: "absolute child, width 100, aspect-ratio 1", parent: `display:block;position:relative;width:400px;height:400px;${H}`, element: "position:absolute;left:0;top:0;width:100px;aspect-ratio:1" });
  out.push({ id: "P3", axis: "height", description: "absolute child of a flex container, width 100, aspect-ratio 1", parent: `display:flex;position:relative;width:400px;height:400px;${H}`, element: "position:absolute;left:0;top:0;width:100px;aspect-ratio:1" });
  out.push({ id: "P4", axis: "height", description: "absolute child, width 100, aspect-ratio 1, overflow hidden", parent: `display:block;position:relative;width:400px;height:400px;${H}`, element: "position:absolute;left:0;top:0;width:100px;aspect-ratio:1;overflow:hidden" });
  out.push({ id: "P5", axis: "height", description: "fixed child, width 100, aspect-ratio 1", parent: `display:block;width:400px;height:400px;transform:translateZ(0);${H}`, element: "position:fixed;left:0;top:0;width:100px;aspect-ratio:1" });
  return out;
}

const PROPERTIES = [...new Set(["width", "height", "min-width", "min-height", "max-width", "max-height", ...SIZING_CONTEXT_PROPERTIES])];

test("D11-QA-01: the production automatic-minimum normalization never reports a false 0 against real engine geometry", async ({ page, browserName }) => {
  const all = cases();
  const html = all
    .map((c, i) => {
      const twin = (side: "a" | "b") =>
        `<div data-node-id="p${side}${i}" style="${c.parent}"><div data-node-id="${side}${i}" style="${c.element};${side === "b" ? `min-${c.axis}:0` : ""}">${CONTENT}</div></div>`;
      return `<section style="display:flow-root;margin:0 0 20px 0">${twin("a")}${twin("b")}</section>`;
    })
    .join("");
  await page.setContent(`<!doctype html><html><body style="margin:0">${html}</body></html>`);
  const read = await page.evaluate(
    ({ properties, domParentKey }) => {
      const rows: Record<string, Record<string, string>> = {};
      const sizes: Record<string, { width: number; height: number }> = {};
      for (const element of Array.from(document.querySelectorAll<HTMLElement>("[data-node-id]"))) {
        const id = element.dataset.nodeId ?? "";
        const style = getComputedStyle(element);
        const row: Record<string, string> = {};
        for (const property of properties) row[property] = style.getPropertyValue(property);
        row[domParentKey] = element.parentElement?.dataset.nodeId ?? "";
        rows[id] = row;
        const box = element.getBoundingClientRect();
        sizes[id] = { width: box.width, height: box.height };
      }
      return { rows, sizes };
    },
    { properties: PROPERTIES, domParentKey: DOM_PARENT_KEY },
  );
  const measured = new Map(
    Object.entries(read.rows).map(([id, row]) => {
      const index = Number(id.replace(/^p?[ab]/, ""));
      return [id, { ...row, [MIN_AUTHORED_KEY]: id.startsWith("b") ? all[index].axis : "" }];
    }),
  );
  const results = all.map((c, i) => {
    const field = c.axis === "width" ? "minWidth" : "minHeight";
    const a = read.sizes[`a${i}`][c.axis];
    const b = read.sizes[`b${i}`][c.axis];
    const geometry = Math.abs(a - b) <= 0.5 ? "SAME" : "DIFFERENT";
    const production = effectiveSizeValue(`a${i}`, field, measured, `pa${i}`);
    const twin = effectiveSizeValue(`b${i}`, field, measured, `pb${i}`);
    const shared = production !== undefined && production === twin;
    const verdict = shared ? (geometry === "SAME" ? "agree (Shared 0)" : "DEFECT (false Shared)") : geometry === "DIFFERENT" ? "agree (Unknown, content-based)" : "conservative (Unknown, renders the same)";
    return { id: c.id, axis: c.axis, description: c.description, computedMin: read.rows[`a${i}`][`min-${c.axis}`], a, b, geometry, production: production ?? "(unreadable)", verdict };
  });
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${browserName}-automatic-minimum.json`), JSON.stringify(results, null, 1));
  const defects = results.filter((r) => r.verdict.startsWith("DEFECT"));
  expect(defects, JSON.stringify(defects, null, 1)).toEqual([]);
});
