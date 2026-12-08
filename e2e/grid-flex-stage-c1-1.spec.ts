import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { gotoApp } from "./support/gotoApp";
import { canvasNode } from "./support/inspector";
import { importDocument } from "./support/parityFixtures";
import { installDeclaredStyle } from "./support/declaredStyle";
import { exportHtmlCss } from "../src/features/export/utils/exportHtmlCss";
import type { EditorElementNode } from "../src/features/editor/types/document";
import { DEFAULT_FLEX_SETTINGS, type FlexChildSettings, type FlexContainerSettings, type GridContainerSettings } from "../src/features/editor/types/flowLayout";
import type { TrackList } from "../src/features/editor/types/gridTracks";

test.beforeEach(({ page }) => installDeclaredStyle(page));

/*
 * BC-17.7.C.1.1 — measured in Chromium, Firefox and WebKit:
 * 1. C1-QA-01 in the real editor: a 25% flex basis in two COLUMN containers
 *    (one definite height, one auto) is Unknown, never Shared; the same 25%
 *    in two equal-width ROW containers is Shared (resolved px); subgrid in a
 *    parent Grid vs subgrid under a Flex parent: "Subgrid (active axes)" is
 *    Mixed.
 * 2. C1-QA-02/03: the explicit "Set the same column tracks on every grid…"
 *    replace (one Undo step, Redo), implicit-track reorder, and bulk start
 *    lines — Design, Preview and Export of the same records agree.
 * Evidence: test-results/bc17-7-c1-1/<browser>-<test>.json.
 */

const OUT = path.join("test-results", "bc17-7-c1-1");
const SURFACE = "[data-document-surface]";
const px = (value: number) => ({ value, unit: "px" as const });
const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector panel" });

function save(name: string, data: unknown) {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify(data, null, 1));
}

async function openSection(page: Page, name: string) {
  const header = inspector(page).getByRole("button", { name, exact: true });
  if ((await header.getAttribute("aria-expanded")) !== "true") await header.click();
  await expect(header).toHaveAttribute("aria-expanded", "true");
}

async function selectPair(page: Page, first: string, second: string) {
  await canvasNode(page, first).click({ position: { x: 5, y: 5 } });
  await canvasNode(page, second).click({ position: { x: 5, y: 5 }, modifiers: ["Shift"] });
  await expect(inspector(page).getByText(/2 elements selected|2 selected/).first()).toBeVisible();
}

const flexSettings = (direction: "row" | "column"): FlexContainerSettings => ({ ...DEFAULT_FLEX_SETTINGS, direction });

const flexItem = (id: string, child: Partial<FlexChildSettings>): EditorElementNode => ({
  id,
  htmlId: id,
  tag: "div",
  size: { width: px(100), height: px(30) },
  spacing: { padding: { top: 10, right: 10, bottom: 10, left: 10 } },
  flexChild: { grow: 0, shrink: 1, basis: "auto", alignSelf: "auto", ...child },
});

const gridBox = (id: string, width: number, height: number, grid: Partial<GridContainerSettings>, children: EditorElementNode[] = []): EditorElementNode => ({
  id,
  htmlId: id,
  tag: "div",
  size: { width: px(width), height: px(height) },
  spacing: { padding: { top: 20, right: 20, bottom: 20, left: 20 } },
  flowLayout: { display: "grid", grid: { columns: 1, rows: "auto", rowGap: 0, columnGap: 0, ...grid } },
  children,
});

test("C1-QA-01: context-aware effective comparison in the editor", async ({ page, browserName }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1600, height: 1400 });
  await gotoApp(page);
  const percent = { basis: { value: 25, unit: "%" as const } };
  const fixture: EditorElementNode = {
    id: "page-root",
    tag: "page",
    children: [
      // Column containers: a definite 200px height vs an auto height (the % behaves as content there).
      { id: "colDef", htmlId: "colDef", tag: "div", size: { width: px(300), height: px(200) }, flowLayout: { display: "flex", flex: flexSettings("column") }, children: [flexItem("pa", { ...percent, grow: 1 })] },
      { id: "colAuto", htmlId: "colAuto", tag: "div", flowLayout: { display: "flex", flex: flexSettings("column") }, children: [flexItem("pb", percent)] },
      // Row containers of the same width: 25% resolves to the same px.
      { id: "rowA", htmlId: "rowA", tag: "div", size: { width: px(402), height: px(60) }, flowLayout: { display: "flex", flex: flexSettings("row") }, children: [flexItem("ra", { ...percent, grow: 0 })] },
      { id: "rowB", htmlId: "rowB", tag: "div", size: { width: px(402), height: px(60) }, flowLayout: { display: "flex", flex: flexSettings("row") }, children: [flexItem("rb", { ...percent, shrink: 0 })] },
      // Subgrid columns inside a parent Grid (active) vs under a Flex parent (inactive).
      gridBox("pg", 442, 140, { columns: 2 }, [gridBox("sa", 300, 80, { subgrid: { columns: true }, rowGap: 4 })]),
      { id: "fx", htmlId: "fx", tag: "div", size: { width: px(442), height: px(140) }, flowLayout: { display: "flex" }, children: [gridBox("sc", 300, 80, { subgrid: { columns: true }, rowGap: 8 })] },
    ],
  };
  await importDocument(page, fixture, "sc");
  const evidence: Record<string, unknown> = { browserName };
  const basisGroup = () => inspector(page).getByRole("group", { name: "Basis", exact: true });

  // Measured: the two column items' basis resolves differently (50px vs content), yet both compute "25%".
  evidence.columnBasisComputed = await page.evaluate(() =>
    ["pa", "pb"].map((id) => {
      const element = document.querySelector(`[data-document-surface] [data-node-id="${id}"]`);
      return element ? { flexBasis: getComputedStyle(element).flexBasis, height: Math.round(element.getBoundingClientRect().height) } : null;
    }),
  );
  await selectPair(page, "pa", "pb");
  await openSection(page, "Flex item");
  await expect(basisGroup().getByRole("button", { pressed: true })).toHaveCount(0);
  // BC-17.7.D: both items are read; the note says the values can't be compared (not that they couldn't be read).
  await expect(inspector(page).getByText(/depend on their containers/).first()).toBeVisible();
  await expect(inspector(page).getByText(/couldn't be read/)).toHaveCount(0);
  evidence.columnBasis = "Unknown (not comparable)";

  await selectPair(page, "ra", "rb");
  await openSection(page, "Flex item");
  await expect(basisGroup().getByRole("button", { name: "Fixed" })).toHaveAttribute("aria-pressed", "true");
  // 25% of each row container's content width (equal widths → one resolved px value: Shared).
  const quarter = await canvasNode(page, "rowA").evaluate((element) => {
    const style = getComputedStyle(element);
    return String(Math.round((element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)) * 0.25 * 100) / 100);
  });
  await expect(inspector(page).getByRole("spinbutton", { name: "Basis length" })).toHaveValue(quarter);
  evidence.rowBasis = await inspector(page).getByRole("spinbutton", { name: "Basis length" }).inputValue();

  await selectPair(page, "sa", "sc");
  await openSection(page, "Content Layout");
  const comparison = inspector(page).getByRole("list", { name: "Layout comparison" });
  await expect(comparison).toContainText("Subgrid (active axes): Mixed");
  evidence.subgrid = await comparison.innerText();
  save(`${browserName}-effective`, evidence);
});

test("C1-QA-02/03: bulk structured edits and implicit-track reorder — Design, Preview, Export", async ({ page, browserName }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1600, height: 1400 });
  await gotoApp(page);
  const typed: TrackList = [
    { id: "c1", kind: "track", size: { kind: "length", length: px(100) } },
    { id: "c2", kind: "track", size: { kind: "fr", fr: 1 } },
  ];
  // No padding: a bare div's default padding would make the item taller than a 40px implicit track.
  const item = (id: string, extra: Partial<EditorElementNode> = {}): EditorElementNode => ({ id, htmlId: id, tag: "div", spacing: { padding: { top: 0, right: 0, bottom: 0, left: 0 } }, ...extra });
  const fixture: EditorElementNode = {
    id: "page-root",
    tag: "page",
    children: [
      gridBox("ga", 442, 80, { template: { columns: typed }, rowGap: 4 }),
      gridBox("gb", 442, 80, { columns: 3, rowGap: 8 }),
      gridBox("gi", 202, 320, { autoRows: [{ kind: "length", length: px(40) }, { kind: "length", length: px(80) }] }, ["i1", "i2", "i3", "i4"].map((id) => item(id))),
      gridBox("la", 342, 80, { columns: 3 }, [item("li1", { size: { width: px(20), height: px(20) }, gridChild: { columnStart: "auto", columnSpan: 1, rowStart: "auto", rowSpan: 1, justifySelf: "start" } })]),
      gridBox("lb", 342, 80, { columns: 3 }, [item("li2", { size: { width: px(20), height: px(20) }, gridChild: { columnStart: "auto", columnSpan: 1, rowStart: "auto", rowSpan: 1, justifySelf: "start", order: 2 } })]),
    ],
  };
  await importDocument(page, fixture, "li2");
  const evidence: Record<string, unknown> = { browserName };
  const columns = (id: string) => canvasNode(page, id).evaluate((element) => getComputedStyle(element).gridTemplateColumns);

  // Different column tracks: Mixed; the explicit replace's first change sets the same tracks on both, one Undo step.
  await selectPair(page, "ga", "gb");
  await openSection(page, "Content Layout");
  await expect(inspector(page).getByText("The grids have different column tracks.")).toBeVisible();
  const before = { ga: await columns("ga"), gb: await columns("gb") };
  evidence.before = before;
  await inspector(page).getByRole("button", { name: "Set the same column tracks on every grid…" }).click();
  expect(await columns("gb")).toBe(before.gb);
  await inspector(page).getByRole("button", { name: "Add column track" }).click();
  await expect.poll(() => columns("gb")).toBe("100px 150px 150px");
  expect(await columns("ga")).toBe("100px 150px 150px");
  // Each grid keeps its own row gap.
  expect(await canvasNode(page, "gb").evaluate((element) => getComputedStyle(element).rowGap)).toBe("8px");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => columns("gb")).toBe(before.gb);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect.poll(() => columns("gb")).toBe("100px 150px 150px");

  // Implicit tracks: 40, 80 repeating → reordered to 80, 40 (single selection).
  const heights = (at: (id: string) => ReturnType<Page["locator"]>) =>
    Promise.all(["i1", "i2", "i3", "i4"].map((id) => at(id).evaluate((element) => Math.round(element.getBoundingClientRect().height))));
  const design = (id: string) => page.locator(`${SURFACE} [data-node-id="${id}"]`);
  expect(await heights(design)).toEqual([40, 80, 40, 80]);
  await canvasNode(page, "gi").click({ position: { x: 5, y: 5 } });
  await openSection(page, "Content Layout");
  await inspector(page).getByRole("button", { name: "Move auto rows 2 up" }).click();
  await expect.poll(() => heights(design)).toEqual([80, 40, 80, 40]);

  // Bulk start line: both items start at line 3 of their own 3-column grid (content 300px → x = 200).
  await selectPair(page, "li1", "li2");
  await openSection(page, "Grid item");
  await inspector(page).getByRole("group", { name: "Column start", exact: true }).getByRole("button", { name: "Fixed" }).click();
  const startLine = inspector(page).getByRole("spinbutton", { name: "Column start line" });
  await startLine.fill("3");
  await startLine.press("Enter");
  const offsetX = (at: (id: string) => ReturnType<Page["locator"]>, child: string, parent: string) =>
    Promise.all([at(child).evaluate((element) => element.getBoundingClientRect().left), at(parent).evaluate((element) => element.getBoundingClientRect().left)]).then(([a, b]) => Math.round(a - b - 21));
  await expect.poll(() => offsetX(design, "li1", "la")).toBe(200);
  expect(await offsetX(design, "li2", "lb")).toBe(200);
  evidence.design = { ga: await columns("ga"), gb: await columns("gb"), implicit: await heights(design), lines: [await offsetX(design, "li1", "la"), await offsetX(design, "li2", "lb")] };

  await page.getByRole("button", { name: "Enter Preview" }).click();
  await expect(page.getByRole("button", { name: "Exit Preview" })).toBeVisible();
  evidence.preview = { ga: await columns("ga"), gb: await columns("gb"), implicit: await heights(design), lines: [await offsetX(design, "li1", "la"), await offsetX(design, "li2", "lb")] };
  expect(evidence.preview).toEqual(evidence.design);
  await page.getByRole("button", { name: "Exit Preview" }).click();

  // Export of the records the edits produce.
  const replaced: TrackList = [...typed, { id: "c3", kind: "track", size: { kind: "minmax", min: { kind: "length", length: px(0) }, max: { kind: "fr", fr: 1 } } }];
  const after: EditorElementNode = {
    ...fixture,
    children: [
      gridBox("ga", 442, 80, { template: { columns: replaced }, rowGap: 4 }),
      gridBox("gb", 442, 80, { columns: 3, template: { columns: replaced }, rowGap: 8 }),
      gridBox("gi", 202, 320, { autoRows: [{ kind: "length", length: px(80) }, { kind: "length", length: px(40) }] }, ["i1", "i2", "i3", "i4"].map((id) => item(id))),
      gridBox("la", 342, 80, { columns: 3 }, [item("li1", { size: { width: px(20), height: px(20) }, gridChild: { columnStart: 3, columnSpan: 1, rowStart: "auto", rowSpan: 1, justifySelf: "start" } })]),
      gridBox("lb", 342, 80, { columns: 3 }, [item("li2", { size: { width: px(20), height: px(20) }, gridChild: { columnStart: 3, columnSpan: 1, rowStart: "auto", rowSpan: 1, justifySelf: "start", order: 2 } })]),
    ],
  };
  const exported = exportHtmlCss(after, { mode: "standalone", title: "C.1.1 bulk" });
  expect(exported.ok).toBe(true);
  const exportPage = await page.context().newPage();
  await exportPage.setViewportSize({ width: 1600, height: 1400 });
  await exportPage.setContent(exported.files[0].content);
  const exportAt = (id: string) => exportPage.locator(`#${id}`);
  const exportColumns = (id: string) => exportAt(id).evaluate((element) => getComputedStyle(element).gridTemplateColumns);
  evidence.export = { ga: await exportColumns("ga"), gb: await exportColumns("gb"), implicit: await heights(exportAt), lines: [await offsetX(exportAt, "li1", "la"), await offsetX(exportAt, "li2", "lb")] };
  expect(evidence.export).toEqual(evidence.design);
  save(`${browserName}-bulk-structured`, evidence);
});
