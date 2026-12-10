import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { gotoApp } from "./support/gotoApp";
import { canvasNode } from "./support/inspector";
import { importDocument } from "./support/parityFixtures";
import { installDeclaredStyle } from "./support/declaredStyle";
import { exportHtmlCss } from "../src/features/export/utils/exportHtmlCss";
import type { EditorElementNode } from "../src/features/editor/types/document";
import type { StyleRule } from "../src/features/editor/types/styleRules";
import { DEFAULT_FLEX_SETTINGS, DEFAULT_GRID_SETTINGS } from "../src/features/editor/types/flowLayout";

/*
 * BC-17.7.E — conditional sizing and layout in a real browser (Chromium, Firefox, WebKit; production build).
 * Every assertion reads RENDERED geometry (bounding boxes / computed values), not only declarations:
 * 1. Design (forced state) shows a state's width / height / aspect ratio, Flex direction, Grid columns and
 *    Flex item grow; Preview reproduces the same geometry with the REAL pointer; the exported page reproduces
 *    it on its own with no editor-only selector.
 * 2. D3: the curated Hover + Checked compound authors the Default width again; it keeps that width over the simple Hover width.
 * 3. Multi-selection: one Width typed in Hover applies to both elements' Hover only, as one Undo step.
 * 4. Inactive data: a Flex-item state rule under a Block parent is kept, explained and not printed; it
 *    reactivates (renders) when the parent becomes Flex in Default.
 * 5. OD-1 Option C: in a state the resize handles are gone and the hint is shown; a Free child still MOVES in
 *    the state; Default restores the handles and an ordinary resize commits.
 * Evidence: test-results/bc17-7-e/<browser>.json.
 */

test.beforeEach(({ page }) => installDeclaredStyle(page));

const OUT = path.join("test-results", "bc17-7-e");
const SURFACE = "[data-document-surface]";
const px = (value: number) => ({ value, unit: "px" as const });
const ZERO = { padding: { top: 0, right: 0, bottom: 0, left: 0 }, margin: { top: 0, right: 0, bottom: 12, left: 0 } };
const rule = (id: string, condition: StyleRule["condition"], groups: StyleRule["groups"]): StyleRule => ({ id, target: "element", condition, groups });
const HOVER = { self: ["hover" as const] };
const PAD = { padding: { top: 12, right: 12, bottom: 12, left: 12 }, margin: { top: 0, right: 0, bottom: 12, left: 0 } };
const leaf = (id: string, extra: Partial<EditorElementNode>): EditorElementNode => ({ id, htmlId: id, tag: "div", spacing: ZERO, background: { color: "#c7d2fe" }, ...extra });

const DOC: EditorElementNode = {
  id: "page-root",
  tag: "page",
  children: [
    // 1. Width / height / aspect ratio in Hover.
    leaf("card", { size: { width: px(200), height: px(80) }, styleRules: [rule("card-h", HOVER, { size: { width: px(320), height: px(140) } })] }),
    leaf("ratio", { size: { width: px(160), height: { keyword: "auto" } }, sizeConstraints: { minHeight: px(20) }, styleRules: [rule("ratio-h", HOVER, { aspectRatio: { mode: "ratio", width: 2, height: 1 } })] }),
    // Flex direction (container) in Hover.
    leaf("row", {
      spacing: PAD,
      size: { width: px(400), height: { keyword: "auto" } },
      flowLayout: { display: "flex", flex: { ...DEFAULT_FLEX_SETTINGS } },
      styleRules: [rule("row-h", HOVER, { flowLayout: { flex: { direction: "column" } } })],
      children: [leaf("ra", { size: { width: px(60), height: px(40) } }), leaf("rb", { size: { width: px(60), height: px(40) } })],
    }),
    // Grid columns (container) in Hover.
    leaf("grid", {
      spacing: PAD,
      size: { width: px(400), height: { keyword: "auto" } },
      flowLayout: { display: "grid", grid: { ...DEFAULT_GRID_SETTINGS, columns: 2 } },
      styleRules: [rule("grid-h", HOVER, { flowLayout: { grid: { columns: 1 } } })],
      children: [leaf("ga", { size: { width: { keyword: "auto" }, height: px(30) } }), leaf("gb", { size: { width: { keyword: "auto" }, height: px(30) } })],
    }),
    // Flex item grow, under a Flex parent (active) — the item's own state, parent hover-independent.
    leaf("fp", {
      spacing: PAD,
      size: { width: px(400), height: px(50) },
      flowLayout: { display: "flex", flex: { ...DEFAULT_FLEX_SETTINGS } },
      children: [leaf("fi", { size: { width: px(60), height: px(40) }, styleRules: [rule("fi-h", HOVER, { flexChild: { grow: 1 } })] })],
    }),
    // 2. D3 (a checked checkbox): Hover → 48px; Hover + Checked → 24px (equal to Default, still wins).
    {
      id: "cb",
      htmlId: "cb",
      tag: "input",
      inputType: "checkbox",
      checked: true,
      spacing: ZERO,
      size: { width: px(24), height: px(24) },
      styleRules: [rule("cb-h", HOVER, { size: { width: px(48) } }), rule("cb-hc", { self: ["hover", "checked"] }, { size: { width: px(24) } })],
    },
    // 3. Multi-selection.
    leaf("m1", { size: { width: px(100), height: px(30) } }),
    leaf("m2", { size: { width: px(140), height: px(30) } }),
    // 4. Inactive Flex-item data under a Block parent.
    leaf("ip", {
      spacing: PAD,
      size: { width: px(400), height: px(50) },
      children: [leaf("ic", { size: { width: px(60), height: px(40) }, styleRules: [rule("ic-h", HOVER, { flexChild: { grow: 1 } })] })],
    }),
    // 5. Free child: moves stay allowed in a state.
    {
      id: "free",
      htmlId: "free",
      tag: "div",
      layoutMode: "free",
      spacing: ZERO,
      size: { width: px(400), height: px(160) },
      children: [{ id: "fc", htmlId: "fc", tag: "div", freeLayout: { x: 20, y: 20, width: 80, height: 60 }, background: { color: "#fca5a5" } }],
    },
  ],
};

const inspector = (page: Page) => page.locator("[data-inspector-palette]").first();
const chooseState = (page: Page, label: string) => inspector(page).getByLabel("Styling state").selectOption({ label });
const box = async (page: Page, id: string) => {
  const rect = await canvasNode(page, id).boundingBox();
  if (!rect) throw new Error(`${id} has no box`);
  return { x: rect.x, y: rect.y, width: Math.round(rect.width * 100) / 100, height: Math.round(rect.height * 100) / 100 };
};
const near = (actual: number, expected: number) => expect(Math.abs(actual - expected), `${actual} ≈ ${expected}`).toBeLessThan(1);
async function select(page: Page, id: string, shift = false) {
  await canvasNode(page, id).click({ position: { x: 4, y: 4 }, modifiers: shift ? ["Shift"] : [] });
}
async function openSection(page: Page, name: string) {
  const header = inspector(page).getByRole("button", { name, exact: true });
  if ((await header.getAttribute("aria-expanded")) !== "true") await header.click();
  await expect(header).toHaveAttribute("aria-expanded", "true");
}
/** The geometry the hover state produces, read the same way in every surface. */
async function hoverGeometry(page: Page, locate: (id: string) => ReturnType<Page["locator"]>, hover: (id: string) => Promise<void>) {
  const read = async (id: string) => {
    const rect = await locate(id).boundingBox();
    if (!rect) throw new Error(`${id} has no box`);
    return rect;
  };
  const result: Record<string, number> = {};
  await hover("card");
  await expect.poll(async () => Math.round((await read("card")).width)).toBe(320);
  result.cardWidth = (await read("card")).width;
  result.cardHeight = (await read("card")).height;
  await hover("ratio");
  await expect.poll(async () => Math.round((await read("ratio")).height)).toBe(80);
  result.ratioHeight = (await read("ratio")).height;
  await hover("row");
  await expect.poll(async () => (await read("rb")).y - (await read("ra")).y).toBeGreaterThan(30);
  result.rowStacked = (await read("rb")).y - (await read("ra")).y;
  await hover("grid");
  await expect.poll(async () => (await read("ga")).width).toBeGreaterThan(300);
  result.gridItemWidth = (await read("ga")).width;
  await hover("fi");
  await expect.poll(async () => (await read("fi")).width).toBeGreaterThan(300);
  result.flexItemWidth = (await read("fi")).width;
  return result;
}

test("BC-17.7.E: conditional sizing and layout — Design (forced), Preview (real) and Export agree on rendered geometry", async ({ page, browserName }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1600, height: 1400 });
  await gotoApp(page);
  await importDocument(page, DOC, "fc");
  const evidence: Record<string, unknown> = { browserName };

  // Default geometry first.
  expect((await box(page, "card")).width).toBe(200);
  expect((await box(page, "ga")).width).toBeLessThan(250);
  near((await box(page, "fi")).width, 60);

  // Design: force Hover per element through the Inspector (the real pointer is ignored).
  const forced = await hoverGeometry(
    page,
    (id) => canvasNode(page, id),
    async (id) => {
      // BC-17.7.E.1 (E-QA-06): selected straight from the previous element's forced Hover (no return to Default first).
      await select(page, id);
      await chooseState(page, "Hover");
      await expect(canvasNode(page, id)).toHaveAttribute("data-ly-force", "hover");
      await page.mouse.move(2, 2);
    },
  );
  evidence.design = forced;

  // Preview: the real pointer, no simulation.
  await select(page, "card");
  await chooseState(page, "Default");
  await page.getByRole("button", { name: "Enter Preview" }).click();
  await expect(page.locator(`${SURFACE} [data-ly-force]`)).toHaveCount(0);
  const preview = await hoverGeometry(
    page,
    (id) => canvasNode(page, id),
    async (id) => {
      await canvasNode(page, id).hover({ position: { x: 4, y: 4 } });
    },
  );
  evidence.preview = preview;
  for (const key of Object.keys(forced)) near(preview[key] ?? -1, forced[key] ?? -2);
  await page.getByRole("button", { name: "Exit Preview" }).click();

  // Export: the same geometry on its own; no editor-only selector or attribute.
  const exported = exportHtmlCss(DOC, { mode: "separate", title: "BC-17.7.E" });
  for (const file of exported.files) {
    expect(file.content, file.path).not.toMatch(/data-ly-force|data-node-id|data-document-surface/);
  }
  const css = exported.files.find((file) => file.path.endsWith(".css"))?.content ?? "";
  const html = (exported.files.find((file) => file.path.endsWith(".html"))?.content ?? "").replace(/<link[^>]*stylesheet[^>]*>/, `<style>${css}</style>`);
  const exportPage = await page.context().newPage();
  await exportPage.setViewportSize({ width: 1600, height: 1400 });
  await exportPage.setContent(html);
  const exportedGeometry = await hoverGeometry(
    exportPage,
    (id) => exportPage.locator(`#${id}`),
    async (id) => {
      await exportPage.locator(`#${id}`).hover({ position: { x: 4, y: 4 } });
    },
  );
  evidence.export = exportedGeometry;
  for (const key of Object.keys(forced)) near(exportedGeometry[key] ?? -1, forced[key] ?? -2);

  // D3 in the exported page: checked + hovered keeps the Default-equal 24px over Hover's 48px; unchecked → 48px.
  const cb = exportPage.locator("#cb");
  const cbWidth = async () => Math.round((await cb.boundingBox())?.width ?? 0);
  await cb.hover();
  await expect.poll(cbWidth).toBe(24);
  await cb.click();
  await expect(cb).not.toBeChecked();
  await cb.hover();
  await expect.poll(cbWidth).toBe(48);
  await exportPage.close();

  // D3 in Design: the checked state comes from the authored markup (BC-17.5), so forcing Hover alone already
  // matches Hover + Checked, whose Default-equal 24px wins over Hover's 48px — as the real pointer does in Preview.
  if ((await inspector(page).getByLabel("Styling state").count()) > 0) await chooseState(page, "Default");
  await select(page, "cb");
  await chooseState(page, "Hover");
  await page.mouse.move(2, 2);
  await expect(canvasNode(page, "cb")).toHaveAttribute("data-ly-force", "hover");
  await expect.poll(async () => (await box(page, "cb")).width).toBe(24);
  await chooseState(page, "Hover + Checked");
  await expect.poll(async () => (await box(page, "cb")).width).toBe(24);
  evidence.d3 = { designHoverOnChecked: 24, designHoverChecked: (await box(page, "cb")).width, exportedCheckedHover: 24, exportedUncheckedHover: 48 };

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${browserName}-parity.json`), JSON.stringify(evidence, null, 2));
});

test("BC-17.7.E: multi-selection Width in Hover, inactive Flex-item data and its reactivation", async ({ page, browserName }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1600, height: 1400 });
  await gotoApp(page);
  await importDocument(page, DOC, "fc");
  const evidence: Record<string, unknown> = { browserName };
  const undo = page.getByRole("button", { name: "Undo", exact: true });

  // Multi-selection: one Width in Hover → both elements, Hover only, one Undo step.
  await select(page, "m1");
  await select(page, "m2", true);
  await chooseState(page, "Hover");
  await openSection(page, "Size");
  const width = inspector(page).getByLabel("Width", { exact: true });
  await width.click();
  await width.fill("250");
  await width.press("Enter");
  await page.mouse.move(2, 2);
  await expect.poll(async () => (await box(page, "m1")).width).toBe(250);
  await expect.poll(async () => (await box(page, "m2")).width).toBe(250);
  await chooseState(page, "Default");
  await expect.poll(async () => (await box(page, "m1")).width).toBe(100);
  expect((await box(page, "m2")).width).toBe(140);
  await chooseState(page, "Hover");
  await page.mouse.move(2, 2);
  await undo.click();
  await expect.poll(async () => (await box(page, "m1")).width).toBe(100);
  expect((await box(page, "m2")).width).toBe(140);
  evidence.multi = { applied: 250, afterOneUndo: { m1: 100, m2: 140 } };

  // Inactive: a Flex-item state rule under a Block parent is kept, explained and doesn't render.
  await select(page, "ic");
  await chooseState(page, "Hover");
  await page.mouse.move(2, 2);
  await expect(inspector(page).getByRole("status", { name: "Inactive styling" })).toBeVisible();
  near((await box(page, "ic")).width, 60);

  // Reactivation: the parent becomes Flex in Default → the stored grow renders in Hover.
  await select(page, "ip");
  await chooseState(page, "Default");
  const layout = inspector(page).locator('[data-inspector-category="layout"] [aria-expanded]').first();
  if ((await layout.getAttribute("aria-expanded")) !== "true") await layout.click();
  await inspector(page).getByRole("button", { name: "Flex", exact: true }).first().click();
  await select(page, "ic");
  await chooseState(page, "Hover");
  await page.mouse.move(2, 2);
  await expect.poll(async () => (await box(page, "ic")).width).toBeGreaterThan(300);
  await expect(inspector(page).getByRole("status", { name: "Inactive styling" })).toHaveCount(0);
  evidence.inactive = { inactiveWidth: 60, reactivatedWidth: (await box(page, "ic")).width };

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${browserName}-multi-inactive.json`), JSON.stringify(evidence, null, 2));
});

test("BC-17.7.E OD-1 Option C: no canvas resize in a state (hint shown), moves still allowed, Default restores resize", async ({ page, browserName }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1600, height: 1400 });
  await gotoApp(page);
  await importDocument(page, DOC, "fc");
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  const evidence: Record<string, unknown> = { browserName };

  await select(page, "card");
  await expect(page.locator('[data-resize-handle="e"]')).toBeVisible();
  await chooseState(page, "Hover");
  await expect(page.locator("[data-resize-handle]")).toHaveCount(0);
  await expect(page.locator("[data-state-resize-hint]")).toHaveText("Resize in Default, or set Hover size in the Inspector.");
  await expect(inspector(page).getByRole("note", { name: "Canvas resize not available in this state" })).toBeVisible();

  // A Free child still moves in the state (a geometry move, not a resize).
  await select(page, "fc");
  await chooseState(page, "Hover");
  await expect(page.locator("[data-resize-handle]")).toHaveCount(0);
  const before = await box(page, "fc");
  await page.mouse.move(before.x + 40, before.y + 30);
  await page.mouse.down();
  await page.mouse.move(before.x + 60, before.y + 40, { steps: 4 });
  await page.mouse.move(before.x + 80, before.y + 50, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await box(page, "fc")).x - before.x)).toBe(40);
  expect((await box(page, "fc")).width).toBe(before.width);
  evidence.freeMoveInState = { dx: (await box(page, "fc")).x - before.x };
  await undo.click();
  await expect.poll(async () => Math.round((await box(page, "fc")).x)).toBe(Math.round(before.x));

  // Default: handles return and an ordinary resize commits.
  await select(page, "card");
  await chooseState(page, "Default");
  await expect(page.locator("[data-state-resize-hint]")).toHaveCount(0);
  const handle = page.locator('[data-resize-handle="e"]');
  await expect(handle).toBeVisible();
  const rect = await handle.boundingBox();
  if (!rect) throw new Error("no handle");
  const start = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 20, start.y, { steps: 4 });
  await page.mouse.move(start.x + 40, start.y, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await box(page, "card")).width)).toBe(240);
  // The Hover width is untouched by the Default resize.
  await chooseState(page, "Hover");
  await page.mouse.move(2, 2);
  await expect.poll(async () => (await box(page, "card")).width).toBe(320);
  evidence.defaultResize = { width: 240, hoverWidthKept: 320 };

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${browserName}-od1.json`), JSON.stringify(evidence, null, 2));
});

test("BC-17.7.E.1 E-QA-06: selecting another element while a state's geometry is forced keeps the layout still under the pointer", async ({ page, browserName }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1600, height: 1400 });
  await gotoApp(page);
  // ta grows from 80px to 220px in Hover; tb sits right below it.
  const doc: EditorElementNode = {
    id: "page-root",
    tag: "page",
    children: [
      leaf("ta", { size: { width: px(300), height: px(80) }, styleRules: [rule("ta-h", HOVER, { size: { height: px(220) } })] }),
      leaf("tb", { size: { width: px(300), height: px(80) }, background: { color: "#fde68a" } }),
    ],
  };
  await importDocument(page, doc, "tb");
  // Structure stays in sync with the canvas selection (its rows exist once the tab is open).
  await page.getByRole("tab", { name: "Structure" }).click();
  const structureRow = (id: string) => page.locator(`[data-structure-row-id="${id}"]`);
  await select(page, "ta");
  await chooseState(page, "Hover");
  await expect(canvasNode(page, "ta")).toHaveAttribute("data-ly-force", "hover");
  await page.mouse.move(2, 2);
  await expect.poll(async () => (await box(page, "ta")).height).toBe(220);
  const tb = await box(page, "tb");
  // In tb's bottom 6px: had the press dropped ta's forced 220px (Stage E), tb would jump 140px up and the release
  // would land below it — the click would then go to the page, not tb.
  const point = { x: tb.x + 20, y: tb.y + tb.height - 6 };
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  // A press is not a gesture: the forced geometry stays, nothing moves under the pointer.
  await expect(canvasNode(page, "ta")).toHaveAttribute("data-ly-force", "hover");
  const tbAtDown = await box(page, "tb");
  await page.mouse.up();
  await expect(structureRow("tb")).toHaveAttribute("aria-selected", "true");
  await expect(structureRow("ta")).toHaveAttribute("aria-selected", "false");
  // The new selection starts in Default (selection-scoped condition): nothing is forced any more.
  await expect(page.locator(`${SURFACE} [data-ly-force]`)).toHaveCount(0);
  await expect.poll(async () => (await box(page, "ta")).height).toBe(80);

  // Gesture isolation is kept: a press that starts moving still suspends the simulation before a drag measures.
  await select(page, "ta");
  await chooseState(page, "Hover");
  await expect(canvasNode(page, "ta")).toHaveAttribute("data-ly-force", "hover");
  const ta = await box(page, "ta");
  await page.mouse.move(ta.x + 20, ta.y + 20);
  await page.mouse.down();
  await expect(canvasNode(page, "ta")).toHaveAttribute("data-ly-force", "hover");
  await page.mouse.move(ta.x + 30, ta.y + 20, { steps: 3 });
  await expect(page.locator(`${SURFACE} [data-ly-force]`)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.mouse.up();

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(
    path.join(OUT, `${browserName}-selection-stability.json`),
    JSON.stringify({ browserName, tbAtRest: tb, tbAtPointerDown: tbAtDown, clickPoint: point, selected: "tb" }, null, 2),
  );
});
