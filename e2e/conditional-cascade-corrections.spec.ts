import fs from "node:fs";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { gotoApp } from "./support/gotoApp";
import { canvasNode } from "./support/inspector";
import { importDocument } from "./support/parityFixtures";
import { installDeclaredStyle } from "./support/declaredStyle";
import { exportHtmlCss } from "../src/features/export/utils/exportHtmlCss";
import type { EditorElementNode } from "../src/features/editor/types/document";
import type { StyleRule } from "../src/features/editor/types/styleRules";

/*
 * BC-17.7.E.1 — the cascade corrections in a real browser (Chromium, Firefox, WebKit; production build), read
 * as RENDERED geometry in Design (forced state), Preview (real pointer) and the exported page:
 * 1. E-QA-01 physical / logical: a checked checkbox — Hover sets inline-size 48px, Checked sets width 36px. With
 *    both active the merged element's logical size wins (as in Default): 48px. Before: Checked's later width won.
 * 2. E-QA-03: a Grid's Hover justify-items:center reaches its auto-width child (no Default 100% fill): the child
 *    shrinks to its content. Before: it kept filling its column.
 * 3. E-QA-05: a grid item's named area in a (parent hover) state places it in that area. Before: longhand
 *    resets printed after grid-area cancelled it.
 * Evidence: test-results/bc17-7-e1/<browser>.json.
 */

test.beforeEach(({ page }) => installDeclaredStyle(page));

const OUT = path.join("test-results", "bc17-7-e1");
const px = (value: number) => ({ value, unit: "px" as const });
const ZERO = { padding: { top: 0, right: 0, bottom: 0, left: 0 }, margin: { top: 0, right: 0, bottom: 12, left: 0 } };
const rule = (id: string, condition: StyleRule["condition"], groups: StyleRule["groups"]): StyleRule => ({ id, target: "element", condition, groups });
const HOVER = { self: ["hover" as const] };
const PARENT_HOVER = { ancestor: { scope: { kind: "parent" as const }, atom: "hover" as const } };

const DOC: EditorElementNode = {
  id: "page-root",
  tag: "page",
  children: [
    {
      id: "lc",
      htmlId: "lc",
      tag: "input",
      inputType: "checkbox",
      checked: true,
      spacing: ZERO,
      size: { width: px(24), height: px(24) },
      styleRules: [rule("lc-h", HOVER, { logicalSize: { inlineSize: px(48) } }), rule("lc-c", { self: ["checked"] }, { size: { width: px(36) } })],
    },
    {
      id: "gp",
      htmlId: "gp",
      tag: "div",
      spacing: ZERO,
      background: { color: "#e0e7ff" },
      size: { width: px(400), height: px(60) },
      flowLayout: { display: "grid", grid: { columns: 2, rows: 1, columnGap: 0, rowGap: 0 } },
      styleRules: [rule("gp-h", HOVER, { flowLayout: { grid: { justifyItems: "center" } } })],
      children: [{ id: "gc", htmlId: "gc", tag: "p", text: "Hi", spacing: ZERO, background: { color: "#fde68a" } }],
    },
    {
      id: "ag",
      htmlId: "ag",
      tag: "div",
      spacing: ZERO,
      background: { color: "#dcfce7" },
      size: { width: px(600), height: px(200) },
      flowLayout: {
        display: "grid",
        grid: { columns: 3, rows: 2, columnGap: 0, rowGap: 0, areas: [["hero", "hero", "side"], ["foot", "foot", "foot"]] },
      },
      children: [
        {
          id: "ac",
          htmlId: "ac",
          tag: "div",
          spacing: ZERO,
          background: { color: "#fca5a5" },
          styleRules: [rule("ac-ph", PARENT_HOVER, { gridChild: { area: "side", columnStart: "auto", columnSpan: 1, rowStart: "auto", rowSpan: 1 } })],
        },
      ],
    },
  ],
};

const inspector = (page: Page) => page.locator("[data-inspector-palette]").first();
const chooseState = (page: Page, label: string) => inspector(page).getByLabel("Styling state").selectOption({ label });
async function rect(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("no box");
  return box;
}
const near = (actual: number, expected: number, label: string) => expect(Math.abs(actual - expected), `${label}: ${actual} ≈ ${expected}`).toBeLessThan(1);

/** The three measurements, relative to each case's own container, read the same way on every surface. */
/** The area item's x offset from its grid's CONTENT box (the grid's own border excluded). */
const areaOffset = async (locate: (id: string) => Locator) =>
  Math.round((await rect(locate("ac"))).x - (await locate("ag").evaluate((el) => el.getBoundingClientRect().left + el.clientLeft)));
/** Where the "side" area (third of three equal columns) starts in that content box. */
const sideColumnX = (locate: (id: string) => Locator) => locate("ag").evaluate((el) => Math.round((el.clientWidth * 2) / 3));

async function measure(locate: (id: string) => Locator) {
  return {
    checkboxWidth: Math.round((await rect(locate("lc"))).width),
    gridChildWidth: Math.round((await rect(locate("gc"))).width),
    /** Half the grid's content box (its default border is excluded): the column the child fills at rest. */
    gridColumnWidth: Math.round(await locate("gp").evaluate((el) => el.clientWidth / 2)),
    areaItemOffsetX: await areaOffset(locate),
    sideColumnX: await sideColumnX(locate),
  };
}

test("BC-17.7.E.1: overlap, parent alignment and named-area corrections render alike in Design, Preview and Export", async ({ page, browserName }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1600, height: 1400 });
  await gotoApp(page);
  await importDocument(page, DOC, "ac");
  const evidence: Record<string, unknown> = { browserName };

  // Default: Checked (from the markup) gives 36px; the grid child fills its column (half the 400px grid's content box); the area item sits in cell 1.
  const atRest = await measure((id) => canvasNode(page, id));
  expect(atRest.checkboxWidth).toBe(36);
  expect(atRest.gridChildWidth).toBe(atRest.gridColumnWidth);
  expect(atRest.gridColumnWidth).toBeGreaterThan(190);
  expect(atRest.areaItemOffsetX).toBe(0);
  evidence.default = atRest;

  // Design: each state forced through the Inspector (the real pointer is ignored).
  const design: Record<string, number> = {};
  await canvasNode(page, "lc").click({ force: true });
  await chooseState(page, "Hover");
  await page.mouse.move(2, 2);
  await expect(canvasNode(page, "lc")).toHaveAttribute("data-ly-force", "hover");
  await expect.poll(async () => Math.round((await rect(canvasNode(page, "lc"))).width)).toBe(48);
  design.checkboxWidth = 48;
  await canvasNode(page, "gp").click({ position: { x: 380, y: 50 } });
  await chooseState(page, "Hover");
  await page.mouse.move(2, 2);
  await expect(canvasNode(page, "gp")).toHaveAttribute("data-ly-force", "hover");
  await expect.poll(async () => Math.round((await rect(canvasNode(page, "gc"))).width)).toBeLessThan(100);
  design.gridChildWidth = Math.round((await rect(canvasNode(page, "gc"))).width);
  await canvasNode(page, "ac").click({ position: { x: 4, y: 4 } });
  await chooseState(page, "Parent hover");
  await page.mouse.move(2, 2);
  await expect(canvasNode(page, "ag")).toHaveAttribute("data-ly-force", "hover");
  await expect.poll(() => areaOffset((id) => canvasNode(page, id))).toBe(atRest.sideColumnX);
  design.areaItemOffsetX = await areaOffset((id) => canvasNode(page, id));
  evidence.design = design;

  // Preview: the real pointer, no simulation.
  await chooseState(page, "Default");
  await page.getByRole("button", { name: "Enter Preview" }).click();
  await expect(page.locator("[data-document-surface] [data-ly-force]")).toHaveCount(0);
  const preview: Record<string, number> = {};
  await canvasNode(page, "lc").hover();
  await expect.poll(async () => Math.round((await rect(canvasNode(page, "lc"))).width)).toBe(design.checkboxWidth);
  preview.checkboxWidth = Math.round((await rect(canvasNode(page, "lc"))).width);
  await canvasNode(page, "gp").hover({ position: { x: 380, y: 50 } });
  await expect.poll(async () => Math.round((await rect(canvasNode(page, "gc"))).width)).toBe(design.gridChildWidth);
  preview.gridChildWidth = Math.round((await rect(canvasNode(page, "gc"))).width);
  await canvasNode(page, "ag").hover({ position: { x: 20, y: 180 } });
  await expect.poll(() => areaOffset((id) => canvasNode(page, id))).toBe(atRest.sideColumnX);
  preview.areaItemOffsetX = await areaOffset((id) => canvasNode(page, id));
  evidence.preview = preview;
  await page.getByRole("button", { name: "Exit Preview" }).click();

  // Export: the same geometry on its own; no editor-only selector or attribute.
  const exported = exportHtmlCss(DOC, { mode: "separate", title: "BC-17.7.E.1" });
  for (const file of exported.files) expect(file.content, file.path).not.toMatch(/data-ly-force|data-node-id|data-document-surface/);
  const css = exported.files.find((file) => file.path.endsWith(".css"))?.content ?? "";
  const html = (exported.files.find((file) => file.path.endsWith(".html"))?.content ?? "").replace(/<link[^>]*stylesheet[^>]*>/, `<style>${css}</style>`);
  const exportPage = await page.context().newPage();
  await exportPage.setViewportSize({ width: 1600, height: 1400 });
  await exportPage.setContent(html);
  const local = (id: string) => exportPage.locator(`#${id}`);
  const exportAtRest = await measure(local);
  near(exportAtRest.checkboxWidth, 36, "export at rest");
  expect(exportAtRest.areaItemOffsetX).toBe(0);
  evidence.exportDefault = exportAtRest;
  const exportedGeometry: Record<string, number> = {};
  await local("lc").hover();
  await expect.poll(async () => Math.round((await rect(local("lc"))).width)).toBe(design.checkboxWidth);
  exportedGeometry.checkboxWidth = Math.round((await rect(local("lc"))).width);
  await local("gp").hover({ position: { x: 380, y: 50 } });
  await expect.poll(async () => Math.round((await rect(local("gc"))).width)).toBe(design.gridChildWidth);
  exportedGeometry.gridChildWidth = Math.round((await rect(local("gc"))).width);
  await local("ag").hover({ position: { x: 20, y: 180 } });
  await expect.poll(() => areaOffset(local)).toBe(exportAtRest.sideColumnX);
  exportedGeometry.areaItemOffsetX = await areaOffset(local);
  evidence.export = exportedGeometry;
  await exportPage.close();

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${browserName}.json`), JSON.stringify(evidence, null, 2));
});
