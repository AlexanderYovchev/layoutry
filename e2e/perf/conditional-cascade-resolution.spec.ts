import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { gotoApp } from "../support/gotoApp";
import { importDocument } from "../support/parityFixtures";
import type { EditorElementNode } from "../../src/features/editor/types/document";

/*
 * BC-17.7.E.1.1 — the exact conditional cascade (E1-QA-01) at scale, production build, Chromium. Opt-in
 * (LAYOUTRY_PERF=1); the same file runs against the E.1 baseline (538ade2) and this tree.
 * Fixture: 1,000 buttons in a Flex row, each with FOUR overlapping geometry rules — Hover width + background,
 * Focus flex-shrink, Active width auto, Disabled height + flex-grow (every rule accepted by format 4.5).
 * Measured: import → first painted document (ms) and the document stylesheet's rule count / text size; state
 * switching (Hover ↔ Default via the Inspector) for one selected element and a 1,000-element selection —
 * change event → next painted frame, canvas getComputedStyle calls and stylesheet rule writes per switch.
 * The pointer is kept off the canvas while switching (BC-17.7.E note).
 * Results: $LAYOUTRY_PERF_OUT/<LAYOUTRY_PERF_LABEL>.json.
 */

test.skip(!process.env.LAYOUTRY_PERF, "opt-in performance measurement (LAYOUTRY_PERF=1)");

const OUT = process.env.LAYOUTRY_PERF_OUT ?? path.join("test-results", "bc17-7-e11-perf");
const LABEL = process.env.LAYOUTRY_PERF_LABEL ?? "run";
const SWITCHES = 20;
const px = (value: number) => ({ value, unit: "px" as const });
const ids = Array.from({ length: 1000 }, (_, index) => `c${index}`);

function fixture(): EditorElementNode {
  return {
    id: "page-root",
    tag: "page",
    children: [
      {
        id: "holder",
        tag: "div",
        size: { width: px(802), height: { keyword: "auto" } },
        flowLayout: { display: "flex", flex: { direction: "row", wrap: "wrap", justifyContent: "start", alignItems: "start", rowGap: 0, columnGap: 0 } },
        children: ids.map(
          (id): EditorElementNode => ({
            id,
            htmlId: id,
            tag: "button",
            text: "Go",
            size: { width: px(60), height: px(12) },
            styleRules: [
              { id: `${id}-h`, target: "element", condition: { self: ["hover"] }, groups: { size: { width: px(70) }, background: { color: "#1d4ed8" } } },
              { id: `${id}-f`, target: "element", condition: { self: ["focus"] }, groups: { flexChild: { shrink: 2 } } },
              { id: `${id}-a`, target: "element", condition: { self: ["active"] }, groups: { size: { width: { keyword: "auto" } } } },
              { id: `${id}-d`, target: "element", condition: { self: ["disabled"] }, groups: { size: { height: px(14) }, flexChild: { grow: 1 } } },
            ],
          }),
        ),
      },
    ],
  };
}

async function instrument(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __gcs: number; __styleWrites: number };
    w.__gcs = 0;
    w.__styleWrites = 0;
    const original = window.getComputedStyle.bind(window);
    window.getComputedStyle = (element: Element, pseudo?: string | null) => {
      if (element instanceof HTMLElement && element.closest("[data-document-surface]")) w.__gcs += 1;
      return original(element, pseudo);
    };
    const sheet = CSSStyleSheet.prototype;
    const insertRule = sheet.insertRule;
    const deleteRule = sheet.deleteRule;
    sheet.insertRule = function (this: CSSStyleSheet, rule: string, index?: number) {
      w.__styleWrites += 1;
      return insertRule.call(this, rule, index);
    };
    sheet.deleteRule = function (this: CSSStyleSheet, index: number) {
      w.__styleWrites += 1;
      return deleteRule.call(this, index);
    };
  });
}
const counters = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __gcs: number; __styleWrites: number };
    const out = { gcs: w.__gcs, styleWrites: w.__styleWrites };
    w.__gcs = 0;
    w.__styleWrites = 0;
    return out;
  });
const node = (page: Page, id: string) => page.locator(`[data-document-surface] [data-node-id="${id}"]`);
const inspector = (page: Page) => page.locator("[data-inspector-palette]").first();
const summary = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  return { samples: values.length, median: Math.round(at(0.5) * 10) / 10, p95: Math.round(at(0.95) * 10) / 10, min: Math.round(sorted[0] * 10) / 10, max: Math.round(sorted[sorted.length - 1] * 10) / 10 };
};
async function switchStates(page: Page, forcedId: string) {
  const select = inspector(page).getByLabel("Styling state");
  await select.waitFor();
  const latencies: number[] = [];
  const gcs: number[] = [];
  const writes: number[] = [];
  for (let run = 0; run < SWITCHES; run += 1) {
    const label = run % 2 === 0 ? "Hover" : "Default";
    const value = await select.evaluate(
      (element, wanted) => (element instanceof HTMLSelectElement ? ([...element.options].find((option) => option.textContent === wanted)?.value ?? "") : ""),
      label,
    );
    await counters(page);
    const ms = await select.evaluate(
      (element, next) =>
        new Promise<number>((resolve) => {
          if (!(element instanceof HTMLSelectElement)) return resolve(-1);
          const start = performance.now();
          element.value = next;
          element.dispatchEvent(new Event("change", { bubbles: true }));
          requestAnimationFrame(() => setTimeout(() => resolve(performance.now() - start), 0));
        }),
      value,
    );
    if (label === "Hover") await expect(node(page, forcedId)).toHaveAttribute("data-ly-force", "hover");
    else await expect(node(page, forcedId)).not.toHaveAttribute("data-ly-force");
    const counted = await counters(page);
    latencies.push(ms);
    gcs.push(counted.gcs);
    writes.push(counted.styleWrites);
  }
  return { latencyMs: summary(latencies), canvasGetComputedStylePerSwitch: summary(gcs), stylesheetWritesPerSwitch: summary(writes), raw: latencies.map((value) => Math.round(value * 10) / 10) };
}

/** The document stylesheet(s) of the canvas: rule count and text size. */
const sheetStats = (page: Page) =>
  page.evaluate(() => {
    let rules = 0;
    let bytes = 0;
    for (const sheet of [...document.styleSheets]) {
      const owner = sheet.ownerNode;
      if (!(owner instanceof Element) || !owner.matches("style[data-ly-document-styles]")) continue;
      for (const rule of [...sheet.cssRules]) {
        rules += 1;
        bytes += rule.cssText.length;
      }
    }
    return { rules, bytes };
  });

test("BC-17.7.E.1.1 perf: four overlapping geometry rules per element — import, sheet size and state switching, 1 and 1,000 elements", async ({ page }) => {
  test.setTimeout(900_000);
  await instrument(page);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await gotoApp(page);
  const results: Record<string, unknown> = { label: LABEL, elements: ids.length, rulesPerElement: 4, switches: SWITCHES };
  const importStarted = Date.now();
  await importDocument(page, fixture(), "c999");
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0))));
  results.importToPaintMs = Date.now() - importStarted;
  results.sheet = await sheetStats(page);

  await node(page, "c500").scrollIntoViewIfNeeded();
  await node(page, "c500").click({ position: { x: 2, y: 2 } });
  await page.mouse.move(2, 2);
  results.switchOne = await switchStates(page, "c500");

  await page.getByRole("tab", { name: "Structure" }).click();
  const row = (id: string) => page.locator(`[data-structure-row-id="${id}"]`);
  await row("c0").click();
  const selectStarted = Date.now();
  await row("c999").click({ modifiers: ["Shift"] });
  await expect(inspector(page).getByText(/^1000 .* selected$/).first()).toBeVisible({ timeout: 60_000 });
  results.selectThousandMs = Date.now() - selectStarted;
  results.switchThousand = await switchStates(page, "c999");

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${LABEL}.json`), JSON.stringify(results, null, 1));
  console.log(JSON.stringify(results));
});
