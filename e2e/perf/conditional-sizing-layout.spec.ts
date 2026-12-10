import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { gotoApp } from "../support/gotoApp";
import { importDocument } from "../support/parityFixtures";
import type { EditorElementNode } from "../../src/features/editor/types/document";

/*
 * BC-17.7.E — conditional sizing and layout cost on ~1,000 Flow elements, production build, Chromium.
 * Opt-in (LAYOUTRY_PERF=1). The same file runs against the pre-Stage-E baseline (f9a3a6c) and this tree.
 * Fixture: one container of 1,000 elements, each with a Hover rule holding a width (size group) and a
 * background, inside a Flex row so the rule's Flex-item grow is live too (format 4.5 accepted these groups in
 * rules before Stage E — persisted only — so the baseline imports the same file).
 * Measured:
 * - State switching (Hover ↔ Default via the Inspector's Styling state): change event → next painted frame,
 *   for one selected element and for a 1,000-element selection (SWITCHES each), with the canvas
 *   getComputedStyle calls and stylesheet rule writes per switch (invalidation scope: forcing a state writes
 *   attributes, never the stylesheet).
 * - Conditional Width write in Hover (new in Stage E; skipped where the control is absent, i.e. at baseline):
 *   one element and all 1,000 — Enter → the committed width renders from the stylesheet (no live inline
 *   override left), rule writes, then one Undo.
 * The pointer is kept off the canvas while switching (see the note at the one-element selection).
 * Results: $LAYOUTRY_PERF_OUT/<LAYOUTRY_PERF_LABEL>.json.
 */

test.skip(!process.env.LAYOUTRY_PERF, "opt-in performance measurement (LAYOUTRY_PERF=1)");

const OUT = process.env.LAYOUTRY_PERF_OUT ?? path.join("test-results", "bc17-7-e-perf");
const LABEL = process.env.LAYOUTRY_PERF_LABEL ?? "run";
const SWITCHES = 20;
const WRITE_RUNS = 3;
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
            tag: "div",
            size: { width: px(60), height: px(12) },
            styleRules: [
              { id: `${id}-h`, target: "element", condition: { self: ["hover"] }, groups: { size: { width: px(70) }, background: { color: "#1d4ed8" } } },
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
/** The committed width: rendered from the document stylesheet, no live inline override left. */
const committedWidthOf = (page: Page, id: string) =>
  node(page, id).evaluate((element) => (element instanceof HTMLElement && element.style.width === "" ? element.getBoundingClientRect().width : -1));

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

async function chooseState(page: Page, label: string) {
  await inspector(page).getByLabel("Styling state").selectOption({ label });
}

async function conditionalWidth(page: Page, lastId: string) {
  await chooseState(page, "Hover");
  const header = inspector(page).getByRole("button", { name: "Size", exact: true });
  if ((await header.getAttribute("aria-expanded")) !== "true") await header.click();
  const width = inspector(page).getByLabel("Width", { exact: true });
  if ((await width.count()) === 0) return { skipped: "no Width control in a state (pre-Stage-E)" };
  const runs: Record<string, number>[] = [];
  for (let run = 0; run < WRITE_RUNS; run += 1) {
    const target = 90 + run;
    await width.click();
    // Typing already writes the state rule live (a stylesheet rule, never inline); Enter commits it. Timed from
    // the typing, so the measurement covers the whole edit.
    await counters(page);
    const started = Date.now();
    await width.fill(String(target));
    await width.press("Enter");
    await expect.poll(() => committedWidthOf(page, lastId), { timeout: 60_000 }).toBe(target);
    const writeMs = Date.now() - started;
    const write = await counters(page);
    const undoStarted = Date.now();
    await page.keyboard.press("Control+z");
    await expect.poll(() => committedWidthOf(page, lastId), { timeout: 60_000 }).toBe(70);
    const undoMs = Date.now() - undoStarted;
    const undo = await counters(page);
    runs.push({ writeMs, undoMs, writeStylesheetWrites: write.styleWrites, undoStylesheetWrites: undo.styleWrites });
  }
  await chooseState(page, "Default");
  return { runs, writeMs: summary(runs.map((entry) => entry.writeMs)), undoMs: summary(runs.map((entry) => entry.undoMs)) };
}

test("BC-17.7.E perf: state switching and conditional Width, 1 and 1,000 elements", async ({ page }) => {
  test.setTimeout(900_000);
  await instrument(page);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await gotoApp(page);
  await importDocument(page, fixture(), "c999");
  const results: Record<string, unknown> = { label: LABEL, elements: ids.length, switches: SWITCHES, writeRuns: WRITE_RUNS };

  // One element.
  await node(page, "c500").scrollIntoViewIfNeeded();
  await node(page, "c500").click({ position: { x: 2, y: 2 } });
  // Off the canvas: a click at (2, 2) leaves the pointer on the nw resize handle, and in a state (OD-1: no
  // handles) the element under the pointer changes on every switch — the canvas's pointer hover then re-renders
  // the document tree (pre-existing). The switch itself is measured, not that hover change.
  await page.mouse.move(2, 2);
  results.switchOne = await switchStates(page, "c500");
  results.widthOne = await conditionalWidth(page, "c500");

  // 1,000 elements (Structure Shift-click, as the Stage D bulk measurement).
  await page.getByRole("tab", { name: "Structure" }).click();
  const row = (id: string) => page.locator(`[data-structure-row-id="${id}"]`);
  await row("c0").click();
  const selectStarted = Date.now();
  await row("c999").click({ modifiers: ["Shift"] });
  await expect(inspector(page).getByText(/^1000 .* selected$/).first()).toBeVisible({ timeout: 60_000 });
  results.selectThousandMs = Date.now() - selectStarted;
  results.switchThousand = await switchStates(page, "c999");
  results.widthThousand = await conditionalWidth(page, "c999");

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${LABEL}.json`), JSON.stringify(results, null, 1));
  console.log(JSON.stringify(results));
});
