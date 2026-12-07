import { expect, test, type Page } from "@playwright/test";
import type { EditorElementNode } from "../src/features/editor/types/document";
import { gotoApp } from "./support/gotoApp";
import { canvasNode, selectOnCanvas } from "./support/inspector";
import { importDocument } from "./support/parityFixtures";
import { installDeclaredStyle } from "./support/declaredStyle";

test.beforeEach(({ page }) => installDeclaredStyle(page));

/*
 * BC-17.7.C — the advanced Grid controls in the real editor: a preset
 * applied from the Inspector lays the canvas out at once and is one Undo
 * step; a typed track edit renders; a grid item is placed into a named
 * area from the Inspector; and at the narrowest Inspector width every new
 * control (track editor, areas matrix, item placement) stays inside the
 * panel.
 */

const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector panel" });

async function openSection(page: Page, name: string) {
  const header = inspector(page).getByRole("button", { name, exact: true });
  if ((await header.getAttribute("aria-expanded")) !== "true") await header.click();
  await expect(header).toHaveAttribute("aria-expanded", "true");
}

const DOCUMENT: EditorElementNode = {
  id: "page-root",
  tag: "page",
  children: [
    {
      id: "grid",
      tag: "div",
      // Content box 600 × 300 (1px default border + 20px padding, so a click at 5,5 selects the grid itself).
      size: { width: { value: 642, unit: "px" }, height: { value: 342, unit: "px" } },
      spacing: { padding: { top: 20, right: 20, bottom: 20, left: 20 } },
      flowLayout: { display: "grid", grid: { columns: 2, rows: "auto", rowGap: 0, columnGap: 0 } },
      children: [
        { id: "a", tag: "p", text: "A" },
        { id: "b", tag: "p", text: "B" },
      ],
    },
  ],
};

async function overflowing(page: Page) {
  return inspector(page).evaluate((panel) => {
    const bounds = panel.getBoundingClientRect();
    return Array.from(panel.querySelectorAll<HTMLElement>("input, select, button"))
      .filter((element) => element.getClientRects().length > 0)
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        // The areas matrix scrolls horizontally inside its own box: its cells are contained by that box.
        const scroller = element.closest<HTMLElement>(".overflow-x-auto");
        const limit = scroller ? scroller.getBoundingClientRect() : bounds;
        const visibleRight = Math.min(rect.right, limit.right);
        return visibleRight > bounds.right + 0.5 || rect.left < bounds.left - 0.5 - (scroller ? rect.width : 0);
      })
      .map((element) => element.getAttribute("aria-label") ?? element.textContent ?? element.tagName);
  });
}

test("BC-17.7.C: Grid presets, tracks and area placement from the Inspector; contained at the narrowest width", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1600, height: 1100 });
  await gotoApp(page);
  await importDocument(page, DOCUMENT, "b");

  await selectOnCanvas(page, "grid");
  await openSection(page, "Content Layout");
  await inspector(page).getByLabel("Apply a grid preset").selectOption("holy-grail");
  // Holy grail: 200px | 1fr | 200px. Areas don't place items by themselves: auto-placed "a" fills column 1.
  await expect.poll(() => canvasNode(page, "a").evaluate((element) => Math.round(element.getBoundingClientRect().width))).toBe(200);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => canvasNode(page, "a").evaluate((element) => Math.round(element.getBoundingClientRect().width))).toBe(300);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect.poll(() => canvasNode(page, "a").evaluate((element) => Math.round(element.getBoundingClientRect().width))).toBe(200);

  // A typed track edit: the first column becomes 120px.
  const firstLength = inspector(page).getByLabel("Column track 1 length", { exact: true });
  await firstLength.click();
  await firstLength.press("Control+a");
  await page.keyboard.type("120");
  await page.keyboard.press("Enter");
  await expect.poll(() => canvasNode(page, "a").evaluate((element) => Math.round(element.getBoundingClientRect().width))).toBe(120);

  // Place "b" into the "main" area from the Grid item section.
  await selectOnCanvas(page, "b");
  await openSection(page, "Grid item");
  await inspector(page).getByLabel("Area", { exact: true }).selectOption("main");
  await expect
    .poll(() =>
      page.evaluate(() => {
        const grid = document.querySelector('[data-document-surface] [data-node-id="grid"]')!.getBoundingClientRect();
        const item = document.querySelector('[data-document-surface] [data-node-id="b"]')!.getBoundingClientRect();
        return Math.round(item.left - grid.left);
      }),
    )
    .toBe(141);

  // Narrowest Inspector width: nothing escapes the panel.
  const handle = page.getByRole("separator", { name: "Resize Inspector Panel" });
  const box = await handle.boundingBox();
  if (!box) throw new Error("no handle");
  await page.mouse.move(box.x + box.width / 2, box.y + 300);
  await page.mouse.down();
  await page.mouse.move(1599, box.y + 300, { steps: 10 });
  await page.mouse.up();
  await expect(handle).toHaveAttribute("aria-valuenow", (await handle.getAttribute("aria-valuemin")) ?? "");
  expect(await overflowing(page), "grid item controls stay inside the Inspector").toEqual([]);
  await selectOnCanvas(page, "grid");
  await openSection(page, "Content Layout");
  expect(await overflowing(page), "grid container controls stay inside the Inspector").toEqual([]);
});
