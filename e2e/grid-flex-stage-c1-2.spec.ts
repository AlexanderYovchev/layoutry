import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { gotoApp } from "./support/gotoApp";
import { canvasNode } from "./support/inspector";
import { importDocument } from "./support/parityFixtures";
import { installDeclaredStyle } from "./support/declaredStyle";
import type { EditorElementNode } from "../src/features/editor/types/document";
import { DEFAULT_FLEX_SETTINGS } from "../src/features/editor/types/flowLayout";
import type { WritingModeValue } from "../src/features/editor/types/logicalProperties";

test.beforeEach(({ page }) => installDeclaredStyle(page));

/*
 * BC-17.7.C.1.2 (C11-QA-01) — a percentage flex basis in the real editor,
 * measured in Chromium, Firefox and WebKit: the main axis follows the
 * container's writing mode (a row in vertical-rl runs along the HEIGHT).
 * (Containers are 2px larger than their content box: the editor gives a bare
 * container a 1px border.)
 * - 25% in a vertical-rl row 400px high and 25% in a horizontal row 400px
 *   wide both render 100px → Shared (Fixed, 100).
 * - 25% in vertical-rl rows 400px vs 800px high (equal widths) render 100
 *   vs 200px → Mixed (C.1.1 resolved both against the equal WIDTH: Shared).
 * - 25% vs a 100px basis, both rendering 100px → Unknown: a measured size
 *   doesn't establish that the percentage and the length are equivalent.
 * Evidence: test-results/bc17-7-c1-2/<browser>-basis.json.
 */

const OUT = path.join("test-results", "bc17-7-c1-2");
const px = (value: number) => ({ value, unit: "px" as const });
const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector panel" });
const basisGroup = (page: Page) => inspector(page).getByRole("group", { name: "Basis", exact: true });
// BC-17.7.D: Unknown says why; every element here is read, so the note says the values can't be compared.
const UNKNOWN_NOTE = /depend on their containers/;
const UNREADABLE_NOTE = /couldn't be read/;

async function openSection(page: Page, name: string) {
  const header = inspector(page).getByRole("button", { name, exact: true });
  if ((await header.getAttribute("aria-expanded")) !== "true") await header.click();
  await expect(header).toHaveAttribute("aria-expanded", "true");
}

async function selectPair(page: Page, first: string, second: string) {
  await canvasNode(page, first).click({ position: { x: 5, y: 5 } });
  await canvasNode(page, second).click({ position: { x: 5, y: 5 }, modifiers: ["Shift"] });
  await expect(inspector(page).getByText(/2 elements selected|2 selected/).first()).toBeVisible();
  await openSection(page, "Flex item");
}

const row = (id: string, width: number, height: number, mode: WritingModeValue, basis: EditorElementNode["flexChild"]): EditorElementNode => ({
  id,
  htmlId: id,
  tag: "div",
  size: { width: px(width), height: px(height) },
  spacing: { padding: { top: 0, right: 0, bottom: 0, left: 0 } },
  typography: { writingMode: mode },
  flowLayout: { display: "flex", flex: { ...DEFAULT_FLEX_SETTINGS, direction: "row" } },
  children: [{ id: `${id}-item`, htmlId: `${id}-item`, tag: "div", spacing: { padding: { top: 0, right: 0, bottom: 0, left: 0 } }, flexChild: basis }],
});

test("C11-QA-01: percentage basis follows the writing mode in the editor", async ({ page, browserName }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1600, height: 1400 });
  await gotoApp(page);
  const percent = { grow: 0, shrink: 0, basis: { value: 25, unit: "%" as const }, alignSelf: "auto" as const };
  const fixture: EditorElementNode = {
    id: "page-root",
    tag: "page",
    children: [
      // Each item has its own order (one item per container: no visual effect) so the records differ and the
      // Inspector shows the effective bulk Basis row, not the identical-records section.
      row("vA", 202, 402, "vertical-rl", { ...percent, order: 1 }),
      row("vB", 202, 802, "vertical-rl", { ...percent, order: 2 }),
      row("hC", 402, 102, "horizontal-tb", { ...percent, order: 3 }),
      row("vD", 202, 402, "vertical-rl", { ...percent, basis: px(100), order: 4 }),
    ],
  };
  await importDocument(page, fixture, "vA-item");
  const evidence: Record<string, unknown> = { browserName };
  // Rendered main sizes (height in the vertical rows, width in the horizontal one).
  evidence.rendered = await page.evaluate(() =>
    Object.fromEntries(
      [["vA", "height"], ["vB", "height"], ["hC", "width"], ["vD", "height"]].map(([id, axis]) => {
        const container = document.querySelector(`[data-document-surface] [data-node-id="${id}"]`);
        const item = document.querySelector(`[data-document-surface] [data-node-id="${id}-item"]`);
        const size = item ? Math.round(item.getBoundingClientRect()[axis === "height" ? "height" : "width"] * 100) / 100 : null;
        return [id, { writingMode: container ? getComputedStyle(container).writingMode : null, itemMain: size, computedBasis: item ? getComputedStyle(item).flexBasis : null }];
      }),
    ),
  );
  expect(evidence.rendered).toMatchObject({
    vA: { writingMode: "vertical-rl", itemMain: 100 },
    vB: { writingMode: "vertical-rl", itemMain: 200 },
    hC: { writingMode: "horizontal-tb", itemMain: 100 },
    vD: { writingMode: "vertical-rl", itemMain: 100 },
  });

  // Same rendered 100px from two percentages on different physical axes: Shared.
  await selectPair(page, "vA-item", "hC-item");
  await expect(basisGroup(page).getByRole("button", { name: "Fixed" })).toHaveAttribute("aria-pressed", "true");
  await expect(inspector(page).getByRole("spinbutton", { name: "Basis length" })).toHaveValue("100");
  evidence.verticalVsHorizontal = "Shared 100";

  // Equal widths, different heights: Mixed (no option, no Unknown note under the row).
  await selectPair(page, "vA-item", "vB-item");
  await expect(basisGroup(page).getByRole("button", { pressed: true })).toHaveCount(0);
  await expect(inspector(page).getByRole("spinbutton", { name: "Basis length" })).toHaveCount(0);
  await expect(inspector(page).getByText(UNKNOWN_NOTE)).toHaveCount(0);
  await expect(inspector(page).getByText("Mixed values across the selection").first()).toBeAttached();
  evidence.verticalHeights = "Mixed";

  // 25% vs 100px, both rendering 100px: Unknown, never Shared.
  await selectPair(page, "vA-item", "vD-item");
  await expect(basisGroup(page).getByRole("button", { pressed: true })).toHaveCount(0);
  await expect(inspector(page).getByText(UNKNOWN_NOTE).first()).toBeVisible();
  await expect(inspector(page).getByText(UNREADABLE_NOTE)).toHaveCount(0);
  evidence.percentVsLength = "Unknown (not comparable)";

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${browserName}-basis.json`), JSON.stringify(evidence, null, 1));
});
