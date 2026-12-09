import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { gotoApp } from "./support/gotoApp";
import { canvasNode } from "./support/inspector";
import { importDocument } from "./support/parityFixtures";
import { installDeclaredStyle } from "./support/declaredStyle";
import type { EditorElementNode } from "../src/features/editor/types/document";
import { DEFAULT_FLEX_SETTINGS, DEFAULT_GRID_SETTINGS } from "../src/features/editor/types/flowLayout";

test.beforeEach(({ page }) => installDeclaredStyle(page));

/*
 * BC-17.7.D.1 — corrective verification in the real editor, Chromium,
 * Firefox and WebKit:
 * 1. D-QA-03: a relative unit whose reference isn't definite refuses the
 *    resize at pointer-down with guidance — on an edge, a corner and an
 *    aspect-locked corner — leaving the document, the selection, Undo/Redo
 *    (the redo stack) and the saved state untouched; Auto still becomes px
 *    with a note.
 * 2. D-QA-04: narrow geometry probes — every committed resize renders where
 *    the pointer put it (±1px) in its own unit, or is refused: flex items
 *    with competing siblings, a content-sized grid track, content-box
 *    padding, definite percentage heights, vw / dvh / svh / lvh, a
 *    saturated max, an aspect ratio. The probe restores the inline style
 *    exactly, starts no transition (an injected width transition) and writes
 *    no stylesheet rule.
 * 3. D-QA-05: vertical logical limits (R-37), centred and end-anchored
 *    boxes, a locked corner stopping at a max, physical/logical coexistence
 *    (overridden field kept, conversions refused), min/max conversion and
 *    logical inset conversion (RTL, vertical-rl, vertical-lr) render the
 *    identical box.
 * Evidence: test-results/bc17-7-d1/<browser>-<test>.json.
 */

const OUT = path.join("test-results", "bc17-7-d1");
const px = (value: number) => ({ value, unit: "px" as const });
const ZERO = { padding: { top: 0, right: 0, bottom: 0, left: 0 } };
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
async function select(page: Page, id: string) {
  // Edge-centred near the top-left (clear of the corner handles and any rounded corner).
  await canvasNode(page, id).click({ position: { x: 8, y: 4 } });
}
async function handleCentre(page: Page, direction: string) {
  const handle = page.locator(`[data-resize-handle="${direction}"]`);
  await expect(handle).toBeVisible();
  const rect = await handle.boundingBox();
  if (!rect) throw new Error("no handle");
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}
async function drag(page: Page, id: string, direction: string, dx: number, dy: number) {
  await select(page, id);
  const { x, y } = await handleCentre(page, direction);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
}
const flowBox = (id: string, extra: Partial<EditorElementNode>): EditorElementNode => ({ id, htmlId: id, tag: "div", spacing: ZERO, ...extra });
const wrap = (id: string, width: number, height: number | "auto", extra: Partial<EditorElementNode>, children: EditorElementNode[]): EditorElementNode => ({
  id,
  htmlId: id,
  tag: "div",
  size: { width: px(width), height: height === "auto" ? { keyword: "auto" } : px(height) },
  spacing: { padding: { top: 0, right: 0, bottom: 0, left: 0 }, margin: { top: 0, right: 0, bottom: 24, left: 0 } },
  children,
  ...extra,
});
const flexWrap = (justifyContent: "start" | "center" | "end") => ({ flowLayout: { display: "flex" as const, flex: { ...DEFAULT_FLEX_SETTINGS, justifyContent, rowGap: 0, columnGap: 0 } } });

/* ------------------------------------------------------------------ 1 */

const REFUSAL: EditorElementNode = {
  id: "page-root",
  tag: "page",
  children: [
    wrap("okWrap", 802, 80, {}, [flowBox("ok", { size: { width: { value: 50, unit: "%" }, height: px(40) } })]),
    // A 50% height of an auto-height parent: no definite reference (the min-height keeps the box clickable).
    wrap("autoWrap", 802, "auto", {}, [
      flowBox("indef", { size: { width: { value: 50, unit: "%" }, height: { value: 50, unit: "%" } }, sizeConstraints: { minHeight: 40 } }),
      flowBox("lockedIndef", { size: { width: { value: 40, unit: "%" }, height: { value: 50, unit: "%" } }, sizeConstraints: { minHeight: 40 }, aspectRatioLocked: true }),
      flowBox("autoH", { size: { width: { value: 30, unit: "%" } }, text: "Auto height", tag: "p" }),
    ]),
  ],
};

test("D-QA-03: an indefinite relative unit refuses the resize and changes nothing; Auto becomes px with a note", async ({ page, browserName }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1600, height: 1200 });
  await gotoApp(page);
  await importDocument(page, REFUSAL, "autoH");
  const evidence: Record<string, unknown> = { browserName };
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  const redo = page.getByRole("button", { name: "Redo", exact: true });
  const status = page.locator("[data-project-status]");

  // A redo stack to preserve: resize ok (50% → %), then Undo.
  await drag(page, "ok", "e", 80, 0);
  await expect.poll(() => declared(page, "ok", "width")).not.toBe("50%");
  const okResized = await declared(page, "ok", "width");
  await undo.click();
  await expect.poll(() => declared(page, "ok", "width")).toBe("50%");
  await expect(redo).toBeEnabled();
  const statusBefore = await status.textContent();
  const undoEnabledBefore = await undo.isEnabled();

  for (const [id, direction, dx, dy] of [["indef", "s", 0, 30], ["indef", "se", 40, 30], ["lockedIndef", "se", 40, 30]] as const) {
    const before = await box(page, id);
    const widthBefore = await declared(page, id, "width");
    await drag(page, id, direction, dx, dy);
    await expect(page.getByRole("status").filter({ hasText: /Can't resize: Height is 50%/ })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: /Give the parent a definite height, or change Height to another unit in the Inspector/ })).toBeVisible();
    // Nothing written on either axis (no partial corner), selection kept, history and saved state untouched.
    expect(await declared(page, id, "height")).toBe("50%");
    expect(await declared(page, id, "width")).toBe(widthBefore);
    const after = await box(page, id);
    expect(Math.abs(after.width - before.width) + Math.abs(after.height - before.height)).toBeLessThan(0.5);
    await expect(page.locator('[data-resize-handle="se"]')).toBeVisible();
    await expect(redo).toBeEnabled();
    expect(await undo.isEnabled()).toBe(undoEnabledBefore);
    expect(await status.textContent()).toBe(statusBefore);
    evidence[`${id}-${direction}`] = { refused: true, width: widthBefore, height: "50%" };
  }
  // The redo stack survived every refusal: Redo brings back ok's resize.
  await redo.click();
  await expect.poll(() => declared(page, "ok", "width")).toBe(okResized);

  // The east handle on the same element is fine (50% of a definite width).
  await drag(page, "indef", "e", 40, 0);
  await expect.poll(() => declared(page, "indef", "width")).toMatch(/%$/);
  expect(await declared(page, "indef", "width")).not.toBe("50%");
  expect(await declared(page, "indef", "height")).toBe("50%");

  // Auto (an unset height) becomes an explicit px size, with a note (OD-4).
  await drag(page, "autoH", "s", 0, 20);
  await expect.poll(() => declared(page, "autoH", "height")).toMatch(/px$/);
  await expect(page.getByRole("status").filter({ hasText: /Height was Auto; resizing set it to an explicit px size/ })).toBeVisible();
  expect(await declared(page, "autoH", "width")).toBe("30%");
  evidence.autoHeight = await declared(page, "autoH", "height");
  save(`${browserName}-refusal`, evidence);
});

/* ------------------------------------------------------------------ 2 */

const GEOMETRY: EditorElementNode = {
  id: "page-root",
  tag: "page",
  children: [
    // Flex items with a competing sibling (an explicit length keeps flex-shrink 0; the probe turns grow/shrink off).
    wrap("flexWrap", 402, 60, flexWrap("start"), [flowBox("flexA", { size: { width: { value: 50, unit: "%" }, height: px(40) } }), flowBox("flexB", { size: { width: px(300), height: px(40) } })]),
    // A content-sized grid track (justify-content start: the auto column is as wide as its content).
    wrap("gridWrap", 402, 120, { flowLayout: { display: "grid", grid: { ...DEFAULT_GRID_SETTINGS, justifyContent: "start", rowGap: 0, columnGap: 0 } } }, [
      flowBox("gridA", { size: { width: { value: 50, unit: "%" }, height: px(40) } }),
      flowBox("gridB", { size: { width: px(200), height: px(40) } }),
    ]),
    // Content-box padding (c = padding), rem.
    wrap("padWrap", 802, 100, {}, [flowBox("pad", { size: { width: { value: 10, unit: "rem" }, height: px(40) }, spacing: { padding: { top: 0, right: 20, bottom: 0, left: 20 } } })]),
    // A definite percentage height.
    wrap("pctHWrap", 402, 302, {}, [flowBox("pctH", { size: { width: px(100), height: { value: 50, unit: "%" } } })]),
    // Viewport units.
    wrap("vpWrap", 1202, "auto", {}, [
      flowBox("vw", { size: { width: { value: 20, unit: "vw" }, height: px(30) } }),
      flowBox("dvh", { size: { width: px(100), height: { value: 5, unit: "dvh" } } }),
      flowBox("svh", { size: { width: px(100), height: { value: 5, unit: "svh" } } }),
      flowBox("lvh", { size: { width: px(100), height: { value: 5, unit: "lvh" } } }),
    ]),
    // A saturated max (50% of 800 = 400, capped at 300) and an aspect ratio (height follows width).
    wrap("satWrap", 802, "auto", {}, [
      flowBox("sat", { size: { width: { value: 50, unit: "%" }, height: px(30) }, sizeConstraints: { maxWidth: 300 } }),
      flowBox("ratio", { size: { width: { value: 25, unit: "%" } }, aspectRatio: { mode: "ratio", width: 2, height: 1 } }),
      flowBox("tr", { size: { width: { value: 25, unit: "%" }, height: px(30) } }),
    ]),
  ],
};

test("D-QA-04: every committed resize renders where the pointer put it, in its own unit — or is refused", async ({ page, browserName }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1600, height: 1400 });
  await gotoApp(page);
  await importDocument(page, GEOMETRY, "tr");
  const evidence: Record<string, unknown> = { browserName };

  const cases = [
    { id: "flexA", direction: "e", dx: 40, dy: 0, property: "width", unit: "%" },
    { id: "gridA", direction: "e", dx: 30, dy: 0, property: "width", unit: "%" },
    { id: "pad", direction: "e", dx: 40, dy: 0, property: "width", unit: "rem" },
    { id: "pctH", direction: "s", dx: 0, dy: 30, property: "height", unit: "%" },
    { id: "vw", direction: "e", dx: 40, dy: 0, property: "width", unit: "vw" },
    { id: "dvh", direction: "s", dx: 0, dy: 20, property: "height", unit: "dvh" },
    { id: "svh", direction: "s", dx: 0, dy: 20, property: "height", unit: "svh" },
    { id: "lvh", direction: "s", dx: 0, dy: 20, property: "height", unit: "lvh" },
    { id: "sat", direction: "e", dx: -40, dy: 0, property: "width", unit: "%" },
    { id: "ratio", direction: "e", dx: 40, dy: 0, property: "width", unit: "%" },
  ] as const;
  for (const entry of cases) {
    const before = await box(page, entry.id);
    const authoredBefore = await declared(page, entry.id, entry.property);
    await drag(page, entry.id, entry.direction, entry.dx, entry.dy);
    const refused = page.getByRole("status").filter({ hasText: /Can't resize/ });
    await expect.poll(async () => (await declared(page, entry.id, entry.property)) !== authoredBefore || (await refused.count()) > 0, { message: `${browserName} ${entry.id}: committed or refused` }).toBe(true);
    const after = await box(page, entry.id);
    const authoredAfter = await declared(page, entry.id, entry.property);
    const axis = entry.property === "width" ? "width" : "height";
    const expected = before[axis] + (axis === "width" ? entry.dx : entry.dy);
    const outcome = authoredAfter === authoredBefore ? "refused" : "resized";
    if (outcome === "resized") {
      expect(authoredAfter.endsWith(entry.unit), `${browserName} ${entry.id} keeps ${entry.unit}: ${authoredAfter}`).toBe(true);
      expect(Math.abs(after[axis] - expected), `${browserName} ${entry.id} rendered ${after[axis]} vs ${expected}`).toBeLessThan(1);
    } else {
      expect(Math.abs(after[axis] - before[axis])).toBeLessThan(0.5);
    }
    evidence[entry.id] = { outcome, before: authoredBefore, after: authoredAfter, renderedBefore: before[axis], renderedAfter: after[axis], expected };
    // The aspect ratio's height follows the width.
    if (entry.id === "ratio") expect(Math.abs(after.width / after.height - 2)).toBeLessThan(0.02);
  }
  // Every case above resolves in all three engines (a content-sized grid track still responds linearly
  // to its item's percentage, because the sibling's 200px sets the track): none may be refused here.
  for (const entry of cases) expect((evidence[entry.id] as { outcome: string }).outcome, `${browserName} ${entry.id}`).toBe("resized");

  // The probe's temporary writes: exact inline-style restore, no transition, no stylesheet rule.
  await page.addStyleTag({ content: '[data-document-surface] [data-node-id="tr"] { transition: width 3s linear, height 3s linear; }' });
  await select(page, "tr");
  const snapshot = () =>
    canvasNode(page, "tr").evaluate((element) => ({
      // The inline declarations (what renders). A traced run showed the probe ends with the attribute
      // removed exactly as before; the editor's re-render after pointer-down may then leave an EMPTY
      // style attribute (no declarations), so presence is recorded, declarations are compared.
      style: element.style.cssText,
      styleAttribute: element.getAttribute("style"),
      animations: element.getAnimations().length,
      rules: [...document.styleSheets].reduce((sum, sheet) => {
        try {
          return sum + sheet.cssRules.length;
        } catch {
          return sum;
        }
      }, 0),
      width: element.getBoundingClientRect().width,
    }));
  const beforeProbe = await snapshot();
  const { x, y } = await handleCentre(page, "e");
  await page.mouse.move(x, y);
  await page.mouse.down();
  const duringProbe = await snapshot();
  await page.mouse.up();
  const afterClick = await snapshot();
  expect(duringProbe.style, "inline style restored exactly after the probe").toBe(beforeProbe.style);
  expect(duringProbe.animations, "the probe starts no transition").toBe(0);
  expect(afterClick.animations).toBe(0);
  expect(duringProbe.rules, "no stylesheet rule written").toBe(beforeProbe.rules);
  expect(Math.abs(duringProbe.width - beforeProbe.width)).toBeLessThan(0.5);
  // A drag with the transition in place still commits the pointer's size in the authored unit.
  const trBefore = (await box(page, "tr")).width;
  await drag(page, "tr", "e", 40, 0);
  await expect.poll(() => declared(page, "tr", "width")).not.toBe("25%");
  const trDeclared = await declared(page, "tr", "width");
  expect(trDeclared.endsWith("%")).toBe(true);
  // 25% of 800 = 200 → 240 = 30%.
  expect(Math.abs(Number.parseFloat(trDeclared) - ((trBefore + 40) / 800) * 100)).toBeLessThan(0.15);
  evidence.probeRestore = { beforeProbe, duringProbe, afterClick, transitionDrag: trDeclared };
  save(`${browserName}-geometry`, evidence);
});

/* ------------------------------------------------------------------ 3 */

const LOGICAL: EditorElementNode = {
  id: "page-root",
  tag: "page",
  children: [
    // R-37: vertical logical limits bound the drag.
    wrap("r37rl", 402, 402, { typography: { writingMode: "vertical-rl" } }, [flowBox("r37", { logicalSize: { inlineSize: px(100), blockSize: px(60), maxInlineSize: px(150) } })]),
    wrap("r37lr", 402, 402, { typography: { writingMode: "vertical-lr" } }, [flowBox("r37b", { logicalSize: { blockSize: px(100), inlineSize: px(60), minBlockSize: px(80) } })]),
    // Centred and end-anchored boxes.
    wrap("ctrWrap", 402, 60, flexWrap("center"), [flowBox("ctr", { size: { width: px(100), height: px(40) } })]),
    wrap("endWrap", 402, 60, flexWrap("end"), [flowBox("endEl", { size: { width: px(100), height: px(40) } })]),
    // A locked corner stopping at a max height.
    wrap("lockWrap", 802, 302, {}, [flowBox("lock", { size: { width: px(200), height: px(100) }, sizeConstraints: { maxHeight: 120 }, aspectRatioLocked: true })]),
    // Physical/logical coexistence: inline-size wins, width stays authored.
    wrap("coWrap", 802, 60, {}, [flowBox("co", { size: { width: px(100), height: px(40) }, logicalSize: { inlineSize: px(200) } })]),
    // Min/max conversion.
    wrap("mmWrap", 402, 202, {}, [flowBox("mm", { size: { height: px(30) }, sizeConstraints: { minWidth: 120, maxWidth: 300 } })]),
    wrap("mmVWrap", 402, 202, { typography: { writingMode: "vertical-rl" } }, [flowBox("mmV", { size: { width: px(30) }, sizeConstraints: { minHeight: 90, maxHeight: 150 } })]),
    // Logical inset conversion.
    wrap("insRtl", 402, 82, { dir: "rtl" }, [flowBox("insA", { size: { width: px(60), height: px(30) }, position: { position: "relative", right: px(12), top: px(6) } })]),
    wrap("insVrl", 402, 202, { typography: { writingMode: "vertical-rl" } }, [flowBox("insB", { size: { width: px(30), height: px(60) }, position: { position: "relative", top: px(12), right: px(6) } })]),
    wrap("insVlr", 402, 202, { typography: { writingMode: "vertical-lr" } }, [flowBox("insC", { size: { width: px(30), height: px(60) }, position: { position: "relative", top: px(12), left: px(6) } })]),
  ],
};

/** The box relative to its parent (the canvas may scroll between readings). */
const relBox = (page: Page, id: string) =>
  canvasNode(page, id).evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const parent = element.parentElement?.getBoundingClientRect() ?? rect;
    return { x: rect.left - parent.left, y: rect.top - parent.top, width: rect.width, height: rect.height };
  });

async function openSection(page: Page, name: string) {
  const header = inspector(page).getByRole("button", { name, exact: true });
  if ((await header.getAttribute("aria-expanded")) !== "true") await header.click();
  await expect(header).toHaveAttribute("aria-expanded", "true");
}
/** Runs a conversion; a refused one is a disabled button whose title gives the reason (returned). */
async function convert(page: Page, id: string, section: "Size" | "Position", to: "logical" | "physical"): Promise<string | undefined> {
  await select(page, id);
  await openSection(page, section);
  // Size is a region; Position is a sub-section of the Layout region that comes BEFORE Size in the Inspector,
  // so its disclosure and buttons are the first of their name.
  const region = section === "Size" ? inspector(page).getByRole("region", { name: section, exact: true }) : inspector(page);
  const disclosure = region.getByRole("button", { name: "Logical sides", exact: true }).first();
  if ((await disclosure.getAttribute("aria-expanded")) !== "true") await disclosure.click();
  const button = region.getByRole("button", { name: `Convert to ${to}` }).first();
  await expect(button).toBeVisible();
  if (await button.isDisabled()) return (await button.getAttribute("title")) ?? "";
  await button.click();
  return undefined;
}

test("D-QA-05: vertical limits, anchors, locked corner, coexistence and min/max / inset conversion", async ({ page, browserName }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1600, height: 1800 });
  await gotoApp(page);
  await importDocument(page, LOGICAL, "insC");
  const evidence: Record<string, unknown> = { browserName };

  // R-37: the south handle on vertical-rl writes inline-size and stops at max-inline-size (150).
  await drag(page, "r37", "s", 0, 200);
  await expect.poll(() => declared(page, "r37", "inline-size")).not.toBe("100px");
  expect(Math.round((await box(page, "r37")).height)).toBe(150);
  expect(Number.parseFloat(await declared(page, "r37", "inline-size"))).toBeLessThanOrEqual(150);
  // vertical-lr: the east handle writes block-size and stops at min-block-size (80).
  await drag(page, "r37b", "e", -100, 0);
  await expect.poll(() => declared(page, "r37b", "block-size")).not.toBe("100px");
  expect(Math.round((await box(page, "r37b")).width)).toBe(80);
  evidence.r37 = { rl: await declared(page, "r37", "inline-size"), lr: await declared(page, "r37b", "block-size") };

  // Centred: both edges move half the change, no shift written. End-anchored: the right edge stays.
  const ctrBefore = await box(page, "ctr");
  await drag(page, "ctr", "e", 40, 0);
  await expect.poll(() => declared(page, "ctr", "width")).toBe("140px");
  const ctrAfter = await box(page, "ctr");
  expect(Math.abs(ctrAfter.x + ctrAfter.width / 2 - (ctrBefore.x + ctrBefore.width / 2))).toBeLessThan(1);
  expect(await declared(page, "ctr", "margin-left")).toBe("");
  const endBefore = await box(page, "endEl");
  await drag(page, "endEl", "w", -40, 0);
  await expect.poll(() => declared(page, "endEl", "width")).toBe("140px");
  const endAfter = await box(page, "endEl");
  expect(Math.abs(endAfter.x + endAfter.width - (endBefore.x + endBefore.width))).toBeLessThan(1);
  expect(await declared(page, "endEl", "margin-left")).toBe("");
  evidence.anchors = { centre: [ctrBefore, ctrAfter], end: [endBefore, endAfter] };

  // A locked corner stops both axes at the max height (2:1 → 240×120).
  await drag(page, "lock", "se", 200, 0);
  await expect.poll(async () => Math.round((await box(page, "lock")).height)).toBe(120);
  const locked = await box(page, "lock");
  expect(Math.abs(locked.width / locked.height - 2)).toBeLessThan(0.02);
  evidence.lockedCorner = locked;

  // Coexistence: the drag writes the winning inline-size; the overridden width is kept; conversions refuse.
  await drag(page, "co", "e", 40, 0);
  await expect.poll(() => declared(page, "co", "inline-size")).toBe("240px");
  expect(await declared(page, "co", "width")).toBe("100px");
  for (const to of ["logical", "physical"] as const) {
    expect(await convert(page, "co", "Size", to)).toMatch(/already has a different value, so nothing was converted/);
    expect([await declared(page, "co", "width"), await declared(page, "co", "inline-size")]).toEqual(["100px", "240px"]);
  }

  // Min/max conversion renders the identical box (horizontal and vertical-rl).
  for (const id of ["mm", "mmV"]) {
    const before = await relBox(page, id);
    expect(await convert(page, id, "Size", "logical")).toBeUndefined();
    await expect.poll(() => declared(page, id, "min-inline-size")).not.toBe("");
    const logical = await relBox(page, id);
    expect(await convert(page, id, "Size", "physical")).toBeUndefined();
    await expect.poll(() => declared(page, id, "min-inline-size")).toBe("");
    const physical = await relBox(page, id);
    for (const rect of [logical, physical]) {
      expect(Math.abs(rect.x - before.x) + Math.abs(rect.y - before.y), `${browserName} ${id} position`).toBeLessThan(0.5);
      expect(Math.abs(rect.width - before.width) + Math.abs(rect.height - before.height), `${browserName} ${id} size`).toBeLessThan(0.5);
    }
    evidence[id] = { before, logical, physical };
  }

  // Logical inset conversion in RTL, vertical-rl and vertical-lr: the box doesn't move.
  for (const id of ["insA", "insB", "insC"]) {
    const before = await relBox(page, id);
    expect(await convert(page, id, "Position", "logical")).toBeUndefined();
    await expect.poll(() => canvasNode(page, id).evaluate((element) => window.__lyDeclaredStyle(element, { authored: true }).cssText.includes("inset-"))).toBe(true);
    const logical = await relBox(page, id);
    expect(await convert(page, id, "Position", "physical")).toBeUndefined();
    await expect.poll(() => canvasNode(page, id).evaluate((element) => window.__lyDeclaredStyle(element, { authored: true }).cssText.includes("inset-"))).toBe(false);
    const physical = await relBox(page, id);
    for (const rect of [logical, physical]) expect(Math.abs(rect.x - before.x) + Math.abs(rect.y - before.y), `${browserName} ${id}`).toBeLessThan(0.5);
    evidence[id] = { before, logical, physical };
  }
  save(`${browserName}-logical`, evidence);
});
