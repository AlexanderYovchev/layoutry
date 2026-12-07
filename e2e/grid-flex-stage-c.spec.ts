import fs from "node:fs";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { gotoApp } from "./support/gotoApp";
import { importDocument } from "./support/parityFixtures";
import { exportHtmlCss } from "../src/features/export/utils/exportHtmlCss";
import type { EditorElementNode } from "../src/features/editor/types/document";
import type { GridContainerSettings } from "../src/features/editor/types/flowLayout";
import type { TrackSize } from "../src/features/editor/types/gridTracks";

/*
 * BC-17.7.C — advanced Flexbox and Grid geometry, measured in Chromium,
 * Firefox and WebKit on the Design canvas, in Preview and in the
 * standalone Export (one shared compiler, so all three must agree):
 * - flex wrap + align-content space-between + typed gaps + CSS order
 *   (visual order changes, DOM order doesn't);
 * - responsive auto-fill tracks with implicit (auto) rows;
 * - named areas (holy grail) and area placement;
 * - line placement (end lines, -1), auto-flow dense backfill;
 * - item self-alignment and container item alignment (contained, no 100% fill);
 * - subgrid columns following the parent's tracks.
 * Positions are relative to each container's content box (border + padding
 * excluded); tolerance 1px (2px for subgrid).
 * Evidence: test-results/bc17-7-c/<browser>.json (copied to docs/reports/BC-17.7.C-evidence/browser/).
 */

const SURFACE = "[data-document-surface]";
const OUT = path.join("test-results", "bc17-7-c");
const px = (value: number) => ({ value, unit: "px" as const });
const len = (value: number): TrackSize => ({ kind: "length", length: px(value) });
const NO_PADDING = { padding: { top: 0, right: 0, bottom: 0, left: 0 } };
const sized = (id: string, width: number, height: number, extra: Partial<EditorElementNode> = {}): EditorElementNode => ({
  id,
  htmlId: id,
  tag: "div",
  size: { width: px(width), height: px(height) },
  // Explicit zero padding: an element without spacing keeps the legacy container padding default.
  spacing: NO_PADDING,
  children: [],
  ...extra,
});
const free = (id: string, extra: Partial<EditorElementNode> = {}): EditorElementNode => ({ id, htmlId: id, tag: "div", spacing: NO_PADDING, children: [], ...extra });
/** Containers keep their default 1px border (border-box), so they are sized 2px larger: the content box is width × height. */
const gridOf = (id: string, width: number, height: number, grid: Partial<GridContainerSettings>, children: EditorElementNode[]): EditorElementNode =>
  sized(id, width + 2, height + 2, {
    spacing: NO_PADDING,
    flowLayout: { display: "grid", grid: { columns: 1, rows: "auto", rowGap: 0, columnGap: 0, ...grid } },
    children,
  });
const place = (extra: Partial<NonNullable<EditorElementNode["gridChild"]>>): EditorElementNode["gridChild"] => ({
  columnStart: "auto",
  columnSpan: 1,
  rowStart: "auto",
  rowSpan: 1,
  ...extra,
});

const DOCUMENT: EditorElementNode = {
  id: "page-root",
  tag: "page",
  children: [
    sized("flex", 302, 262, {
      spacing: NO_PADDING,
      flowLayout: {
        display: "flex",
        flex: { direction: "row", wrap: "wrap", justifyContent: "start", alignItems: "start", alignContent: "space-between", rowGap: { value: 1, unit: "rem" }, columnGap: 20 },
      },
      children: [
        sized("f0", 120, 50, { flexChild: { grow: 0, shrink: 0, basis: "auto", alignSelf: "auto", order: 5 } }),
        sized("f1", 120, 50),
        sized("f2", 120, 50),
        sized("f3", 120, 50, { flexChild: { grow: 0, shrink: 0, basis: { value: 7.5, unit: "rem" }, alignSelf: "auto" } }),
      ],
    }),
    gridOf(
      "fill",
      500,
      120,
      { template: { columns: [{ id: "r", kind: "repeat", count: "auto-fill", tracks: [{ kind: "minmax", min: { kind: "length", length: px(100) }, max: { kind: "fr", fr: 1 } }] }] }, autoRows: [len(40)] },
      Array.from({ length: 6 }, (_, index) => free(`a${index}`)),
    ),
    gridOf(
      "areas",
      400,
      100,
      {
        template: { columns: [{ id: "c1", kind: "track", size: len(100) }, { id: "c2", kind: "track", size: { kind: "fr", fr: 1 } }, { id: "c3", kind: "track", size: len(100) }], rows: [{ id: "r1", kind: "track", size: len(30) }, { id: "r2", kind: "track", size: len(50) }, { id: "r3", kind: "track", size: len(20) }] },
        areas: [["header", "header", "header"], ["nav", "main", "aside"], ["footer", "footer", "footer"]],
      },
      [free("main", { gridChild: place({ area: "main" }) }), free("footer", { gridChild: place({ area: "footer" }) })],
    ),
    gridOf(
      "dense",
      300,
      160,
      { template: { columns: [{ id: "d", kind: "repeat", count: 3, tracks: [len(100)] }] }, autoRows: [len(40)], autoFlow: { direction: "row", dense: true } },
      [
        free("d0", { gridChild: place({ columnStart: 2, columnSpan: 2 }) }),
        free("d1"),
        free("d2", { gridChild: place({ columnStart: 1, columnEnd: -1 }) }),
        sized("d3", 40, 20, { gridChild: place({ justifySelf: "center", alignSelf: "end" }) }),
      ],
    ),
    gridOf("align", 100, 60, { template: { columns: [{ id: "x", kind: "track", size: len(100) }] }, autoRows: [len(60)], justifyItems: "end", alignItems: "center" }, [sized("e0", 30, 20), free("e1")]),
    gridOf(
      "outer",
      300,
      60,
      { template: { columns: [{ id: "o1", kind: "track", size: len(100) }, { id: "o2", kind: "track", size: len(150) }, { id: "o3", kind: "track", size: len(50) }] }, autoRows: [len(60)] },
      [
        sized("inner", 300, 60, {
          spacing: NO_PADDING,
          gridChild: place({ columnStart: 1, columnEnd: -1 }),
          flowLayout: { display: "grid", grid: { columns: 1, rows: "auto", rowGap: 0, columnGap: 0, subgrid: { columns: true } } },
          children: [free("s0"), free("s1"), free("s2")],
        }),
      ],
    ),
  ],
};

type Locate = (id: string) => Locator;
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A child's border box relative to the container's content box. */
async function rectIn(at: Locate, containerId: string, id: string): Promise<Rect> {
  const container = await at(containerId).evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return { x: rect.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft), y: rect.top + parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop) };
  });
  const rect = await at(id).evaluate((element) => {
    const box = element.getBoundingClientRect();
    return { x: box.left, y: box.top, w: box.width, h: box.height };
  });
  return { x: Math.round(rect.x - container.x), y: Math.round(rect.y - container.y), w: Math.round(rect.w), h: Math.round(rect.h) };
}

function near(actual: Rect, expected: Partial<Rect>, label: string, tolerance = 1) {
  for (const [key, value] of Object.entries(expected) as [keyof Rect, number][])
    expect(Math.abs(actual[key] - value), `${label}.${key}: ${actual[key]} vs ${value}`).toBeLessThanOrEqual(tolerance);
}

async function measure(page: Page, at: Locate, label: string) {
  const r = (container: string, id: string) => rectIn(at, container, id);
  const out: Record<string, Rect | string[]> = {};
  // Flex: order 5 moves f0 last visually; 7.5rem basis = 120px; align-content space-between.
  const f = { f0: await r("flex", "f0"), f1: await r("flex", "f1"), f2: await r("flex", "f2"), f3: await r("flex", "f3") };
  near(f.f1, { x: 0, y: 0 }, `${label} flex f1`);
  near(f.f2, { x: 140, y: 0 }, `${label} flex f2`);
  near(f.f3, { x: 0, y: 210, w: 120 }, `${label} flex f3`);
  near(f.f0, { x: 140, y: 210 }, `${label} flex f0 (order)`);
  out.flexDomOrder = await at("flex").evaluate((element) => [...element.children].map((child) => child.id));
  expect(out.flexDomOrder, `${label} DOM order unchanged`).toEqual(["f0", "f1", "f2", "f3"]);
  // Auto-fill: 5 tracks of 100px; the 6th item wraps into an implicit 40px row.
  for (let index = 0; index < 6; index++) {
    const rect = await r("fill", `a${index}`);
    out[`a${index}`] = rect;
    near(rect, { x: (index % 5) * 100, y: index < 5 ? 0 : 40, w: 100, h: 40 }, `${label} auto-fill a${index}`);
  }
  // Areas.
  out.main = await r("areas", "main");
  near(out.main, { x: 100, y: 30, w: 200, h: 50 }, `${label} area main`);
  out.footer = await r("areas", "footer");
  near(out.footer, { x: 0, y: 80, w: 400, h: 20 }, `${label} area footer`);
  // Lines + dense: d1 backfills row 1 column 1; d2 spans 1 / -1 in row 2; d3 centred/end in its cell (row 3, col 1).
  out.d0 = await r("dense", "d0");
  near(out.d0, { x: 100, y: 0, w: 200, h: 40 }, `${label} dense d0`);
  out.d1 = await r("dense", "d1");
  near(out.d1, { x: 0, y: 0, w: 100, h: 40 }, `${label} dense d1 backfilled`);
  out.d2 = await r("dense", "d2");
  near(out.d2, { x: 0, y: 40, w: 300, h: 40 }, `${label} dense d2 end line -1`);
  out.d3 = await r("dense", "d3");
  near(out.d3, { x: 30, y: 100, w: 40, h: 20 }, `${label} dense d3 self alignment`);
  // Container item alignment: end / center; the unresized item is not forced to 100%.
  out.e0 = await r("align", "e0");
  near(out.e0, { x: 70, y: 20, w: 30, h: 20 }, `${label} justify-items end`);
  out.e1 = await r("align", "e1");
  expect((out.e1 as Rect).w, `${label} aligned unresized item not stretched`).toBeLessThan(100);
  expect((out.e1 as Rect).x + (out.e1 as Rect).w, `${label} contained`).toBeLessThanOrEqual(101);
  // Subgrid: the inner grid's items sit on the outer tracks (100 / 150 / 50).
  for (const [index, x, w] of [[0, 0, 100], [1, 100, 150], [2, 250, 50]] as const) {
    const rect = await r("outer", `s${index}`);
    out[`s${index}`] = rect;
    near(rect, { x, w }, `${label} subgrid s${index}`, 2);
  }
  return out;
}

test("BC-17.7.C: advanced Flexbox and Grid geometry — Design, Preview, Export", async ({ page, browserName }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1600, height: 2000 });
  await gotoApp(page);
  await importDocument(page, DOCUMENT, "s2");
  const canvas: Locate = (id) => page.locator(`${SURFACE} [data-node-id="${id}"]`);
  const evidence: Record<string, unknown> = { browserName };

  evidence.design = await measure(page, canvas, `${browserName}-design`);

  await page.getByRole("button", { name: "Enter Preview" }).click();
  await expect(page.getByRole("button", { name: "Exit Preview" })).toBeVisible();
  evidence.preview = await measure(page, canvas, `${browserName}-preview`);

  const exported = exportHtmlCss(DOCUMENT, { mode: "standalone", title: "Stage C" });
  expect(exported.ok).toBe(true);
  const exportPage = await page.context().newPage();
  await exportPage.setViewportSize({ width: 1600, height: 2000 });
  await exportPage.setContent(exported.files[0].content);
  evidence.export = await measure(exportPage, (id) => exportPage.locator(`#${id}`), `${browserName}-export`);

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${browserName}.json`), JSON.stringify(evidence, null, 1));
});
