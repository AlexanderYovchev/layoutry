import fs from "node:fs";
import path from "node:path";
import { expect, test, type CDPSession, type Page } from "@playwright/test";
import { gotoApp } from "../support/gotoApp";
import { importDocument } from "../support/parityFixtures";
import type { EditorElementNode } from "../../src/features/editor/types/document";

/*
 * BC-17.7.C.1 (C-QA-01) — browser-side responsiveness of the effective
 * multi-selection Content Layout / Grid item comparison on ~1,000
 * elements. Opt-in (LAYOUTRY_PERF=1), Chromium, production build.
 *
 * Fixtures (1,000 elements each, settings alternate so the selection is
 * never uniform and the bulk sections render):
 * - "containers": 1,000 childless Grid containers (gaps 16px / 1rem and
 *   10% / 40px, 2 / 3 columns, centred / default items).
 * - "items": one Grid with 999 items (alternating placement, order and
 *   self alignment).
 * Selection: click the first Structure row, Shift-click row N (2, 10, 100,
 * 1,000 / 999). Measured per step: wall time to a settled Inspector (two
 * frames), CDP main-thread time, getComputedStyle calls (total, distinct
 * elements, max per element), and mutations of any <style> element (the
 * canvas stylesheet must not recompile on a selection change). Then one
 * bulk edit on the whole selection: wall time until the last element
 * renders it, and the <style> mutations it causes.
 * Results: test-results/bc17-7-c1-perf/<fixture>.json.
 */

test.skip(!process.env.LAYOUTRY_PERF, "opt-in performance measurement (LAYOUTRY_PERF=1)");

const OUT = path.join("test-results", "bc17-7-c1-perf");
const px = (value: number) => ({ value, unit: "px" as const });

function containers(): EditorElementNode {
  return {
    id: "page-root",
    tag: "page",
    children: Array.from({ length: 1000 }, (_, index): EditorElementNode => ({
      id: `g${index}`,
      tag: "div",
      size: { width: px(index % 4 === 0 ? 402 : 302), height: px(40) },
      flowLayout: {
        display: "grid",
        grid: {
          columns: index % 2 === 0 ? 2 : 3,
          rows: "auto",
          rowGap: index % 2 === 0 ? 16 : { value: 1, unit: "rem" },
          columnGap: index % 3 === 0 ? { value: 10, unit: "%" } : 40,
          ...(index % 5 === 0 ? { justifyItems: "center" as const } : {}),
        },
      },
      children: [],
    })),
  };
}

function items(): EditorElementNode {
  return {
    id: "page-root",
    tag: "page",
    children: [
      {
        id: "grid",
        tag: "div",
        flowLayout: { display: "grid", grid: { columns: 4, rows: "auto", rowGap: 4, columnGap: 4, justifyItems: "start" } },
        children: Array.from({ length: 999 }, (_, index): EditorElementNode => ({
          id: `i${index}`,
          tag: "div",
          size: { width: px(30), height: px(12) },
          ...(index % 2 === 0 ? { gridChild: { columnStart: (index % 4) + 1, columnSpan: 1, rowStart: "auto" as const, rowSpan: 1, ...(index % 4 === 0 ? { order: 1 } : {}) } } : {}),
        })),
      },
    ],
  };
}

type Metrics = Record<string, number>;
async function metrics(cdp: CDPSession): Promise<Metrics> {
  const { metrics: list } = await cdp.send("Performance.getMetrics");
  return Object.fromEntries(list.map((entry) => [entry.name, entry.value]));
}

/** Counts getComputedStyle calls per canvas node and stylesheet writes (CSSOM rule inserts/deletes and <style> mutations). */
async function instrument(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __gcs: Map<string, number>; __styleMutations: number };
    w.__gcs = new Map();
    w.__styleMutations = 0;
    const original = window.getComputedStyle.bind(window);
    window.getComputedStyle = (element: Element, pseudo?: string | null) => {
      const id = element instanceof HTMLElement && element.closest("[data-document-surface]") ? element.dataset.nodeId : undefined;
      if (id) w.__gcs.set(id, (w.__gcs.get(id) ?? 0) + 1);
      return original(element, pseudo);
    };
    // The canvas stylesheet is written through the CSSOM (styleSheetHost: insertRule/deleteRule), invisible to a MutationObserver.
    const sheet = CSSStyleSheet.prototype;
    const insertRule = sheet.insertRule;
    const deleteRule = sheet.deleteRule;
    sheet.insertRule = function (this: CSSStyleSheet, rule: string, index?: number) {
      w.__styleMutations += 1;
      return insertRule.call(this, rule, index);
    };
    sheet.deleteRule = function (this: CSSStyleSheet, index: number) {
      w.__styleMutations += 1;
      return deleteRule.call(this, index);
    };
    // <style> text changes (any other stylesheet writer).
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        const target = record.target instanceof Element ? record.target : record.target.parentElement;
        if (target?.closest("style") || [...record.addedNodes, ...record.removedNodes].some((node) => node.nodeName === "STYLE")) w.__styleMutations += 1;
      }
    });
    document.addEventListener("DOMContentLoaded", () => observer.observe(document, { subtree: true, childList: true, characterData: true }));
  });
}

async function resetCounters(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __gcs: Map<string, number>; __styleMutations: number };
    w.__gcs.clear();
    w.__styleMutations = 0;
  });
}

async function readCounters(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as { __gcs: Map<string, number>; __styleMutations: number };
    const counts = [...w.__gcs.values()];
    return { getComputedStyleCalls: counts.reduce((sum, value) => sum + value, 0), distinctElements: counts.length, maxPerElement: Math.max(0, ...counts), styleMutations: w.__styleMutations };
  });
}

const settle = (page: Page) => page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
const row = (page: Page, id: string) => page.locator(`[data-structure-row-id="${id}"]`);
const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector panel" });

async function measureFixture(page: Page, name: string, document: EditorElementNode, ids: string[], sizes: number[], edit: { section: string; group: string; option: string; property: string; expected: string }) {
  await instrument(page);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await gotoApp(page);
  await importDocument(page, document, ids[ids.length - 1]);
  console.log(`[${name}] imported`);
  await page.getByRole("tab", { name: "Structure" }).click();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  const results: Record<string, unknown>[] = [];
  for (const size of sizes) {
    // Single selection first, so every step is a fresh multi-selection.
    await row(page, ids[0]).click();
    await settle(page);
    await resetCounters(page);
    const before = await metrics(cdp);
    const started = Date.now();
    await row(page, ids[size - 1]).click({ modifiers: ["Shift"] });
    await expect(inspector(page).getByText(new RegExp(`^${size} .* selected$`)).first()).toBeVisible({ timeout: 60_000 });
    const header = inspector(page).getByRole("button", { name: edit.section, exact: true });
    if ((await header.getAttribute("aria-expanded")) !== "true") await header.click();
    await expect(inspector(page).getByRole("group", { name: edit.group, exact: true })).toBeVisible();
    await settle(page);
    const selectMs = Date.now() - started;
    const after = await metrics(cdp);
    console.log(`[${name}] size ${size}: selected in ${selectMs} ms`);
    const selection = { ...(await readCounters(page)), wallMs: selectMs, taskMs: Math.round((after.TaskDuration - before.TaskDuration) * 1000), scriptMs: Math.round((after.ScriptDuration - before.ScriptDuration) * 1000), layoutMs: Math.round((after.LayoutDuration - before.LayoutDuration) * 1000) };

    // Idle: no measurement while nothing changes.
    await resetCounters(page);
    await page.waitForTimeout(500);
    const idle = await readCounters(page);

    // One bulk edit on the whole selection.
    await resetCounters(page);
    const editBefore = await metrics(cdp);
    const editStarted = Date.now();
    await inspector(page).getByRole("group", { name: edit.group, exact: true }).getByRole("button", { name: edit.option, exact: true }).click();
    const last = ids[size - 1];
    await expect.poll(() => page.locator(`[data-document-surface] [data-node-id="${last}"]`).evaluate((element, property) => getComputedStyle(element).getPropertyValue(property), edit.property), { timeout: 60_000 }).toBe(edit.expected);
    await settle(page);
    const editMs = Date.now() - editStarted;
    const editAfter = await metrics(cdp);
    console.log(`[${name}] size ${size}: edited in ${editMs} ms`);
    const editResult = { ...(await readCounters(page)), wallMs: editMs, taskMs: Math.round((editAfter.TaskDuration - editBefore.TaskDuration) * 1000) };
    // Undo restores the selection's previous values in one step.
    await page.keyboard.press("Control+z");
    await expect.poll(() => page.locator(`[data-document-surface] [data-node-id="${last}"]`).evaluate((element, property) => getComputedStyle(element).getPropertyValue(property), edit.property), { timeout: 60_000 }).not.toBe(edit.expected);
    results.push({ size, selection, idle, edit: editResult });
  }
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify(results, null, 1));
  return results;
}

test("1,000 Grid containers: selection, idle and one bulk edit", async ({ page }) => {
  test.setTimeout(900_000);
  const ids = Array.from({ length: 1000 }, (_, index) => `g${index}`);
  const results = await measureFixture(page, "containers", containers(), ids, [2, 10, 100, 1000], { section: "Content Layout", group: "Align items", option: "Center", property: "align-items", expected: "center" });
  for (const result of results) expect((result.idle as { getComputedStyleCalls: number }).getComputedStyleCalls).toBe(0);
});

test("999 Grid items: selection, idle and one bulk edit", async ({ page }) => {
  test.setTimeout(900_000);
  const ids = Array.from({ length: 999 }, (_, index) => `i${index}`);
  const results = await measureFixture(page, "items", items(), ids, [2, 10, 100, 999], { section: "Grid item", group: "Justify self", option: "Center", property: "justify-self", expected: "center" });
  for (const result of results) expect((result.idle as { getComputedStyleCalls: number }).getComputedStyleCalls).toBe(0);
});
