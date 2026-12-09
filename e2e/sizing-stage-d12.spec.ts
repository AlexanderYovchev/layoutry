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
 * BC-17.7.D.1.2 — release-time resize verification in the real editor, Chromium, Firefox and WebKit
 * (real engine geometry; nothing mocked):
 * 1. D11-OI-1 Option B: a px width that the flex layout overrides (flex-grow 1) is refused AT RELEASE —
 *    no commit, no note, grow never changed; on a corner too (no partial commit).
 * 2. D11-QA-03: a corner whose two values each render on their own but not together — a px width and a %
 *    height in an auto grid row (the row grows with the text as the width narrows, and the height is a
 *    percentage of the row) — is refused at release as a whole.
 * 3. D11-QA-03, controlled fixture: a relative width whose reference changes DURING the gesture (a style rule
 *    the test injects after pointer-down; the probe ran against the old reference) is refused at release.
 * 4. A legitimately constrained resize commits: an aspect-locked corner stopped by max-width keeps its ratio
 *    though the pointer went far past the bound.
 * Each refusal: document, selection, Undo/Redo state and saved status unchanged; the element's inline style
 * declarations are exactly as before; a later ordinary resize commits normally (no residual live transaction).
 * Evidence: test-results/bc17-7-d12/<browser>-release.json.
 */

const OUT = path.join("test-results", "bc17-7-d12");
const px = (value: number) => ({ value, unit: "px" as const });
const pct = (value: number) => ({ value, unit: "%" as const });
const ZERO = { padding: { top: 0, right: 0, bottom: 0, left: 0 } };
const PAD = { padding: { top: 12, right: 12, bottom: 12, left: 12 }, margin: { top: 0, right: 0, bottom: 16, left: 0 } };
const TEXT = "Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua";

const leaf = (id: string, extra: Partial<EditorElementNode>): EditorElementNode => ({ id, htmlId: id, tag: "div", spacing: ZERO, ...extra });
const holder = (id: string, extra: Partial<EditorElementNode>, children: EditorElementNode[]): EditorElementNode => ({ id, htmlId: id, tag: "div", spacing: PAD, children, ...extra });
const flexRow = { flowLayout: { display: "flex" as const, flex: { ...DEFAULT_FLEX_SETTINGS } } };

const DOC: EditorElementNode = {
  id: "page-root",
  tag: "page",
  children: [
    holder("growP", { size: { width: px(826), height: px(64) }, ...flexRow }, [
      leaf("grow", { size: { width: px(100), height: px(40) }, flexChild: { ...DEFAULT_FLEX_CHILD_SETTINGS, grow: 1 } }),
      leaf("growSib", { size: { width: px(100), height: px(40) } }),
    ]),
    holder("gridP", { size: { width: px(824), height: { keyword: "auto" } }, flowLayout: { display: "grid", grid: { ...DEFAULT_GRID_SETTINGS, columns: 1 } } }, [
      { id: "txt", htmlId: "txt", tag: "p", text: TEXT, spacing: ZERO, size: { width: px(400), height: pct(100) } },
    ]),
    holder("refP", { size: { width: px(624), height: px(64) }, display: { display: "block" } }, [leaf("ref", { size: { width: pct(50), height: px(40) } })]),
    holder("lockP", { size: { width: px(824), height: px(400) }, display: { display: "block" } }, [
      leaf("lock", { size: { width: px(200), height: px(100) }, aspectRatioLocked: true, sizeConstraints: { maxWidth: px(300) } }),
    ]),
  ],
};

const declared = (page: Page, id: string, property: string) =>
  canvasNode(page, id).evaluate((element, name) => window.__lyDeclaredStyle(element, { authored: true }).getPropertyValue(name), property);
// The element's inline declarations. React owns the node's style prop and clears a property it rendered during the
// live frames individually (leaving style="" rather than no attribute), so the declarations are compared, not the raw
// attribute; the temporary probe / verification writes must leave none behind.
const styleAttribute = (page: Page, id: string) => canvasNode(page, id).evaluate((element) => (element instanceof HTMLElement ? element.style.cssText : null));
const box = async (page: Page, id: string) => {
  const rect = await canvasNode(page, id).boundingBox();
  if (!rect) throw new Error(`${id} has no box`);
  return rect;
};
async function handleCentre(page: Page, direction: string) {
  const handle = page.locator(`[data-resize-handle="${direction}"]`);
  await expect(handle).toBeVisible();
  const rect = await handle.boundingBox();
  if (!rect) throw new Error("no handle");
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}
/** Select, press the handle, (optionally) act mid-gesture, move in two steps, release. */
async function drag(page: Page, id: string, direction: string, dx: number, dy: number, midGesture?: () => Promise<void>) {
  await canvasNode(page, id).click({ position: { x: 8, y: 4 } });
  const { x, y } = await handleCentre(page, direction);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
  if (midGesture) await midGesture();
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
}

test("D11-OI-1 / D11-QA-03: release-time verification refuses px, combined and changed-reference resizes whole, and commits a legitimately constrained one", async ({ page, browserName }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1600, height: 1400 });
  await gotoApp(page);
  await importDocument(page, DOC, "growSib");
  const evidence: Record<string, unknown> = { browserName };
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  const redo = page.getByRole("button", { name: "Redo", exact: true });
  const status = page.locator("[data-project-status]");
  const notice = (text: string) => page.getByRole("status").filter({ hasText: text });

  /** Runs a gesture that must be refused at release; asserts nothing changed. */
  async function refused(id: string, direction: string, dx: number, dy: number, message: string, midGesture?: () => Promise<void>) {
    await canvasNode(page, id).click({ position: { x: 8, y: 4 } });
    const before = {
      width: await declared(page, id, "width"),
      height: await declared(page, id, "height"),
      style: await styleAttribute(page, id),
      box: await box(page, id),
      undo: await undo.isEnabled(),
      redo: await redo.isEnabled(),
      status: await status.textContent(),
    };
    await drag(page, id, direction, dx, dy, midGesture);
    await expect(notice(message)).toBeVisible();
    expect(await declared(page, id, "width")).toBe(before.width);
    expect(await declared(page, id, "height")).toBe(before.height);
    expect(await styleAttribute(page, id)).toBe(before.style);
    expect(await undo.isEnabled()).toBe(before.undo);
    expect(await redo.isEnabled()).toBe(before.redo);
    expect(await status.textContent()).toBe(before.status);
    // Selection kept: the resize handles are still shown for it.
    await expect(page.locator('[data-resize-handle="e"]')).toBeVisible();
    return before;
  }

  // 1. A px width the flex layout decides (grow 1): refused at release, east edge and corner.
  const growBefore = await refused("grow", "e", -40, 0, "Width (px) doesn't render that size here, because other layout settings decide it");
  await refused("grow", "se", -40, 10, "Width (px) doesn't render that size here, because other layout settings decide it");
  expect(Math.abs((await box(page, "grow")).width - growBefore.box.width)).toBeLessThan(0.5);
  evidence.growPx = { refused: true, declaredWidth: growBefore.width, renderedWidth: growBefore.box.width };

  // 2. Combined geometry: px width + % height of an auto grid row. Narrowing the width wraps the text, the row
  // grows, so the % height renders taller than dragged — though each value renders on its own.
  const txtStart = await box(page, "txt");
  await refused("txt", "se", -300, 20, "Height (%) doesn't render that size here");
  evidence.combined = { refused: true, startWidth: txtStart.width, startHeight: txtStart.height, attempted: { width: txtStart.width - 300, height: txtStart.height + 20 } };
  // Each axis alone commits (the same element, the same release verification).
  await drag(page, "txt", "e", -300, 0);
  await expect.poll(() => declared(page, "txt", "width")).toBe(`${Math.round((txtStart.width - 300) * 100) / 100}px`);
  expect(await declared(page, "txt", "height")).toBe("100%");
  evidence.combinedWidthAlone = await declared(page, "txt", "width");
  await undo.click();
  await expect.poll(() => declared(page, "txt", "width")).toBe("400px");

  // 3. Controlled fixture: the % width's reference (refP's content box) changes after pointer-down.
  await refused("ref", "e", 60, 0, "Width (%) doesn't render that size here", async () => {
    await page.addStyleTag({ content: '[data-document-surface] [data-node-id="refP"] { width: 424px !important; }' });
  });
  await page.evaluate(() => document.querySelectorAll("style").forEach((style) => style.textContent?.includes('"refP"') && style.remove()));
  evidence.changedReference = { refused: true, declaredWidth: await declared(page, "ref", "width") };

  // 4. A legitimate clamp commits: aspect-locked corner far past max-width 300px → 300 × 150.
  await drag(page, "lock", "se", 600, 300);
  await expect.poll(() => declared(page, "lock", "width")).toBe("300px");
  expect(await declared(page, "lock", "height")).toBe("150px");
  const locked = await box(page, "lock");
  expect(Math.abs(locked.width - 300)).toBeLessThan(0.5);
  expect(Math.abs(locked.height - 150)).toBeLessThan(0.5);
  evidence.lockedClamp = { width: locked.width, height: locked.height };
  // No residual transaction: that one gesture is one Undo step.
  await undo.click();
  await expect.poll(() => declared(page, "lock", "width")).toBe("200px");

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${browserName}-release.json`), JSON.stringify(evidence, null, 1));
});
