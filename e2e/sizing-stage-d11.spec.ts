import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { gotoApp } from "./support/gotoApp";
import { canvasNode } from "./support/inspector";
import { importDocument } from "./support/parityFixtures";
import { installDeclaredStyle } from "./support/declaredStyle";
import type { EditorElementNode } from "../src/features/editor/types/document";
import { DEFAULT_FLEX_CHILD_SETTINGS, DEFAULT_FLEX_SETTINGS, DEFAULT_GRID_SETTINGS } from "../src/features/editor/types/flowLayout";

test.beforeEach(({ page }) => installDeclaredStyle(page));

/*
 * BC-17.7.D.1.1 — final sizing and resize corrections in the real editor,
 * Chromium, Firefox and WebKit:
 * 1. D1-QA-01 / D1-QA-04: multi-selection effective comparison — a
 *    percentage max-width in a shrink-to-fit parent beside one in a definite
 *    parent of the same width is Unknown (D.1 read Shared); the automatic
 *    minimum is 0 in block flow but content-based on a flex main axis
 *    (Unknown beside 0); a percentage column gap of a definite grid beside one
 *    of an item-sized grid with the same px is Unknown.
 * 2. D1-QA-02: the bulk CSS aspect-ratio row — equivalent ratios Shared,
 *    choosing the active (primary's) option updates the others, a preset on a
 *    Mixed selection writes every element in one Undo step, the box renders
 *    the ratio.
 * 3. D1-QA-03: a growing flex item's relative width is refused at
 *    pointer-down (the flex layout decides it; no partial corner); a growing
 *    flex item's px width is refused at release (D.1.2, D11-OI-1 Option B).
 * Evidence: test-results/bc17-7-d11/<browser>-<test>.json.
 */

const OUT = path.join("test-results", "bc17-7-d11");
const px = (value: number) => ({ value, unit: "px" as const });
// Both axes authored (a single authored axis renders the element's default box).
const AUTO = { keyword: "auto" as const };
// A block container: without it a container renders the default container flow (a flex column whose items
// shrink-to-fit); an authored block Flow layout is the default and isn't kept, so the Display setting is used.
const BLOCK = { display: "block" as const };
const ZERO = { padding: { top: 0, right: 0, bottom: 0, left: 0 } };
const PAD = { padding: { top: 12, right: 12, bottom: 12, left: 12 }, margin: { top: 0, right: 0, bottom: 16, left: 0 } };
const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector panel" });

function save(name: string, data: unknown) {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify(data, null, 1));
}
const declared = (page: Page, id: string, property: string) =>
  canvasNode(page, id).evaluate((element, name) => window.__lyDeclaredStyle(element, { authored: true }).getPropertyValue(name), property);
const box = async (page: Page, id: string) => {
  const rect = await canvasNode(page, id).boundingBox();
  if (!rect) throw new Error(`${id} has no box`);
  return rect;
};
async function openSection(page: Page, name: string) {
  const header = inspector(page).getByRole("button", { name, exact: true });
  if ((await header.getAttribute("aria-expanded")) !== "true") await header.click();
  await expect(header).toHaveAttribute("aria-expanded", "true");
}
/** Leaves are clicked inside (clear of the parent's edge hit zone); containers in their own padding. */
async function selectPair(page: Page, first: string, second: string, section: string, at = { x: 20, y: 15 }) {
  await canvasNode(page, first).click({ position: at });
  await canvasNode(page, second).click({ position: at, modifiers: ["Shift"] });
  await expect(inspector(page).getByText(/2 elements selected|2 selected/).first()).toBeVisible();
  await openSection(page, section);
}
const leaf = (id: string, extra: Partial<EditorElementNode>): EditorElementNode => ({ id, htmlId: id, tag: "div", spacing: ZERO, ...extra });
const holder = (id: string, extra: Partial<EditorElementNode>, children: EditorElementNode[]): EditorElementNode => ({ id, htmlId: id, tag: "div", spacing: PAD, children, ...extra });

/* ------------------------------------------------------------------ 1 */

const EFFECTIVE: EditorElementNode = {
  id: "page-root",
  tag: "page",
  children: [
    // A definite 400px content box, and a shrink-to-fit (inline-block) parent whose content is also 400px wide.
    holder("defP", { size: { width: px(424), height: AUTO }, display: BLOCK }, [leaf("limA", { size: { width: AUTO, height: px(30) }, sizeConstraints: { maxWidth: { value: 50, unit: "%" } } })]),
    holder("stfP", { display: { display: "inline-block" } }, [
      leaf("limB", { size: { width: AUTO, height: px(30) }, sizeConstraints: { maxWidth: { value: 50, unit: "%" } } }),
      leaf("stfFill", { size: { width: px(400), height: px(10) } }),
    ]),
    // Automatic minimums: block flow (0) vs a flex row's main axis (content-based). The canvas gives flex and grid
    // items min-width/min-height 0 (containment), so the automatic minimum is an authored Auto there; flexC keeps the
    // canvas 0 beside an explicit 0 (Shared).
    holder("blockP", { size: { width: px(424), height: AUTO }, display: BLOCK }, [leaf("blockA", { size: { width: AUTO, height: px(30) } }), leaf("blockB", { size: { width: AUTO, height: px(30) }, sizeConstraints: { minWidth: 0 } })]),
    holder("flexP", { size: { width: px(424), height: AUTO }, flowLayout: { display: "flex", flex: { ...DEFAULT_FLEX_SETTINGS } } }, [
      leaf("mainA", { size: { width: px(100), height: px(30) }, sizeConstraints: { minWidth: AUTO } }),
      leaf("mainB", { size: { width: px(100), height: px(30) }, sizeConstraints: { minWidth: 0 } }),
      leaf("mainC", { size: { width: px(100), height: px(30) } }),
    ]),
    // Percentage column gaps: a definite grid (content 400px) and an item-sized grid (a flex item, content 400px).
    holder("gapDef", { size: { width: px(424), height: AUTO }, flowLayout: { display: "grid", grid: { ...DEFAULT_GRID_SETTINGS, columns: 1, rowGap: 0, columnGap: { value: 10, unit: "%" } } } }, [leaf("gapDefFill", { size: { width: px(400), height: px(10) } })]),
    holder("gapRow", { size: { width: px(1000), height: AUTO }, flowLayout: { display: "flex", flex: { ...DEFAULT_FLEX_SETTINGS } } }, [
      holder("gapItem", { flowLayout: { display: "grid", grid: { ...DEFAULT_GRID_SETTINGS, columns: 1, rowGap: 0, columnGap: { value: 10, unit: "%" } } } }, [leaf("gapItemFill", { size: { width: px(400), height: px(10) } })]),
    ]),
    // CSS aspect-ratio: equivalent (16:9 / 32:18) and different (4:3).
    holder("arP", { size: { width: px(600), height: AUTO }, display: BLOCK }, [
      leaf("ar1", { size: { width: px(160), height: AUTO }, aspectRatio: { mode: "ratio", width: 16, height: 9 } }),
      leaf("ar2", { size: { width: px(160), height: AUTO }, aspectRatio: { mode: "ratio", width: 32, height: 18 } }),
      leaf("ar3", { size: { width: px(160), height: AUTO }, aspectRatio: { mode: "ratio", width: 4, height: 3 } }),
    ]),
  ],
};

test("D1-QA-01 / 02 / 04: definiteness, automatic minimums, percentage gaps and bulk aspect ratio compare by what renders", async ({ page, browserName }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1600, height: 1600 });
  await gotoApp(page);
  await importDocument(page, EFFECTIVE, "ar3");
  const evidence: Record<string, unknown> = { browserName };
  evidence.geometry = await page.evaluate(() =>
    Object.fromEntries(
      ["limA", "limB", "defP", "stfP", "gapDef", "gapItem"].map((id) => {
        const element = document.querySelector(`[data-document-surface] [data-node-id="${id}"]`);
        if (!element) return [id, null];
        const style = getComputedStyle(element);
        return [id, { width: element.getBoundingClientRect().width, maxWidth: style.maxWidth, columnGap: style.columnGap, display: style.display }];
      }),
    ),
  );

  // D1-QA-01: 50% of a definite 400px vs 50% of a shrink-to-fit 400px: equal px, not established equivalence.
  await selectPair(page, "limA", "limB", "Size");
  await expect(inspector(page).getByLabel("Max width", { exact: true }).first()).toHaveAttribute("placeholder", "Unknown");
  evidence.percentLimitDefiniteVsShrinkToFit = "Unknown";

  // D1-QA-01: automatic minimum — block flow 0 beside an explicit 0 (not Unknown/Mixed); flex main axis content-based → Unknown.
  await selectPair(page, "blockA", "blockB", "Size");
  const minWidth = inspector(page).getByLabel("Min width", { exact: true }).first();
  await expect(minWidth).not.toHaveAttribute("placeholder", /Unknown|Mixed/);
  evidence.blockAutoMinimum = await minWidth.getAttribute("placeholder");
  await selectPair(page, "mainA", "mainB", "Size");
  await expect(inspector(page).getByLabel("Min width", { exact: true }).first()).toHaveAttribute("placeholder", "Unknown");
  evidence.flexMainAutoMinimum = "Unknown";
  await selectPair(page, "mainC", "mainB", "Size");
  await expect(inspector(page).getByLabel("Min width", { exact: true }).first()).not.toHaveAttribute("placeholder", /Unknown|Mixed/);
  evidence.flexCanvasZeroMinimum = await inspector(page).getByLabel("Min width", { exact: true }).first().getAttribute("placeholder");

  // D1-QA-04: 10% gap of a definite grid vs an item-sized grid, both 40px: Unknown (D.1 read Shared).
  await selectPair(page, "gapDef", "gapItem", "Content Layout", { x: 4, y: 4 });
  await expect(inspector(page).getByRole("spinbutton", { name: "Column gap (px)" })).toHaveAttribute("placeholder", "Unknown");
  evidence.percentGapDefiniteVsItemSized = "Unknown";

  // D1-QA-02: bulk aspect ratio.
  const group = () => inspector(page).getByRole("group", { name: "Aspect Ratio" });
  const pressed = async () => (await group().getByRole("button", { pressed: true }).allTextContents()).map((text) => text.trim());
  await selectPair(page, "ar1", "ar2", "Size");
  expect(await pressed()).toEqual(["Widescreen"]);
  await expect(inspector(page).getByText(/renders this ratio, set in different ways/)).toBeVisible();
  await group().getByRole("button", { name: "Widescreen" }).click();
  await expect.poll(() => declared(page, "ar2", "aspect-ratio")).toBe("16 / 9");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => declared(page, "ar2", "aspect-ratio")).toBe("32 / 18");
  await selectPair(page, "ar1", "ar3", "Size");
  expect(await pressed()).toEqual([]);
  await group().getByRole("button", { name: "Square" }).click();
  await expect.poll(() => declared(page, "ar1", "aspect-ratio")).toBe("1 / 1");
  await expect.poll(() => declared(page, "ar3", "aspect-ratio")).toBe("1 / 1");
  const square = await box(page, "ar3");
  expect(Math.abs(square.width - square.height)).toBeLessThan(1);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => declared(page, "ar1", "aspect-ratio")).toBe("16 / 9");
  await expect.poll(() => declared(page, "ar3", "aspect-ratio")).toBe("4 / 3");
  evidence.bulkAspectRatio = { equivalentShared: "Widescreen", primaryValueWritesOthers: true, presetOnMixed: "1 / 1 on both, one Undo restores both" };
  save(`${browserName}-effective`, evidence);
});

/* ------------------------------------------------------------------ 2 */

const growChild = (grow: number) => ({ flexChild: { ...DEFAULT_FLEX_CHILD_SETTINGS, grow } });
const RESIZE: EditorElementNode = {
  id: "page-root",
  tag: "page",
  children: [
    holder("growPctP", { size: { width: px(826), height: px(64) }, flowLayout: { display: "flex", flex: { ...DEFAULT_FLEX_SETTINGS } } }, [
      leaf("growPct", { size: { width: { value: 30, unit: "%" }, height: px(40) }, ...growChild(1) }),
      leaf("growPctSib", { size: { width: px(100), height: px(40) } }),
    ]),
    holder("growPxP", { size: { width: px(826), height: px(64) }, flowLayout: { display: "flex", flex: { ...DEFAULT_FLEX_SETTINGS } } }, [
      leaf("growPx", { size: { width: px(100), height: px(40) }, ...growChild(1) }),
      leaf("growPxSib", { size: { width: px(100), height: px(40) } }),
    ]),
  ],
};

async function handleCentre(page: Page, direction: string) {
  const handle = page.locator(`[data-resize-handle="${direction}"]`);
  await expect(handle).toBeVisible();
  const rect = await handle.boundingBox();
  if (!rect) throw new Error("no handle");
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}
async function drag(page: Page, id: string, direction: string, dx: number, dy: number) {
  await canvasNode(page, id).click({ position: { x: 8, y: 4 } });
  const { x, y } = await handleCentre(page, direction);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
}

test("D1-QA-03: a growing flex item's relative size is refused (no partial corner); a px size is refused at release (D11-OI-1)", async ({ page, browserName }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1600, height: 1200 });
  await gotoApp(page);
  await importDocument(page, RESIZE, "growPxSib");
  const evidence: Record<string, unknown> = { browserName };
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  const status = page.locator("[data-project-status]");
  const statusBefore = await status.textContent();
  const undoBefore = await undo.isEnabled();

  for (const direction of ["e", "se"] as const) {
    const before = await box(page, "growPct");
    await drag(page, "growPct", direction, 40, 20);
    await expect(page.getByRole("status").filter({ hasText: /Can't resize: Width is 30%, but the flex layout decides this element's width here/ })).toBeVisible();
    expect(await declared(page, "growPct", "width")).toBe("30%");
    expect(await declared(page, "growPct", "height")).toBe("40px");
    const after = await box(page, "growPct");
    expect(Math.abs(after.width - before.width) + Math.abs(after.height - before.height)).toBeLessThan(0.5);
    expect(await undo.isEnabled()).toBe(undoBefore);
    expect(await status.textContent()).toBe(statusBefore);
    evidence[`growPct-${direction}`] = { refused: true, renderedWidth: before.width };
  }

  // A px width of a growing item: since BC-17.7.D.1.2 (D11-OI-1 Option B, supersedes the D.1.1 px note) the
  // flex layout overrides it, so release-time verification refuses the whole gesture; grow is never changed.
  const pxBefore = await declared(page, "growPx", "width");
  await drag(page, "growPx", "e", 40, 0);
  await expect(page.getByRole("status").filter({ hasText: "Width (px) doesn't render that size here, because other layout settings decide it" })).toBeVisible();
  expect(await declared(page, "growPx", "width")).toBe(pxBefore);
  expect(await undo.isEnabled()).toBe(undoBefore);
  expect(await status.textContent()).toBe(statusBefore);
  evidence.growPx = { refusedAtRelease: true, width: pxBefore };
  save(`${browserName}-resize`, evidence);
});
