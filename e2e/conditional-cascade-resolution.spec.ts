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
import { DEFAULT_FLEX_CHILD_SETTINGS } from "../src/features/editor/types/flowLayout";

/*
 * BC-17.7.E.1.1 — the exact conditional cascade and the state placement operations in a real browser (Chromium,
 * Firefox, WebKit; production build), read in Design, Preview and the exported page:
 * 1. E1-QA-01, three simultaneous conditions: a flex item with Hover width 320px (flex-shrink 0), Focus shrink 2
 *    and Active width auto. With all three active the merged element shrinks by 2 (Active's auto width drops the
 *    explicit width's flex-shrink:0; Focus's factor stays). 538ade2's pairwise Hover+Active correction printed
 *    flex-shrink:1 over Focus's 2 (geometryCascadeResolution.test.ts shows it at the compiler level).
 *    Design: the three atoms are forced on the element directly (data-ly-force; the Inspector forces one
 *    condition at a time); Preview and Export: real focus, pointer and press.
 * 2. E1-QA-02, through the Inspector: a grid item placed in the "side" area in Default; in Parent hover, Area → "None
 *    (lines)" places it by automatic lines (the first column) — 538ade2 removed only the state's own area, a
 *    no-op — and "Reset placement" (Inherit) returns it to the side area. Rendered in Design, Preview, Export.
 * Evidence: test-results/bc17-7-e11/<browser>.json.
 */

test.beforeEach(({ page }) => installDeclaredStyle(page));

const OUT = path.join("test-results", "bc17-7-e11");
const px = (value: number) => ({ value, unit: "px" as const });
const ZERO = { padding: { top: 0, right: 0, bottom: 0, left: 0 }, margin: { top: 0, right: 0, bottom: 12, left: 0 } };
const rule = (id: string, condition: StyleRule["condition"], groups: StyleRule["groups"]): StyleRule => ({ id, target: "element", condition, groups });
const AREA_SIDE = { area: "side", columnStart: "auto" as const, columnSpan: 1, rowStart: "auto" as const, rowSpan: 1 };

const DOC: EditorElementNode = {
  id: "page-root",
  tag: "page",
  children: [
    {
      id: "fc",
      htmlId: "fc",
      tag: "div",
      spacing: ZERO,
      background: { color: "#e0e7ff" },
      size: { width: px(240), height: px(60) },
      flowLayout: { display: "flex" },
      children: [
        {
          id: "fb",
          htmlId: "fb",
          tag: "button",
          text: "A fairly long button label",
          styleRules: [
            rule("fb-h", { self: ["hover"] }, { size: { width: px(320) } }),
            rule("fb-f", { self: ["focus"] }, { flexChild: { shrink: 2 } }),
            rule("fb-a", { self: ["active"] }, { size: { width: { keyword: "auto" } } }),
          ],
        },
        // Shrinks too (authored factor 1), so the button's factor decides how the overflow is shared.
        { id: "fs", htmlId: "fs", tag: "div", spacing: ZERO, background: { color: "#fde68a" }, size: { width: px(200), height: px(20) }, flexChild: { ...DEFAULT_FLEX_CHILD_SETTINGS, shrink: 1 } },
      ],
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
      children: [{ id: "ac", htmlId: "ac", tag: "div", spacing: ZERO, background: { color: "#fca5a5" }, gridChild: AREA_SIDE }],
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
/** The flex item's rendered width and its computed flex-shrink (what the cascade decided). */
const flexItem = async (locate: (id: string) => Locator) => ({
  width: Math.round((await rect(locate("fb"))).width),
  siblingWidth: Math.round((await rect(locate("fs"))).width),
  flexShrink: await locate("fb").evaluate((el) => getComputedStyle(el).flexShrink),
});
/** The area item's x offset from its grid's content box (the grid's own border excluded). */
const areaOffset = async (locate: (id: string) => Locator) =>
  Math.round((await rect(locate("ac"))).x - (await locate("ag").evaluate((el) => el.getBoundingClientRect().left + el.clientLeft)));
const sideColumnX = (locate: (id: string) => Locator) => locate("ag").evaluate((el) => Math.round((el.clientWidth * 2) / 3));

/**
 * Real focus, pointer over and a held press on the button. WebKit doesn't focus a button on a mouse press (the
 * press would end the focus), so there the press is the keyboard's (Space held on the focused button); Firefox
 * doesn't activate a button on a held Space, so there (and in Chromium) it is the mouse's.
 */
const pressWithKeyboard = (browserName: string) => browserName === "webkit";
async function focusHoverPress(page: Page, button: Locator, browserName: string) {
  await button.focus();
  const box = await rect(button);
  await page.mouse.move(box.x + 4, box.y + box.height / 2);
  if (pressWithKeyboard(browserName)) await page.keyboard.down(" ");
  else await page.mouse.down();
  return button.evaluate((el) => ({ hover: el.matches(":hover"), focus: el.matches(":focus"), active: el.matches(":active") }));
}
async function release(page: Page, browserName: string) {
  if (pressWithKeyboard(browserName)) await page.keyboard.up(" ");
  else await page.mouse.up();
}

test("BC-17.7.E.1.1: three simultaneous conditions and the state placement operations render alike in Design, Preview and Export", async ({ page, browserName }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1600, height: 1400 });
  await gotoApp(page);
  await importDocument(page, DOC, "ac");
  const evidence: Record<string, unknown> = { browserName };

  // ---- 1. Three simultaneous conditions (E1-QA-01).
  const designRest = await flexItem((id) => canvasNode(page, id));
  expect(designRest.flexShrink).toBe("1");
  evidence.flexDefault = designRest;
  const force = (atoms: string) => canvasNode(page, "fb").evaluate((el, value) => el.setAttribute("data-ly-force", value), atoms);
  // Control: Hover + Active only — Active's auto width drops the explicit width's flex-shrink:0 → factor 1.
  await force("hover active");
  const control = await flexItem((id) => canvasNode(page, id));
  expect(control.flexShrink).toBe("1");
  evidence.flexDesignHoverActive = control;
  await force("hover focus active");
  const design = await flexItem((id) => canvasNode(page, id));
  await canvasNode(page, "fb").evaluate((el) => el.removeAttribute("data-ly-force"));
  expect(design.flexShrink).toBe("2");
  // The factor is visible: with Focus's 2 the button takes more of the overflow than at factor 1.
  expect(design.width).toBeLessThan(control.width - 5);
  evidence.flexDesignAllThree = design;

  // ---- 2. Placement operations through the Inspector in Hover (E1-QA-02), Design forced.
  const sideX = await sideColumnX((id) => canvasNode(page, id));
  expect(await areaOffset((id) => canvasNode(page, id))).toBe(sideX);
  await canvasNode(page, "ac").click({ position: { x: 4, y: 4 } });
  await chooseState(page, "Parent hover");
  await page.mouse.move(2, 2);
  await expect(canvasNode(page, "ag")).toHaveAttribute("data-ly-force", "hover");
  await inspector(page).getByLabel("Area", { exact: true }).selectOption({ label: "None (lines)" });
  await expect.poll(() => areaOffset((id) => canvasNode(page, id))).toBe(0);
  evidence.placementDesignLines = { offsetX: 0, sideX };
  await inspector(page).getByRole("button", { name: "Reset placement" }).click();
  await expect.poll(() => areaOffset((id) => canvasNode(page, id))).toBe(sideX);
  await inspector(page).getByLabel("Area", { exact: true }).selectOption({ label: "None (lines)" });
  await expect.poll(() => areaOffset((id) => canvasNode(page, id))).toBe(0);
  await chooseState(page, "Default");
  await expect.poll(() => areaOffset((id) => canvasNode(page, id))).toBe(sideX);


  // ---- Preview: real focus, pointer and press; real hover over the grid item.
  await page.getByRole("button", { name: "Enter Preview" }).click();
  await expect(page.locator("[data-document-surface] [data-ly-force]")).toHaveCount(0);
  const previewStates = await focusHoverPress(page, canvasNode(page, "fb"), browserName);
  evidence.previewStates = previewStates;
  expect(previewStates).toEqual({ hover: true, focus: true, active: true });
  const preview = await flexItem((id) => canvasNode(page, id));
  await release(page, browserName);
  expect(preview).toEqual(design);
  evidence.flexPreviewAllThree = preview;
  await canvasNode(page, "ag").hover({ position: { x: 300, y: 180 } });
  await expect.poll(() => areaOffset((id) => canvasNode(page, id))).toBe(0);
  evidence.placementPreviewLines = { offsetX: 0 };
  await page.mouse.move(2, 2);
  await page.getByRole("button", { name: "Exit Preview" }).click();

  // ---- Export: the same geometry on its own; no editor-only selector or attribute.
  const exportedDoc: EditorElementNode = {
    ...DOC,
    children: (DOC.children ?? []).map((child) =>
      child.id !== "ag"
        ? child
        : {
            ...child,
            children: [
              {
                ...(child.children?.[0] ?? { id: "ac", tag: "div" }),
                // What the Inspector's "None (lines)" stores in the state (asserted at the store boundary in useEditorStore.conditionalCorrections.test.ts).
                styleRules: [rule("ac-ph", { ancestor: { scope: { kind: "parent" }, atom: "hover" } }, { gridChild: { columnStart: "auto", columnSpan: 1, rowStart: "auto", rowSpan: 1 } })],
              },
            ],
          },
    ),
  };
  const exported = exportHtmlCss(exportedDoc, { mode: "separate", title: "BC-17.7.E.1.1" });
  for (const file of exported.files) expect(file.content, file.path).not.toMatch(/data-ly-force|data-node-id|data-document-surface/);
  const css = exported.files.find((file) => file.path.endsWith(".css"))?.content ?? "";
  const html = (exported.files.find((file) => file.path.endsWith(".html"))?.content ?? "").replace(/<link[^>]*stylesheet[^>]*>/, `<style>${css}</style>`);
  const exportPage = await page.context().newPage();
  await exportPage.setViewportSize({ width: 1600, height: 1400 });
  await exportPage.setContent(html);
  const local = (id: string) => exportPage.locator(`#${id}`);
  const exportRest = await flexItem(local);
  expect(exportRest.flexShrink).toBe("1");
  const exportStates = await focusHoverPress(exportPage, local("fb"), browserName);
  expect(exportStates).toEqual({ hover: true, focus: true, active: true });
  const exportedFlex = await flexItem(local);
  await release(exportPage, browserName);
  expect(exportedFlex).toEqual(design);
  evidence.flexExportAllThree = exportedFlex;
  const exportSideX = await sideColumnX(local);
  expect(await areaOffset(local)).toBe(exportSideX);
  await local("ag").hover({ position: { x: 300, y: 180 } });
  await expect.poll(() => areaOffset(local)).toBe(0);
  evidence.placementExport = { rest: exportSideX, hoverLines: 0 };
  await exportPage.close();

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${browserName}.json`), JSON.stringify(evidence, null, 2));
});

/*
 * BC-17.7.E.1.2 — the legacy sizing and line clamp / overflow corrections in a real browser (Design forced, Preview
 * and Export real hover), Chromium, Firefox and WebKit:
 * 1. E11-QA-01: a 120px box in an 80px parent with a legacy Hover max-width 200 stays inside its parent while hovered
 *    (min(100%, 200px), as a Default max-width composes); 1723fec printed max-width:200px → the box grew to 120px.
 * 2. E11-QA-02: a paragraph clamped to 2 lines with an explicit 40px height and Hover height:auto stays clipped while
 *    hovered (overflow hidden, clamp kept); 1723fec printed overflow:visible after the clamp.
 * 3. E11-QA-02: a paragraph with an explicit 30px height (text clip) and Hover overflow-y:scroll: the clip is off on
 *    both axes as in Default (x computes to auto next to a scrolling y); 1723fec kept x hidden.
 * Evidence: test-results/bc17-7-e112/<browser>.json.
 */
const OUT_E112 = path.join("test-results", "bc17-7-e112");
const LONG = "A long paragraph that wraps over many lines inside its narrow box, so a two-line clamp hides most of it.";
const HOVER = { self: ["hover" as const] };
const DOC_E112: EditorElementNode = {
  id: "page-root",
  tag: "page",
  children: [
    {
      id: "lp",
      htmlId: "lp",
      tag: "div",
      spacing: ZERO,
      background: { color: "#e0e7ff" },
      size: { width: px(80), height: px(40) },
      children: [{ id: "lm", htmlId: "lm", tag: "div", spacing: ZERO, background: { color: "#fca5a5" }, size: { width: px(120), height: px(20) }, styleRules: [rule("lm-h", HOVER, { sizeConstraints: { maxWidth: 200 } })] }],
    },
    {
      id: "cl",
      htmlId: "cl",
      tag: "p",
      text: LONG,
      spacing: ZERO,
      typography: { fontSize: px(16), lineHeight: px(20), lineClamp: 2 },
      size: { width: px(200), height: px(40) },
      styleRules: [rule("cl-h", HOVER, { size: { height: { keyword: "auto" } } })],
    },
    {
      id: "ax",
      htmlId: "ax",
      tag: "p",
      text: LONG,
      spacing: ZERO,
      typography: { fontSize: px(16), lineHeight: px(20) },
      size: { width: px(200), height: px(30) },
      styleRules: [rule("ax-h", HOVER, { display: { overflowY: "scroll" } })],
    },
  ],
};

/** What each fixture renders: the limited box's width inside its parent, the clamp and the overflow axes. */
const e112State = async (locate: (id: string) => Locator) => ({
  limitedWidth: Math.round((await rect(locate("lm"))).width),
  // The parent's content box (its own border excluded): what the containment caps the box at.
  parentWidth: await locate("lp").evaluate((el) => el.clientWidth),
  clamp: await locate("cl").evaluate((el) => {
    const style = getComputedStyle(el);
    return { overflowX: style.overflowX, overflowY: style.overflowY, lineClamp: style.getPropertyValue("-webkit-line-clamp"), height: Math.round(el.getBoundingClientRect().height) };
  }),
  axis: await locate("ax").evaluate((el) => {
    const style = getComputedStyle(el);
    return { overflowX: style.overflowX, overflowY: style.overflowY };
  }),
});

test("BC-17.7.E.1.2: legacy limits compose with the containment, the clamp keeps clipping and overflow axes compose — Design, Preview and Export", async ({ page, browserName }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1200, height: 900 });
  await gotoApp(page);
  await importDocument(page, DOC_E112, "ax");
  const evidence: Record<string, unknown> = { browserName };
  const expectedHover = (rest: Awaited<ReturnType<typeof e112State>>) => ({
    limitedWidth: rest.parentWidth,
    parentWidth: rest.parentWidth,
    clamp: { overflowX: "hidden", overflowY: "hidden", lineClamp: "2", height: 40 },
    axis: { overflowX: "auto", overflowY: "scroll" },
  });

  // Design: Default, then every element forced to Hover.
  const designRest = await e112State((id) => canvasNode(page, id));
  expect(designRest.limitedWidth).toBe(designRest.parentWidth);
  expect(designRest.parentWidth).toBeLessThan(120);
  expect(designRest.clamp).toEqual({ overflowX: "hidden", overflowY: "hidden", lineClamp: "2", height: 40 });
  expect(designRest.axis).toEqual({ overflowX: "hidden", overflowY: "hidden" });
  evidence.designDefault = designRest;
  for (const id of ["lm", "cl", "ax"]) await canvasNode(page, id).evaluate((el) => el.setAttribute("data-ly-force", "hover"));
  const designHover = await e112State((id) => canvasNode(page, id));
  expect(designHover).toEqual(expectedHover(designRest));
  evidence.designHover = designHover;
  for (const id of ["lm", "cl", "ax"]) await canvasNode(page, id).evaluate((el) => el.removeAttribute("data-ly-force"));
  await expect.poll(() => e112State((id) => canvasNode(page, id))).toEqual(designRest);

  // Preview: real hover, then the pointer leaves (restoration).
  await page.getByRole("button", { name: "Enter Preview" }).click();
  await expect(page.locator("[data-document-surface] [data-ly-force]")).toHaveCount(0);
  const previewHover: Record<string, unknown> = {};
  for (const id of ["lm", "cl", "ax"]) {
    await canvasNode(page, id).hover({ position: { x: 4, y: 4 } });
    const shown = await e112State((target) => canvasNode(page, target));
    previewHover[id] = id === "lm" ? shown.limitedWidth : id === "cl" ? shown.clamp : shown.axis;
  }
  expect(previewHover).toEqual({ lm: designRest.parentWidth, cl: expectedHover(designRest).clamp, ax: expectedHover(designRest).axis });
  evidence.previewHover = previewHover;
  await page.mouse.move(1190, 890);
  await expect.poll(() => e112State((id) => canvasNode(page, id))).toEqual(designRest);
  await page.getByRole("button", { name: "Exit Preview" }).click();

  // Export: the same, on its own.
  const exported = exportHtmlCss(DOC_E112, { mode: "separate", title: "BC-17.7.E.1.2" });
  const css = exported.files.find((file) => file.path.endsWith(".css"))?.content ?? "";
  expect(css).toContain("max-width: min(100%, 200px);");
  const html = (exported.files.find((file) => file.path.endsWith(".html"))?.content ?? "").replace(/<link[^>]*stylesheet[^>]*>/, `<style>${css}</style>`);
  const exportPage = await page.context().newPage();
  await exportPage.setViewportSize({ width: 1200, height: 900 });
  await exportPage.setContent(html);
  const local = (id: string) => exportPage.locator(`#${id}`);
  const exportRest = await e112State(local);
  expect(exportRest.limitedWidth).toBe(exportRest.parentWidth);
  expect({ clamp: exportRest.clamp, axis: exportRest.axis }).toEqual({ clamp: designRest.clamp, axis: designRest.axis });
  const exportHover: Record<string, unknown> = {};
  for (const id of ["lm", "cl", "ax"]) {
    await local(id).hover({ position: { x: 4, y: 4 } });
    const shown = await e112State(local);
    exportHover[id] = id === "lm" ? shown.limitedWidth : id === "cl" ? shown.clamp : shown.axis;
  }
  expect(exportHover).toEqual({ ...previewHover, lm: exportRest.parentWidth });
  evidence.exportHover = exportHover;
  await exportPage.mouse.move(1190, 890);
  await expect.poll(() => e112State(local)).toEqual(exportRest);
  await exportPage.close();

  fs.mkdirSync(OUT_E112, { recursive: true });
  fs.writeFileSync(path.join(OUT_E112, `${browserName}.json`), JSON.stringify(evidence, null, 2));
});
