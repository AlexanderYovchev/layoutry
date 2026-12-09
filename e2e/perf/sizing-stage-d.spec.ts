import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { gotoApp } from "../support/gotoApp";
import { importDocument } from "../support/parityFixtures";
import type { EditorElementNode } from "../../src/features/editor/types/document";

/*
 * BC-17.7.D — responsiveness of advanced sizing on ~1,000 Flow elements.
 * Opt-in (LAYOUTRY_PERF=1), Chromium, production build.
 *
 * Fixture: one container holding 1,000 Flow elements whose sizes rotate
 * through 50% / 10rem / Fit content / the legacy px pair (so a bulk Width
 * write meets every representation).
 * Measured, each repeated (RUNS):
 * - Resize of an element in the middle: pointer-down → first painted move
 *   (the one probe pass at pointer-down), getComputedStyle calls DURING
 *   the drag (at most the live Inspector's 2 per move: the probe never
 *   runs per move) and stylesheet
 *   writes during the drag (must be 0: the live override is inline), then
 *   pointer-up → committed declaration.
 * - Bulk Width on all 1,000 (Structure Shift-click, Size → Width unit rem):
 *   selection wall time, write wall time until the last element renders,
 *   and one Undo step back.
 * BC-17.7.D.1.1: canvas getBoundingClientRect calls are counted too (the
 * probe and the release-time check read geometry that way), and the reads
 * at pointer-up (the release check, before the next frame) are reported
 * separately from the probe (pointer-down) and the drag (the Inspector).
 * Results: test-results/bc17-7-d-perf/<name>.json.
 */

test.skip(!process.env.LAYOUTRY_PERF, "opt-in performance measurement (LAYOUTRY_PERF=1)");

const OUT = path.join("test-results", "bc17-7-d-perf");
const RUNS = 5;
const DRAG_MOVES = 20;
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
        children: ids.map((id, index): EditorElementNode => ({ id, htmlId: id, tag: "div", size: sizes[index % 4] })),
      },
    ],
  };
}

async function instrument(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __gcs: number; __styleWrites: number; __rects: number };
    w.__gcs = 0;
    w.__styleWrites = 0;
    w.__rects = 0;
    const rect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      if (this instanceof HTMLElement && this.closest("[data-document-surface]")) w.__rects += 1;
      return rect.call(this);
    };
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
const counters = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __gcs: number; __styleWrites: number; __rects: number };
  const out = { gcs: w.__gcs, styleWrites: w.__styleWrites, rects: w.__rects };
  w.__gcs = 0;
  w.__styleWrites = 0;
  w.__rects = 0;
  return out;
});
const frame = (page: Page) => page.evaluate(() => new Promise<number>((resolve) => requestAnimationFrame(() => resolve(performance.now()))));
const node = (page: Page, id: string) => page.locator(`[data-document-surface] [data-node-id="${id}"]`);
const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector panel" });
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

test("1,000 Flow elements: resize probe/drag and bulk Width", async ({ page }) => {
  test.setTimeout(900_000);
  await instrument(page);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await gotoApp(page);
  await importDocument(page, fixture(), "s999");
  const results: { resize?: unknown; resizePx?: unknown; bulkWidth?: unknown } = {};

  // --- Resize (s500 is 50%: unit preserved; s503 is 120px — BC-17.7.D.1.2 (D11-OI-1) verifies px at release
  // too; each run is undone so the start is identical).
  const widthOf = (id: string) => node(page, id).evaluate((element) => window.getComputedStyle(element).width);
  async function measureResize(target: string) {
  const resize: Record<string, number>[] = [];
  // The holder is capped by the page sheet (containment), so the start width is measured, not assumed.
  const start = await widthOf(target);
  for (let run = 0; run < RUNS; run++) {
    await node(page, target).scrollIntoViewIfNeeded();
    // Inside the box, clear of the corner handles of the (already) selected element.
    await node(page, target).click({ position: { x: 40, y: 6 } });
    const handle = page.locator('[data-resize-handle="e"]');
    await expect(handle).toBeVisible();
    const rect = await handle.boundingBox();
    if (!rect) throw new Error("no handle");
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    await page.mouse.move(x, y);
    await counters(page);
    const down = await page.evaluate(() => performance.now());
    await page.mouse.down();
    await page.mouse.move(x + 4, y);
    const firstPaint = await frame(page);
    const probe = await counters(page);
    for (let step = 1; step <= DRAG_MOVES; step++) await page.mouse.move(x + 4 + step * 4, y);
    await frame(page);
    const during = await counters(page);
    const upStarted = Date.now();
    const upAt = await page.evaluate(() => performance.now());
    await page.mouse.up();
    // The release (pointer-up handler and its commit render), before the polling below reads anything itself.
    const releaseFrame = await frame(page);
    const release = await counters(page);
    await expect.poll(() => widthOf(target)).not.toBe(start);
    const commitMs = Date.now() - upStarted;
    resize.push({
      pointerDownToFirstFrameMs: Math.round(firstPaint - down),
      probeGetComputedStyle: probe.gcs,
      probeRects: probe.rects,
      dragGetComputedStyle: during.gcs,
      dragRects: during.rects,
      dragStyleWrites: during.styleWrites,
      releaseGetComputedStyle: release.gcs,
      releaseRects: release.rects,
      releaseStyleWrites: release.styleWrites,
      // pointer-up → the next painted frame (the release handler, its verification and the commit render).
      releaseToFrameMs: Math.round(releaseFrame - upAt),
      commitMs,
    });
    await page.keyboard.press("Control+z");
    await expect.poll(() => widthOf(target)).toBe(start);
  }
  return {
    runs: resize,
    medianFirstFrameMs: median(resize.map((entry) => entry.pointerDownToFirstFrameMs)),
    medianReleaseToFrameMs: median(resize.map((entry) => entry.releaseToFrameMs)),
    medianCommitMs: median(resize.map((entry) => entry.commitMs)),
  };
  }
  const relative = await measureResize("s500");
  const pxRuns = await measureResize("s503");
  results.resize = relative;
  results.resizePx = pxRuns;
  for (const entry of [...relative.runs, ...pxRuns.runs]) {
    // The resize probe never runs per move. The only reads during the drag are the live Inspector's two
    // pre-existing measurements (useRenderedPaddings, useRenderedTypography: one each per painted frame,
    // attributed by a dev-build stack capture); a per-move probe would add ≥ 8 reads per axis.
    expect(entry.dragGetComputedStyle, "no resize measurement during the drag").toBeLessThanOrEqual(2 * DRAG_MOVES);
    expect(entry.dragStyleWrites, "no stylesheet write during the drag").toBe(0);
  }

  // --- Bulk Width on all 1,000.
  await page.getByRole("tab", { name: "Structure" }).click();
  const row = (id: string) => page.locator(`[data-structure-row-id="${id}"]`);
  const bulk: Record<string, number>[] = [];
  for (let run = 0; run < Math.min(RUNS, 3); run++) {
    await row("s0").click();
    const selectStarted = Date.now();
    await row("s999").click({ modifiers: ["Shift"] });
    await expect(inspector(page).getByText(/^1000 .* selected$/).first()).toBeVisible({ timeout: 60_000 });
    const header = inspector(page).getByRole("button", { name: "Size", exact: true });
    if ((await header.getAttribute("aria-expanded")) !== "true") await header.click();
    const unit = inspector(page).getByLabel("Width unit", { exact: true });
    await expect(unit).toBeVisible();
    const selectMs = Date.now() - selectStarted;
    await counters(page);
    const writeStarted = Date.now();
    await unit.selectOption("rem");
    await expect.poll(() => node(page, "s999").evaluate((element) => window.getComputedStyle(element).width), { timeout: 60_000 }).toBe("160px");
    const writeMs = Date.now() - writeStarted;
    const write = await counters(page);
    const undoStarted = Date.now();
    await page.keyboard.press("Control+z");
    await expect.poll(() => node(page, "s999").evaluate((element) => window.getComputedStyle(element).width), { timeout: 60_000 }).toBe("120px");
    bulk.push({ selectMs, writeMs, undoMs: Date.now() - undoStarted, writeStyleWrites: write.styleWrites });
  }
  results.bulkWidth = { runs: bulk, medianWriteMs: median(bulk.map((entry) => entry.writeMs)) };
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "sizing.json"), JSON.stringify(results, null, 1));
  console.log(JSON.stringify(results));
});
