import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { gotoApp } from "../support/gotoApp";
import { importDocument } from "../support/parityFixtures";
import type { EditorElementNode } from "../../src/features/editor/types/document";

/*
 * BC-17.7.D.1 (D-QA-01 / D-QA-08) — before/after comparison of the
 * multi-selection Size paths that effective sizing comparison changes.
 * Opt-in (LAYOUTRY_PERF=1), Chromium, production build. PERF_LABEL names
 * the run ("before" = Stage D 2bd26ec, "after" = D.1).
 *
 * Fixture: 1,000 Flow elements in one container, sizes rotating through
 * 50% / 10rem / Fit content / the legacy px pair, every 7th with a max-width.
 * Per run (RUNS): select N (Structure Shift-click) with the Size section
 * open → wall time to a settled Inspector, getComputedStyle calls on
 * canvas elements (total / distinct / max per element) and stylesheet
 * writes; idle 500 ms (reads must be 0); then one bulk Width write (unit →
 * rem) on N and its Undo.
 * Results: test-results/bc17-7-d1-perf/<label>.json.
 */

test.skip(!process.env.LAYOUTRY_PERF, "opt-in performance measurement (LAYOUTRY_PERF=1)");

const OUT = path.join("test-results", "bc17-7-d1-perf");
const LABEL = process.env.PERF_LABEL ?? "run";
const RUNS = 5;
const SIZES = [2, 100, 1000];
const px = (value: number) => ({ value, unit: "px" as const });
const ids = Array.from({ length: 1000 }, (_, index) => `s${index}`);

function fixture(): EditorElementNode {
  const sizes: NonNullable<EditorElementNode["size"]>[] = [
    { width: { value: 50, unit: "%" }, height: px(12) },
    { width: { value: 10, unit: "rem" }, height: px(12) },
    { width: { keyword: "fit-content" }, height: px(12) },
    { width: px(120), height: px(12) },
  ];
  return {
    id: "page-root",
    tag: "page",
    children: [
      {
        id: "holder",
        tag: "div",
        size: { width: px(802), height: { keyword: "auto" } },
        children: ids.map((id, index): EditorElementNode => ({
          id,
          htmlId: id,
          tag: "div",
          size: sizes[index % 4],
          ...(index % 7 === 0 ? { sizeConstraints: { maxWidth: 300 } } : {}),
        })),
      },
    ],
  };
}

async function instrument(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __gcs: Map<string, number>; __styleWrites: number };
    w.__gcs = new Map();
    w.__styleWrites = 0;
    const original = window.getComputedStyle.bind(window);
    window.getComputedStyle = (element: Element, pseudo?: string | null) => {
      const id = element instanceof HTMLElement && element.closest("[data-document-surface]") ? element.dataset.nodeId : undefined;
      if (id) w.__gcs.set(id, (w.__gcs.get(id) ?? 0) + 1);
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
    const w = window as unknown as { __gcs: Map<string, number>; __styleWrites: number };
    const counts = [...w.__gcs.values()];
    const out = { gcs: counts.reduce((sum, value) => sum + value, 0), distinct: counts.length, maxPerElement: Math.max(0, ...counts), styleWrites: w.__styleWrites };
    w.__gcs.clear();
    w.__styleWrites = 0;
    return out;
  });
const settle = (page: Page) => page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
const node = (page: Page, id: string) => page.locator(`[data-document-surface] [data-node-id="${id}"]`);
const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector panel" });
const stats = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const sd = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
  return { median: sorted[Math.floor(sorted.length / 2)], min: sorted[0], max: sorted[sorted.length - 1], sd: Math.round(sd) };
};

test("multi-selection Size: selection, idle and bulk Width at 2 / 100 / 1,000", async ({ page }) => {
  test.setTimeout(1_500_000);
  await instrument(page);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await gotoApp(page);
  await importDocument(page, fixture(), "s999");
  await page.getByRole("tab", { name: "Structure" }).click();
  const row = (id: string) => page.locator(`[data-structure-row-id="${id}"]`);
  const results: Record<string, unknown> = { label: LABEL };
  for (const size of SIZES) {
    const runs: Record<string, number>[] = [];
    const last = ids[size - 1];
    const width = () => node(page, "s0").evaluate((element) => window.getComputedStyle(element).width);
    for (let run = 0; run < RUNS; run++) {
      await row("s0").click();
      await settle(page);
      await counters(page);
      const started = Date.now();
      await row(last).click({ modifiers: ["Shift"] });
      await expect(inspector(page).getByText(new RegExp(`^${size} .* selected$`)).first()).toBeVisible({ timeout: 60_000 });
      const header = inspector(page).getByRole("button", { name: "Size", exact: true });
      if ((await header.getAttribute("aria-expanded")) !== "true") await header.click();
      const unit = inspector(page).getByLabel("Width unit", { exact: true });
      await expect(unit).toBeVisible();
      await settle(page);
      const selectMs = Date.now() - started;
      const selection = await counters(page);
      await page.waitForTimeout(500);
      const idle = await counters(page);
      const before = await width();
      const writeStarted = Date.now();
      await unit.selectOption("rem");
      await expect.poll(width, { timeout: 60_000 }).toBe("160px");
      await settle(page);
      const writeMs = Date.now() - writeStarted;
      const write = await counters(page);
      await page.keyboard.press("Control+z");
      await expect.poll(width, { timeout: 60_000 }).toBe(before);
      runs.push({ selectMs, selectGcs: selection.gcs, selectDistinct: selection.distinct, selectMaxPerElement: selection.maxPerElement, idleGcs: idle.gcs, writeMs, writeGcs: write.gcs, writeStyleWrites: write.styleWrites });
    }
    for (const entry of runs) expect(entry.idleGcs, "no reads while idle").toBe(0);
    results[`n${size}`] = { runs, selectMs: stats(runs.map((entry) => entry.selectMs)), writeMs: stats(runs.map((entry) => entry.writeMs)) };
    console.log(`[${LABEL}] n=${size}`, JSON.stringify(results[`n${size}`]));
  }
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${LABEL}.json`), JSON.stringify(results, null, 1));
});
