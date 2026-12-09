import fs from "node:fs";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { gotoApp } from "./support/gotoApp";
import { canvasNode } from "./support/inspector";
import { dataUrlOf } from "./support/imageUploads";
import { importDocument } from "./support/parityFixtures";
import { installDeclaredStyle } from "./support/declaredStyle";
import { exportHtmlCss } from "../src/features/export/utils/exportHtmlCss";
import type { EditorElementNode } from "../src/features/editor/types/document";
import type { GridContainerSettings } from "../src/features/editor/types/flowLayout";

test.beforeEach(({ page }) => installDeclaredStyle(page));

/*
 * BC-17.7.C.1 — measured in Chromium, Firefox and WebKit:
 * 1. C-QA-01/02: multi-selection Content Layout compares EFFECTIVE values in
 *    the real editor (16px = 1rem; 1em under different font sizes differs;
 *    percentage gaps resolve per container; equivalent track lists are one
 *    editor; different resolved tracks are reported), and a bulk edit
 *    writes one field on every grid in one Undo step.
 * 2. C-QA-04: non-stretched grid items with padding, borders, long text,
 *    an authored minimum, a fixed-size child and margins — item box vs its
 *    cell, on Design, Preview and Export (classified, not just asserted).
 * 3. C-QA-06: Place items / Place self from the Inspector render both
 *    longhands (Design and Preview; Export of the same record).
 * 4. C-QA-05: an end-line placement past a legacy grid's tracks renders in
 *    implicit tracks inside the grid.
 * Evidence: test-results/bc17-7-c1/<browser>-<test>.json.
 */

const OUT = path.join("test-results", "bc17-7-c1");
const SURFACE = "[data-document-surface]";
const px = (value: number) => ({ value, unit: "px" as const });
const NO_PADDING = { padding: { top: 0, right: 0, bottom: 0, left: 0 } };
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

const grid = (id: string, width: number, extra: Partial<GridContainerSettings>, more: Partial<EditorElementNode> = {}): EditorElementNode => ({
  id,
  htmlId: id,
  tag: "div",
  // 20px padding so a click at (5, 5) selects the grid itself; the default 1px border makes the content box width − 42.
  size: { width: px(width), height: px(80) },
  spacing: { padding: { top: 20, right: 20, bottom: 20, left: 20 } },
  flowLayout: { display: "grid", grid: { columns: 2, rows: "auto", rowGap: 0, columnGap: 0, ...extra } },
  children: [],
  ...more,
});

test("C-QA-01/02: effective multi-selection Content Layout and per-field bulk edits", async ({ page, browserName }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1600, height: 1400 });
  await gotoApp(page);
  const typedTwo: GridContainerSettings["template"] = {
    columns: [{ id: "eq", kind: "repeat", count: 2, tracks: [{ kind: "minmax", min: { kind: "length", length: px(0) }, max: { kind: "fr", fr: 1 } }] }],
  };
  const fixture: EditorElementNode = {
    id: "page-root",
    tag: "page",
    children: [
      grid("g16", 442, { rowGap: 16 }),
      grid("grem", 442, { rowGap: { value: 1, unit: "rem" } }),
      grid("gem16", 442, { rowGap: { value: 1, unit: "em" } }),
      grid("gem20", 442, { rowGap: { value: 1, unit: "em" } }, { typography: { fontSize: px(20) } }),
      grid("gp400", 442, { columnGap: { value: 10, unit: "%" } }),
      grid("gpx40", 442, { columnGap: 40 }),
      grid("gp800", 842, { columnGap: { value: 10, unit: "%" } }),
      grid("tPreset", 442, {}),
      grid("tTyped", 442, { template: typedTwo }),
      grid("tWide", 642, {}),
    ],
  };
  await importDocument(page, fixture, "tWide");
  const gap = (name: string) => inspector(page).getByRole("spinbutton", { name });
  const evidence: Record<string, unknown> = { browserName };

  // 16px and 1rem: authored differently, the same rendered gap.
  await selectPair(page, "g16", "grem");
  await openSection(page, "Content Layout");
  await expect(gap("Row gap (px)")).toHaveValue("16");
  evidence.pxVsRem = await gap("Row gap (px)").inputValue();

  // One field, every grid, one Undo step; each keeps its own gap representation.
  await inspector(page).getByRole("group", { name: "Align items", exact: true }).getByRole("button", { name: "Center" }).click();
  for (const id of ["g16", "grem"]) await expect.poll(() => canvasNode(page, id).evaluate((element) => getComputedStyle(element).alignItems)).toBe("center");
  expect(await canvasNode(page, "grem").evaluate((element) => getComputedStyle(element).rowGap)).toBe("16px");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  for (const id of ["g16", "grem"]) await expect.poll(() => canvasNode(page, id).evaluate((element) => getComputedStyle(element).alignItems)).toBe("normal");

  // The same 1em under different font sizes: different rendered gaps — Mixed.
  await selectPair(page, "gem16", "gem20");
  await openSection(page, "Content Layout");
  await expect(gap("Row gap (px)")).toHaveAttribute("placeholder", "Mixed");
  evidence.emUnderDifferentFonts = await gap("Row gap (px)").getAttribute("placeholder");

  // 10% of a 400px content box = 40px beside a 40px gap: BC-17.7.D.1 (D-QA-06) — equal px isn't established
  // equivalence for a percentage (shrink-to-fit containers lay them out differently): Unknown. 10% of 800px differs (Mixed).
  await selectPair(page, "gp400", "gpx40");
  await openSection(page, "Content Layout");
  await expect(gap("Column gap (px)")).toHaveAttribute("placeholder", "Unknown");
  await selectPair(page, "gp400", "gp800");
  await openSection(page, "Content Layout");
  await expect(gap("Column gap (px)")).toHaveAttribute("placeholder", "Mixed");

  // A preset and the equal typed list: one shared editor, no geometry note.
  await selectPair(page, "tPreset", "tTyped");
  await openSection(page, "Content Layout");
  await expect(inspector(page).getByLabel("Apply a grid preset", { exact: true })).toBeVisible();
  await expect(inspector(page).getByText(/Rendered column tracks/)).toHaveCount(0);

  // The same settings in a wider container: one editor, and the resolved tracks are reported as Mixed.
  await selectPair(page, "tPreset", "tWide");
  await openSection(page, "Content Layout");
  await expect(inspector(page).getByText(/Rendered column tracks: Mixed/)).toBeVisible();
  evidence.resolvedTracks = await Promise.all(["tPreset", "tWide"].map((id) => canvasNode(page, id).evaluate((element) => getComputedStyle(element).gridTemplateColumns)));

  save(`${browserName}-effective`, evidence);
});

/* ---------------------------------------------------------------- C-QA-04 */

const CONTAINMENT: EditorElementNode = {
  id: "page-root",
  tag: "page",
  children: [
    {
      id: "cont",
      htmlId: "cont",
      tag: "div",
      size: { width: px(302), height: px(242) },
      spacing: NO_PADDING,
      flowLayout: {
        display: "grid",
        grid: {
          columns: 1,
          rows: "auto",
          rowGap: 0,
          columnGap: 0,
          template: { columns: [{ id: "c", kind: "repeat", count: 3, tracks: [{ kind: "length", length: px(100) }] }] },
          autoRows: [{ kind: "length", length: px(60) }],
          justifyItems: "start",
          alignItems: "start",
        },
      },
      children: [
        // Padding + border, wrappable text.
        { id: "padded", htmlId: "padded", tag: "p", text: "word word word word word word word", spacing: { padding: { top: 10, right: 10, bottom: 10, left: 10 } }, border: { top: { width: px(4), style: "solid", color: "#000000" }, right: { width: px(4), style: "solid", color: "#000000" }, bottom: { width: px(4), style: "solid", color: "#000000" }, left: { width: px(4), style: "solid", color: "#000000" } } },
        // One long unbreakable word.
        { id: "longword", htmlId: "longword", tag: "p", text: "Pneumonoultramicroscopicsilicovolcanoconiosis" },
        // An authored minimum wider than the cell.
        { id: "minw", htmlId: "minw", tag: "p", text: "min", sizeConstraints: { minWidth: 150 } },
        // A container holding a fixed-size (resized) child wider than the cell.
        {
          id: "holder",
          htmlId: "holder",
          tag: "div",
          spacing: NO_PADDING,
          children: [{ id: "wide", htmlId: "wide", tag: "div", size: { width: px(180), height: px(20) }, spacing: NO_PADDING }],
        },
        // Margins with wrappable text.
        { id: "margined", htmlId: "margined", tag: "p", text: "word word word word word word", spacing: { margin: { top: 0, right: 10, bottom: 0, left: 10 } } },
        // An intrinsic replaced element: an 8192 × 1 PNG.
        { id: "img", htmlId: "img", tag: "img", src: dataUrlOf("upload-8192x1.png", "image/png"), displayName: "Very wide" },
      ],
    },
  ],
};

type Locate = (id: string) => Locator;

async function containment(at: Locate) {
  const grid = await at("cont").evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return { x: rect.left + parseFloat(style.borderLeftWidth), y: rect.top + parseFloat(style.borderTopWidth) };
  });
  const out: Record<string, unknown> = {};
  const ids = ["padded", "longword", "minw", "holder", "margined", "img"];
  for (const [index, id] of ids.entries()) {
    const cell = { left: (index % 3) * 100, right: (index % 3) * 100 + 100 };
    const item = await at(id).evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return {
        left: rect.left,
        right: rect.right,
        width: rect.width,
        marginLeft: parseFloat(style.marginLeft),
        marginRight: parseFloat(style.marginRight),
        contentOverflowsItem: element.scrollWidth > element.clientWidth + 1,
        maxWidth: style.maxWidth,
        minWidth: style.minWidth,
        // The widest descendant box (the fixed-size child of "holder").
        childWidth: element.firstElementChild ? element.firstElementChild.getBoundingClientRect().width : null,
      };
    });
    const left = Math.round(item.left - grid.x);
    const right = Math.round(item.right - grid.x);
    out[id] = { ...item, left, right, cell, itemInsideCell: left >= cell.left - 1 && right <= cell.right + 1, marginBoxInsideCell: left - item.marginLeft >= cell.left - 1 && right + item.marginRight <= cell.right + 1 };
  }
  return out;
}

test("C-QA-04: non-stretched grid item containment — Design, Preview, Export", async ({ page, browserName }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1600, height: 1200 });
  await gotoApp(page);
  await importDocument(page, CONTAINMENT, "img");
  const canvas: Locate = (id) => page.locator(`${SURFACE} [data-node-id="${id}"]`);
  const evidence: Record<string, unknown> = { browserName };
  evidence.design = await containment(canvas);
  await page.getByRole("button", { name: "Enter Preview" }).click();
  await expect(page.getByRole("button", { name: "Exit Preview" })).toBeVisible();
  evidence.preview = await containment(canvas);
  const exported = exportHtmlCss(CONTAINMENT, { mode: "standalone", title: "C.1 containment" });
  expect(exported.ok).toBe(true);
  const exportPage = await page.context().newPage();
  await exportPage.setViewportSize({ width: 1600, height: 1200 });
  await exportPage.setContent(exported.files[0].content);
  evidence.export = await containment((id) => exportPage.locator(`#${id}`));
  save(`${browserName}-containment`, evidence);

  for (const surface of ["design", "preview", "export"] as const) {
    const result = evidence[surface] as Record<string, { itemInsideCell: boolean; marginBoxInsideCell: boolean; width: number; contentOverflowsItem: boolean }>;
    // Editor-generated containment holds: padding, border, long text, a fixed child and an intrinsic image never widen the item past its cell.
    for (const id of ["padded", "longword", "holder", "img"]) expect(result[id].itemInsideCell, `${browserName} ${surface} ${id} item box inside its cell`).toBe(true);
    // Margins: the margin box stays inside the cell (available space excludes margins).
    expect(result.margined.marginBoxInsideCell, `${browserName} ${surface} margined margin box`).toBe(true);
    // An authored min-width wider than the cell wins over the editor's max-width (CSS: min beats max) — authored, native overflow.
    expect(Math.round(result.minw.width), `${browserName} ${surface} authored min-width honoured`).toBe(150);
    // A long unbreakable word / a fixed-size child overflow the (contained) item box: native content overflow, not clipped.
    expect(result.longword.contentOverflowsItem, `${browserName} ${surface} long word overflows its item`).toBe(true);
    // A fixed-size (180px) child of a non-stretched item: Layoutry's containment rule (max-width: 100%) keeps it inside the item.
    expect(result.holder.contentOverflowsItem, `${browserName} ${surface} fixed child contained by its item`).toBe(false);
  }
});

/* ---------------------------------------------------------------- C-QA-06 / C-QA-05 */

test("C-QA-06 / C-QA-05: place-* from the Inspector, and end lines past a legacy grid", async ({ page, browserName }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1600, height: 1200 });
  await gotoApp(page);
  const fixture: EditorElementNode = {
    id: "page-root",
    tag: "page",
    children: [
      {
        id: "pg",
        htmlId: "pg",
        tag: "div",
        size: { width: px(442), height: px(242) },
        spacing: { padding: { top: 20, right: 20, bottom: 20, left: 20 } },
        flowLayout: { display: "grid", grid: { columns: 2, rows: 2, rowGap: 0, columnGap: 0 } },
        children: [
          { id: "p1", htmlId: "p1", tag: "div", size: { width: px(40), height: px(20) }, spacing: NO_PADDING },
          { id: "p2", htmlId: "p2", tag: "div", size: { width: px(40), height: px(20) }, spacing: NO_PADDING },
        ],
      },
      {
        id: "small",
        htmlId: "small",
        tag: "div",
        size: { width: px(402), height: px(62) },
        spacing: NO_PADDING,
        flowLayout: { display: "grid", grid: { columns: 2, rows: "auto", rowGap: 0, columnGap: 0 } },
        children: [{ id: "far", htmlId: "far", tag: "div", spacing: NO_PADDING, size: { width: px(30), height: px(20) }, gridChild: { columnStart: 3, columnSpan: 1, columnEnd: 5, rowStart: "auto", rowSpan: 1 } }],
      },
    ],
  };
  await importDocument(page, fixture, "far");
  const offset = (id: string, parent: string) =>
    page.evaluate(
      ([child, container]) => {
        const c = document.querySelector(`[data-document-surface] [data-node-id="${container}"]`)!;
        const style = getComputedStyle(c);
        const box = c.getBoundingClientRect();
        const item = document.querySelector(`[data-document-surface] [data-node-id="${child}"]`)!.getBoundingClientRect();
        return { x: Math.round(item.left - box.left - parseFloat(style.borderLeftWidth) - parseFloat(style.paddingLeft)), y: Math.round(item.top - box.top - parseFloat(style.borderTopWidth) - parseFloat(style.paddingTop)) };
      },
      [id, parent],
    );
  const evidence: Record<string, unknown> = { browserName };

  // Place items: Center — both longhands, one Undo step: a 40 × 20 item centred in its 200 × 100 cell.
  await canvasNode(page, "pg").click({ position: { x: 5, y: 5 } });
  await openSection(page, "Content Layout");
  await inspector(page).getByRole("group", { name: "Place items", exact: true }).getByRole("button", { name: "Center" }).click();
  await expect.poll(() => offset("p1", "pg")).toEqual({ x: 80, y: 40 });
  evidence.placeItemsCenter = await offset("p1", "pg");
  // Place self on p2: End — bottom-right of its cell (cell x 200..400, y 0..100).
  await canvasNode(page, "p2").click({ position: { x: 5, y: 5 } });
  await openSection(page, "Grid item");
  await inspector(page).getByRole("group", { name: "Place self", exact: true }).getByRole("button", { name: "End" }).click();
  await expect.poll(() => offset("p2", "pg")).toEqual({ x: 360, y: 80 });
  evidence.placeSelfEnd = await offset("p2", "pg");
  await page.getByRole("button", { name: "Enter Preview" }).click();
  await expect(page.getByRole("button", { name: "Exit Preview" })).toBeVisible();
  expect(await offset("p1", "pg")).toEqual({ x: 80, y: 40 });
  expect(await offset("p2", "pg")).toEqual({ x: 360, y: 80 });
  await page.getByRole("button", { name: "Exit Preview" }).click();

  // End lines past a 2-column legacy grid: implicit tracks inside the grid (the fr tracks give way); the item stays inside it.
  const far = await page.evaluate(() => {
    const grid = document.querySelector('[data-document-surface] [data-node-id="small"]')!.getBoundingClientRect();
    const item = document.querySelector('[data-document-surface] [data-node-id="far"]')!.getBoundingClientRect();
    const style = getComputedStyle(document.querySelector('[data-document-surface] [data-node-id="small"]')!);
    return { left: Math.round(item.left - grid.left), right: Math.round(item.right - grid.left), gridWidth: Math.round(grid.width), columns: style.gridTemplateColumns };
  });
  evidence.endLinesPastLegacyGrid = far;
  expect(far.right).toBeLessThanOrEqual(far.gridWidth);
  expect(far.columns.split(" ").length).toBeGreaterThanOrEqual(4);

  // Export of the same records (both longhands, end lines) matches Design.
  const exported = exportHtmlCss(
    {
      ...fixture,
      children: [
        { ...fixture.children![0], flowLayout: { display: "grid", grid: { columns: 2, rows: 2, rowGap: 0, columnGap: 0, justifyItems: "center", alignItems: "center" } }, children: [fixture.children![0].children![0], { ...fixture.children![0].children![1], gridChild: { columnStart: "auto", columnSpan: 1, rowStart: "auto", rowSpan: 1, justifySelf: "end", alignSelf: "end" } }] },
        fixture.children![1],
      ],
    },
    { mode: "standalone", title: "C.1 place" },
  );
  const exportPage = await page.context().newPage();
  await exportPage.setViewportSize({ width: 1600, height: 1200 });
  await exportPage.setContent(exported.files[0].content);
  const exportOffset = (id: string, parent: string) =>
    exportPage.evaluate(
      ([child, container]) => {
        const c = document.getElementById(container)!;
        const style = getComputedStyle(c);
        const box = c.getBoundingClientRect();
        const item = document.getElementById(child)!.getBoundingClientRect();
        return { x: Math.round(item.left - box.left - parseFloat(style.borderLeftWidth) - parseFloat(style.paddingLeft)), y: Math.round(item.top - box.top - parseFloat(style.borderTopWidth) - parseFloat(style.paddingTop)) };
      },
      [id, parent],
    );
  expect(await exportOffset("p1", "pg")).toEqual({ x: 80, y: 40 });
  expect(await exportOffset("p2", "pg")).toEqual({ x: 360, y: 80 });
  const exportFar = await exportPage.evaluate(() => {
    const grid = document.getElementById("small")!.getBoundingClientRect();
    const item = document.getElementById("far")!.getBoundingClientRect();
    return { left: Math.round(item.left - grid.left), right: Math.round(item.right - grid.left) };
  });
  expect(exportFar).toEqual({ left: far.left, right: far.right });
  evidence.exportFar = exportFar;
  save(`${browserName}-place-and-lines`, evidence);
});
