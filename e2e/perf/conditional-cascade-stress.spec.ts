import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { gotoApp } from "../support/gotoApp";
import { importDocument } from "../support/parityFixtures";
import { stressDocument, type StressMode } from "./conditionalCascadeStressFixture";

/*
 * BC-17.7.E.1.2 (E11-QA-03) — the conditional cascade stress fixture in the browser, production build,
 * Chromium. Opt-in (LAYOUTRY_PERF=1); the same file runs against 1723fec (E.1.1) and this tree.
 * Fixture (conditionalCascadeStressFixture.ts): checkboxes with 20 own condition layers and 9 parent Grid
 * layers each — "realistic" (×20) and "pathological" (×3). Measured: import → first painted document (ms),
 * the document stylesheet's rule count / text size, and state switching (Hover ↔ Default via the Inspector,
 * the last checkbox selected): change event → next painted frame, canvas getComputedStyle calls and
 * stylesheet rule writes per switch. The pointer is kept off the canvas while switching.
 * Results: $LAYOUTRY_PERF_OUT/<LAYOUTRY_PERF_LABEL>.json.
 */

test.skip(!process.env.LAYOUTRY_PERF, "opt-in performance measurement (LAYOUTRY_PERF=1)");

const OUT = process.env.LAYOUTRY_PERF_OUT ?? path.join("test-results", "bc17-7-e112-perf");
const LABEL = process.env.LAYOUTRY_PERF_LABEL ?? "run";
const SWITCHES = 20;
const COPIES: Readonly<Record<StressMode, number>> = { realistic: 20, pathological: 3 };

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

for (const mode of ["realistic", "pathological"] as const)
  test(`BC-17.7.E.1.2 perf: stress fixture (${mode}) — import, sheet size and state switching`, async ({ page }) => {
    test.setTimeout(900_000);
    await instrument(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await gotoApp(page);
    const copies = COPIES[mode];
    const last = `x${copies - 1}`;
    const results: Record<string, unknown> = { label: LABEL, mode, copies, layersPerCheckbox: 29, switches: SWITCHES };
    const importStarted = Date.now();
    await importDocument(page, stressDocument(copies, mode), last);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0))));
    results.importToPaintMs = Date.now() - importStarted;
    results.sheet = await sheetStats(page);
    await node(page, last).scrollIntoViewIfNeeded();
    await node(page, last).click({ position: { x: 2, y: 2 } });
    await page.mouse.move(2, 2);
    results.switchOne = await switchStates(page, last);
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, `${LABEL}-${mode}.json`), JSON.stringify(results, null, 1));
    console.log(JSON.stringify(results));
  });
