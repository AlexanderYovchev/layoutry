import fs from "node:fs";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { gotoApp } from "./support/gotoApp";
import { canvasNode } from "./support/inspector";
import { importDocument } from "./support/parityFixtures";
import { installDeclaredStyle } from "./support/declaredStyle";
import { exportHtmlCss } from "../src/features/export/utils/exportHtmlCss";
import type { EditorElementNode } from "../src/features/editor/types/document";
import { DEFAULT_GRID_SETTINGS } from "../src/features/editor/types/flowLayout";
import type { TrackList } from "../src/features/editor/types/gridTracks";

test.beforeEach(({ page }) => installDeclaredStyle(page));

/*
 * BC-17.7.D — advanced sizing in the real editor, Chromium, Firefox and WebKit:
 * 1. Canvas resize ownership (OD-4 Option A) in LTR, RTL, vertical-rl and
 *    vertical-lr: the winning field per physical axis keeps its authored unit
 *    (QA-08: 50% → 60%, 10rem → 12rem, 5em → 6em), the RTL west handle
 *    writes no shift, a keyword becomes px with a note, a measured max-width
 *    clamps the drag, Escape cancels, one Undo step restores.
 * 2. Width/height ↔ logical conversion renders the identical box.
 * 3. OD-C1-1 Option B: repeat(auto-fill, minmax(min(160px, 100%), 1fr)) at
 *    120 / 160 / 400px — never overflows — Design, Preview and Export alike.
 * 4. §6: a percentage column gap in vertical-rl resolves against the HEIGHT
 *    (BC-17.7.D.1: Unknown beside an equal px gap, Mixed beside the width's px); identical percentage row gaps are Unknown
 *    "not comparable" in the field-level section (no shared editor).
 * Evidence: test-results/bc17-7-d/<browser>-<test>.json.
 */

const OUT = path.join("test-results", "bc17-7-d");
const SURFACE = "[data-document-surface]";
const px = (value: number) => ({ value, unit: "px" as const });
const ZERO = { padding: { top: 0, right: 0, bottom: 0, left: 0 } };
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

const declared = (page: Page, id: string, property: string) =>
  canvasNode(page, id).evaluate((element, name) => window.__lyDeclaredStyle(element, { authored: true }).getPropertyValue(name), property);
const box = async (page: Page, id: string) => {
  const rect = await canvasNode(page, id).boundingBox();
  if (!rect) throw new Error(`${id} has no box`);
  return rect;
};

/** Selects the element, then drags one handle by (dx, dy). Returns before releasing when `release` is false. */
async function drag(page: Page, id: string, direction: string, dx: number, dy: number, release = true) {
  await canvasNode(page, id).click({ position: { x: 3, y: 3 } });
  const handle = page.locator(`[data-resize-handle="${direction}"]`);
  await expect(handle).toBeVisible();
  const rect = await handle.boundingBox();
  if (!rect) throw new Error("no handle");
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  if (release) await page.mouse.up();
}

const flowBox = (id: string, extra: Partial<EditorElementNode>): EditorElementNode => ({ id, htmlId: id, tag: "div", spacing: ZERO, ...extra });
const wrap = (id: string, width: number, height: number, extra: Partial<EditorElementNode>, children: EditorElementNode[]): EditorElementNode => ({
  id,
  htmlId: id,
  tag: "div",
  // The editor gives a bare container a 1px border: the content box is 2px smaller.
  size: { width: px(width), height: px(height) },
  spacing: { padding: { top: 0, right: 0, bottom: 0, left: 0 }, margin: { top: 0, right: 0, bottom: 24, left: 0 } },
  children,
  ...extra,
});

/* ------------------------------------------------------------------ 1 */

const RESIZE: EditorElementNode = {
  id: "page-root",
  tag: "page",
  children: [
    wrap("ltr", 802, 240, {}, [
      flowBox("pct", { size: { width: { value: 50, unit: "%" }, height: px(60) } }),
      // A p (a div renders no text): Fit content is the text width, so the box is clickable.
      flowBox("kw", { tag: "p", size: { width: { keyword: "fit-content" }, height: px(40) }, text: "Fit content" }),
      flowBox("cap", { size: { width: px(100), height: px(40) }, sizeConstraints: { maxWidth: 200 } }),
    ]),
    wrap("rtl", 802, 100, { dir: "rtl" }, [flowBox("rtlPct", { size: { width: { value: 50, unit: "%" }, height: px(60) } })]),
    wrap("vrlWrap", 402, 402, { typography: { writingMode: "vertical-rl" } }, [flowBox("vrl", { logicalSize: { inlineSize: { value: 10, unit: "rem" }, blockSize: px(60) } })]),
    wrap("vlrWrap", 402, 402, { typography: { writingMode: "vertical-lr" } }, [flowBox("vlr", { logicalSize: { blockSize: { value: 5, unit: "em" }, inlineSize: px(100) } })]),
  ],
};

test("resize keeps the authored unit and writes the winning field in LTR, RTL, vertical-rl and vertical-lr", async ({ page, browserName }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1600, height: 1400 });
  await gotoApp(page);
  await importDocument(page, RESIZE, "vlr");
  const evidence: Record<string, unknown> = { browserName };

  // LTR 50% of 800px = 400px → +80px → 60%.
  expect(Math.round((await box(page, "pct")).width)).toBe(400);
  await drag(page, "pct", "e", 80, 0);
  await expect.poll(() => declared(page, "pct", "width")).toMatch(/%$/);
  const pctWidth = Number.parseFloat(await declared(page, "pct", "width"));
  expect(pctWidth).toBeGreaterThan(58);
  expect(pctWidth).toBeLessThan(62);
  expect(Math.abs((await box(page, "pct")).width - 8 * pctWidth)).toBeLessThan(1.5);
  evidence.ltrPercent = { declared: await declared(page, "pct", "width"), rendered: (await box(page, "pct")).width };
  // One Undo step restores 50%.
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => declared(page, "pct", "width")).toBe("50%");

  // Escape mid-drag cancels: nothing is written.
  await drag(page, "pct", "e", 120, 0, false);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect.poll(() => declared(page, "pct", "width")).toBe("50%");
  expect(Math.round((await box(page, "pct")).width)).toBe(400);

  // RTL: the box is anchored right; the west handle grows it leftwards with no shift written.
  const rtlBefore = await box(page, "rtlPct");
  await drag(page, "rtlPct", "w", -80, 0);
  await expect.poll(() => declared(page, "rtlPct", "width")).toMatch(/%$/);
  const rtlAfter = await box(page, "rtlPct");
  expect(Math.abs(rtlAfter.x + rtlAfter.width - (rtlBefore.x + rtlBefore.width))).toBeLessThan(1.5);
  expect(await declared(page, "rtlPct", "margin-left")).toBe("");
  evidence.rtl = { declared: await declared(page, "rtlPct", "width"), rightEdgeKept: true };

  // vertical-rl: the inline size runs vertically — the south handle writes inline-size in rem (10rem → 12rem).
  await drag(page, "vrl", "s", 0, 32);
  await expect.poll(() => declared(page, "vrl", "inline-size")).toMatch(/rem$/);
  expect(Number.parseFloat(await declared(page, "vrl", "inline-size"))).toBeCloseTo(12, 0);
  expect(await declared(page, "vrl", "height")).toBe("");
  evidence.verticalRl = { inlineSize: await declared(page, "vrl", "inline-size"), height: (await box(page, "vrl")).height };

  // vertical-lr: the block size runs horizontally — the east handle writes block-size in em (5em → 6em).
  await drag(page, "vlr", "e", 16, 0);
  await expect.poll(() => declared(page, "vlr", "block-size")).toMatch(/em$/);
  expect(Number.parseFloat(await declared(page, "vlr", "block-size"))).toBeCloseTo(6, 0);
  expect(await declared(page, "vlr", "width")).toBe("");
  evidence.verticalLr = { blockSize: await declared(page, "vlr", "block-size"), width: (await box(page, "vlr")).width };

  // A keyword becomes an explicit px size, with a note.
  await drag(page, "kw", "e", 30, 0);
  await expect.poll(() => declared(page, "kw", "width")).toMatch(/px$/);
  await expect(page.getByText(/Fit content; resizing set it to an explicit px size/)).toBeVisible();
  evidence.keyword = await declared(page, "kw", "width");

  // A measured max-width clamps the drag: never a size the CSS would clamp.
  await drag(page, "cap", "e", 300, 0);
  await expect.poll(async () => Math.round((await box(page, "cap")).width)).toBe(200);
  expect(Number.parseFloat(await declared(page, "cap", "width"))).toBeLessThanOrEqual(200);
  evidence.limit = await declared(page, "cap", "width");
  save(`${browserName}-resize`, evidence);
});

/* ------------------------------------------------------------------ 2 */

test("width/height ↔ logical conversion renders the identical box (horizontal and vertical-rl)", async ({ page, browserName }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1600, height: 1400 });
  await gotoApp(page);
  const fixture: EditorElementNode = {
    id: "page-root",
    tag: "page",
    children: [
      wrap("hWrap", 402, 202, {}, [flowBox("h", { size: { width: px(140), height: { value: 30, unit: "%" } } })]),
      wrap("vWrap", 402, 202, { typography: { writingMode: "vertical-rl" } }, [flowBox("v", { size: { width: px(90), height: px(120) } })]),
    ],
  };
  await importDocument(page, fixture, "v");
  const evidence: Record<string, unknown> = { browserName };
  for (const id of ["h", "v"]) {
    const before = await box(page, id);
    await canvasNode(page, id).click({ position: { x: 3, y: 3 } });
    await openSection(page, "Size");
    const size = inspector(page).getByRole("region", { name: "Size", exact: true });
    const disclosure = size.getByRole("button", { name: "Logical sides", exact: true });
    if ((await disclosure.getAttribute("aria-expanded")) !== "true") await disclosure.click();
    await expect(disclosure).toHaveAttribute("aria-expanded", "true");
    await size.getByRole("button", { name: "Convert to logical" }).click();
    await expect.poll(() => declared(page, id, "width")).toBe("");
    const logical = await box(page, id);
    expect(await declared(page, id, "inline-size")).not.toBe("");
    await size.getByRole("button", { name: "Convert to physical" }).click();
    await expect.poll(() => declared(page, id, "inline-size")).toBe("");
    const physical = await box(page, id);
    for (const [label, rect] of [["logical", logical], ["physical", physical]] as const) {
      expect(Math.abs(rect.width - before.width), `${browserName} ${id} ${label} width`).toBeLessThan(0.5);
      expect(Math.abs(rect.height - before.height), `${browserName} ${id} ${label} height`).toBeLessThan(0.5);
    }
    evidence[id] = { before, logical, physical };
  }
  save(`${browserName}-conversion`, evidence);
});

/* ------------------------------------------------------------------ 3 */

const CARDS: TrackList = [
  { id: "r", kind: "repeat", count: "auto-fill", tracks: [{ kind: "minmax", min: { kind: "min", lengths: [px(160), { value: 100, unit: "%" }] }, max: { kind: "fr", fr: 1 } }] },
];
const cardsGrid = (id: string, contentWidth: number): EditorElementNode => ({
  id,
  htmlId: id,
  tag: "div",
  size: { width: px(contentWidth + 2), height: px(80) },
  spacing: { padding: { top: 0, right: 0, bottom: 0, left: 0 }, margin: { top: 0, right: 0, bottom: 16, left: 0 } },
  flowLayout: { display: "grid", grid: { ...DEFAULT_GRID_SETTINGS, rowGap: 0, columnGap: 0, template: { columns: CARDS } } },
  children: ["1", "2", "3"].map((n) => ({ id: `${id}-${n}`, htmlId: `${id}-${n}`, tag: "div", text: n })),
});
const MIN_FIXTURE: EditorElementNode = { id: "page-root", tag: "page", children: [cardsGrid("narrow", 120), cardsGrid("threshold", 160), cardsGrid("wide", 400)] };

async function cardGeometry(locate: (id: string) => Locator) {
  const out: Record<string, { tracks: string; overflows: boolean; firstCardWidth: number }> = {};
  for (const id of ["narrow", "threshold", "wide"]) {
    out[id] = await locate(id).evaluate((element) => ({
      tracks: getComputedStyle(element).gridTemplateColumns,
      overflows: element.scrollWidth > element.clientWidth + 1,
      firstCardWidth: Math.round((element.firstElementChild?.getBoundingClientRect().width ?? 0) * 100) / 100,
    }));
  }
  return out;
}

test("min() Auto-fill cards never overflow: 120 / 160 / 400px — Design, Preview, Export", async ({ page, browserName }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1600, height: 1200 });
  await gotoApp(page);
  await importDocument(page, MIN_FIXTURE, "wide-3");
  const canvas = (id: string) => page.locator(`${SURFACE} [data-node-id="${id}"]`);
  const evidence: Record<string, unknown> = { browserName };
  evidence.design = await cardGeometry(canvas);
  await page.getByRole("button", { name: "Enter Preview" }).click();
  await expect(page.getByRole("button", { name: "Exit Preview" })).toBeVisible();
  evidence.preview = await cardGeometry(canvas);
  await page.getByRole("button", { name: "Exit Preview" }).click();
  const exported = exportHtmlCss(MIN_FIXTURE, { mode: "standalone", title: "BC-17.7.D min()" });
  expect(exported.ok).toBe(true);
  expect(exported.files[0].content).toContain("repeat(auto-fill, minmax(min(160px, 100%), 1fr))");
  const exportPage = await page.context().newPage();
  await exportPage.setViewportSize({ width: 1600, height: 1200 });
  await exportPage.setContent(exported.files[0].content);
  evidence.export = await cardGeometry((id) => exportPage.locator(`#${id}`));
  save(`${browserName}-min-breadth`, evidence);
  for (const surface of ["design", "preview", "export"] as const) {
    const result = evidence[surface] as Awaited<ReturnType<typeof cardGeometry>>;
    // Narrow: one container-wide track (min(160px, 100%) = 120px), no overflow.
    expect(result.narrow.tracks, `${browserName} ${surface} narrow`).toBe("120px");
    expect(result.narrow.overflows, `${browserName} ${surface} narrow overflow`).toBe(false);
    // Threshold: exactly one 160px track.
    expect(result.threshold.tracks, `${browserName} ${surface} threshold`).toBe("160px");
    // Wide: 400 / 160 → two 200px tracks.
    expect(result.wide.tracks, `${browserName} ${surface} wide`).toBe("200px 200px");
    for (const id of ["narrow", "threshold", "wide"] as const) expect(result[id].overflows, `${browserName} ${surface} ${id}`).toBe(false);
  }
});

/* ------------------------------------------------------------------ 4 */

test("§6: vertical percentage column gaps resolve against the height; identical percentage row gaps are Unknown (not comparable)", async ({ page, browserName }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1600, height: 1400 });
  await gotoApp(page);
  const gapGrid = (id: string, extra: Partial<typeof DEFAULT_GRID_SETTINGS>): EditorElementNode => ({
    id,
    htmlId: id,
    tag: "div",
    // Content box 400 × 200; 20px padding so a click at (5, 5) selects the grid itself (the padding adds to the box, not the content).
    size: { width: px(442), height: px(242) },
    typography: { writingMode: "vertical-rl" },
    spacing: { padding: { top: 20, right: 20, bottom: 20, left: 20 }, margin: { top: 0, right: 0, bottom: 16, left: 0 } },
    flowLayout: { display: "grid", grid: { ...DEFAULT_GRID_SETTINGS, rowGap: 0, columnGap: 0, ...extra } },
    children: [],
  });
  const fixture: EditorElementNode = {
    id: "page-root",
    tag: "page",
    children: [
      gapGrid("vPct", { columnGap: { value: 10, unit: "%" } }),
      gapGrid("vPx", { columnGap: 20 }),
      gapGrid("vPx40", { columnGap: 40 }),
      gapGrid("rowA", { rowGap: { value: 10, unit: "%" } }),
      gapGrid("rowB", { rowGap: { value: 10, unit: "%" } }),
    ],
  };
  await importDocument(page, fixture, "rowB");
  const evidence: Record<string, unknown> = { browserName };
  evidence.computed = await page.evaluate(() =>
    Object.fromEntries(
      ["vPct", "vPx", "rowA"].map((id) => {
        const element = document.querySelector(`[data-document-surface] [data-node-id="${id}"]`);
        const style = element ? getComputedStyle(element) : null;
        return [id, style && { columnGap: style.columnGap, rowGap: style.rowGap, writingMode: style.writingMode }];
      }),
    ),
  );
  const select = async (first: string, second: string) => {
    await canvasNode(page, first).click({ position: { x: 5, y: 5 } });
    await canvasNode(page, second).click({ position: { x: 5, y: 5 }, modifiers: ["Shift"] });
    await expect(inspector(page).getByText(/2 elements selected|2 selected/).first()).toBeVisible();
    await openSection(page, "Content Layout");
  };

  // 10% resolves against the 200px HEIGHT (the inline size in vertical-rl) = 20px. BC-17.7.D.1 (D-QA-06): beside an
  // equal 20px gap that is Unknown (not established equivalence); beside 40px (what the WIDTH would give) it is Mixed.
  await select("vPct", "vPx");
  await expect(inspector(page).getByRole("spinbutton", { name: "Column gap (px)" })).toHaveAttribute("placeholder", "Unknown");
  await select("vPct", "vPx40");
  await expect(inspector(page).getByRole("spinbutton", { name: "Column gap (px)" })).toHaveAttribute("placeholder", "Mixed");
  evidence.verticalColumnGap = "20px resolved (Unknown beside 20px, Mixed beside 40px)";

  // Identical records, a percentage row gap each: read, but not comparable — the field-level section, Unknown, with its reason.
  await select("rowA", "rowB");
  await expect(inspector(page).getByRole("spinbutton", { name: "Row gap (px)" })).toHaveAttribute("placeholder", "Unknown");
  await expect(inspector(page).getByText(/every container was read, but some values depend on each container/)).toBeVisible();
  await expect(inspector(page).getByText(/couldn't be read|aren't rendered/)).toHaveCount(0);
  evidence.identicalPercentRowGaps = "Unknown (not comparable)";
  save(`${browserName}-gaps`, evidence);
});
