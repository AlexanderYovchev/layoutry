import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { gotoApp } from "./support/gotoApp";
import { importDocument } from "./support/parityFixtures";
import { exportHtmlCss } from "../src/features/export/utils/exportHtmlCss";
import type { EditorElementNode } from "../src/features/editor/types/document";
import type { StyleRule } from "../src/features/editor/types/styleRules";

/*
 * BC-17.5.1 — targeted browser evidence (Chromium, Firefox, WebKit):
 * - QA-01: a gradient-stop drag while Hover is edited paints the HOVER
 *   gradient live (before release), through the generated sheet (no inline
 *   Default slice), keeps a really-applying higher state (Disabled) on top,
 *   commits one Undo step, and Escape restores it exactly; computed
 *   backgrounds before / during / after commit / after Undo / during a
 *   second gesture / after Escape are recorded.
 * - QA-04: Free move, multi-selection and ancestor simulation, deletion,
 *   project replacement and Preview never leave forced geometry in a
 *   measurement (BC-17.7.E OD-1 Option C: no canvas resize in a state —
 *   handles hidden there; resize and its Escape cancel run in Default).
 * - QA-06: Design (forced) = Preview (real) = standalone Export (real) for
 *   focus, focus-visible, focus-within, active, invalid, curated compounds,
 *   parent / component / profile ancestors and every outline field.
 * Evidence: test-results/bc17-5-1/<engine>-*.json; screenshots with
 * LAYOUTRY_SCREENSHOTS=1 (Chromium) → docs/reports/BC-17.5.1-screenshots/.
 */

const SHOTS = path.join("docs", "reports", "BC-17.5.1-screenshots");
const EVIDENCE = path.join("test-results", "bc17-5-1");
const SURFACE = "[data-document-surface]";
const px = (value: number) => ({ value, unit: "px" as const });
const rule = (id: string, condition: StyleRule["condition"], groups: StyleRule["groups"]): StyleRule => ({ id, target: "element", condition, groups });
const gradient = (from: string, to: string) => ({
  sourceType: "gradient" as const,
  gradient: {
    type: "linear" as const,
    angle: 90,
    stops: [
      { id: "s1", color: from, position: 0 },
      { id: "s2", color: to, position: 100 },
    ],
  },
});
const PARENT_HOVER = { ancestor: { scope: { kind: "parent" as const }, atom: "hover" as const } };

const fixture: EditorElementNode = {
  id: "page-root",
  tag: "page",
  children: [
    {
      id: "wrap",
      tag: "section",
      children: [
        {
          id: "g1",
          tag: "button",
          text: "Gradient",
          background: gradient("#000000", "#ffffff"),
          styleRules: [
            rule("g1-h", { self: ["hover"] }, { background: gradient("#ff0000", "#0000ff") }),
            rule("g1-f", { self: ["focus-visible"] }, { background: gradient("#00ff00", "#00ff00") }),
          ],
        },
        {
          id: "g2",
          tag: "button",
          text: "Disabled gradient",
          disabled: true,
          background: gradient("#000000", "#ffffff"),
          styleRules: [
            rule("g2-h", { self: ["hover"] }, { background: gradient("#ff0000", "#0000ff") }),
            rule("g2-d", { self: ["disabled"] }, { background: gradient("#808080", "#808080") }),
          ],
        },
        {
          id: "btn",
          tag: "button",
          text: "Save",
          styleRules: [
            rule("btn-a", { self: ["active"] }, { transform: { scale: 0.9 } }),
            rule("btn-f", { self: ["focus-visible"] }, { outline: { width: px(3), style: "dashed", color: "#93c5fd", offset: px(4) } }),
          ],
        },
        {
          id: "fo",
          tag: "input",
          inputType: "text",
          placeholder: "Focus me",
          styleRules: [rule("fo-f", { self: ["focus"] }, { background: { color: "#e0f2fe" } })],
        },
        {
          id: "fi",
          tag: "input",
          inputType: "email",
          value: "not-an-email",
          styleRules: [
            rule("fi-i", { self: ["invalid"] }, { outline: { width: px(2), style: "solid", color: "#f97316" } }),
            rule("fi-fi", { self: ["focus", "invalid"] }, { outline: { color: "#dc2626" } }),
          ],
        },
        {
          id: "cb",
          tag: "input",
          inputType: "checkbox",
          checked: true,
          styleRules: [rule("cb-hc", { self: ["hover", "checked"] }, { outline: { width: px(2), style: "solid", color: "#14532d" } })],
        },
        {
          id: "card",
          tag: "div",
          spacing: { padding: { top: 8, right: 8, bottom: 8, left: 8 } },
          styleRules: [rule("card-fw", { self: ["focus-within"] }, { background: { color: "#fef3c7" } })],
          children: [
            { id: "k1", tag: "p", text: "Child one", styleRules: [rule("k1-p", PARENT_HOVER, { typography: { color: "#7c3aed" } })] },
            { id: "k2", tag: "p", text: "Child two", styleRules: [rule("k2-p", PARENT_HOVER, { typography: { color: "#7c3aed" } })] },
            { id: "inner", tag: "button", text: "Inner" },
          ],
        },
        {
          id: "form",
          tag: "form",
          children: [
            {
              id: "row",
              tag: "div",
              children: [
                {
                  id: "fin",
                  tag: "input",
                  inputType: "text",
                  placeholder: "In a form",
                  styleRules: [rule("fin-c", { ancestor: { scope: { kind: "component" }, atom: "focus-within" } }, { background: { color: "#dcfce7" } })],
                },
              ],
            },
          ],
        },
        {
          id: "tbl",
          tag: "table",
          children: [
            {
              id: "tb",
              tag: "tbody",
              children: [
                {
                  id: "tr",
                  tag: "tr",
                  children: [
                    {
                      id: "td",
                      tag: "td",
                      text: "Cell",
                      styleRules: [rule("td-p", { ancestor: { scope: { kind: "profile", profile: "table" }, atom: "hover" } }, { typography: { color: "#0891b2" } })],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          id: "free",
          tag: "div",
          layoutMode: "free",
          size: { width: { value: 600, unit: "px" }, height: { value: 240, unit: "px" } },
          children: [
            {
              id: "fc",
              tag: "div",
              freeLayout: { x: 40, y: 40, width: 80, height: 60 },
              background: { color: "#c7d2fe" },
              styleRules: [rule("fc-h", { self: ["hover"] }, { transform: { scale: 2 } })],
            },
            {
              id: "fc2",
              tag: "div",
              freeLayout: { x: 300, y: 40, width: 80, height: 60 },
              background: { color: "#fbcfe8" },
              styleRules: [rule("fc2-h", { self: ["hover"] }, { transform: { scale: 2 } })],
            },
          ],
        },
      ],
    },
  ],
};

const node = (page: Page, id: string) => page.locator(`${SURFACE} [data-node-id="${id}"]`).first();
const inspector = (page: Page) => page.locator("[data-inspector-palette]").first();
const style = (page: Page, id: string, property: string) =>
  node(page, id).evaluate((element, name) => getComputedStyle(element).getPropertyValue(name), property);
const chooseState = (page: Page, label: string) => inspector(page).getByLabel("Styling state").selectOption({ label });
const forcedCount = (page: Page) => page.locator(`${SURFACE} [data-ly-force]`).count();

function evidence(engine: string, name: string, data: unknown) {
  mkdirSync(EVIDENCE, { recursive: true });
  writeFileSync(path.join(EVIDENCE, `${engine}-${name}.json`), JSON.stringify(data, null, 2));
}
async function shot(page: Page, browserName: string, name: string) {
  if (!process.env.LAYOUTRY_SCREENSHOTS || browserName !== "chromium") return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}
async function select(page: Page, id: string) {
  // A container is clicked inside its own padding (its centre is a child).
  await node(page, id).click({ force: true, ...(id === "card" ? { position: { x: 3, y: 3 } } : {}) });
  await expect(inspector(page).getByLabel("Styling state")).toBeVisible();
}
async function openFill(page: Page) {
  const toggle = inspector(page).locator('[data-inspector-category="fill"] [aria-expanded]').first();
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await gotoApp(page);
  await importDocument(page, fixture, "fc");
});

/** Drags the last gradient stop left in steps; samples the element's computed background and markers each step (pointer still down). */
async function dragStop(page: Page, id: string, steps: number, release: "commit" | "escape", midShot?: () => Promise<void>) {
  const stop = inspector(page).locator('[aria-label^="Gradient stop:"]').last();
  await expect(stop).toBeVisible();
  await stop.scrollIntoViewIfNeeded();
  const box = await stop.boundingBox();
  if (!box) throw new Error("no stop");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  const samples: { background: string; inline: string; override: string | null; forced: string | null }[] = [];
  for (let n = 1; n <= steps; n += 1) {
    await page.mouse.move(x - n * 12, y);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve(null))));
    samples.push(
      await node(page, id).evaluate((element) => ({
        background: getComputedStyle(element).backgroundImage,
        inline: element instanceof HTMLElement ? element.style.backgroundImage : "",
        override: element.getAttribute("data-ly-gesture-override"),
        forced: element.getAttribute("data-ly-force"),
      })),
    );
    if (n === Math.ceil(steps / 2)) await midShot?.();
  }
  if (release === "escape") await page.keyboard.press("Escape");
  await page.mouse.up();
  return samples;
}

test("QA-01: a gradient-stop drag in Hover paints the Hover gradient live, through the sheet; commit, Undo and Escape are exact", async ({ page, browserName }) => {
  await select(page, "g1");
  await chooseState(page, "Hover");
  await page.mouse.move(2, 2);
  await openFill(page);
  await expect(node(page, "g1")).toHaveAttribute("data-ly-force", "hover");
  const before = await style(page, "g1", "background-image");
  expect(before).toContain("rgb(255, 0, 0)");
  await shot(page, browserName, "01-hover-gradient-before-drag");

  // Count CSSOM mutations of the generated document sheet during the drag (one node's chunk per frame, never a rebuild).
  const sheetRules = await page.evaluate(() => {
    const sheet = document.querySelector<HTMLStyleElement>("style[data-ly-document-styles]")?.sheet;
    const counter = { mutations: 0 };
    Object.assign(window, { __lyMutations: counter });
    const insert = CSSStyleSheet.prototype.insertRule;
    const remove = CSSStyleSheet.prototype.deleteRule;
    CSSStyleSheet.prototype.insertRule = function (this: CSSStyleSheet, rule: string, index?: number) {
      if (this === sheet) counter.mutations += 1;
      return insert.call(this, rule, index);
    };
    CSSStyleSheet.prototype.deleteRule = function (this: CSSStyleSheet, index: number) {
      if (this === sheet) counter.mutations += 1;
      return remove.call(this, index);
    };
    return sheet?.cssRules.length ?? 0;
  });
  const during = await dragStop(page, "g1", 8, "commit", () => shot(page, browserName, "02-hover-gradient-mid-drag-pointer-down"));
  const mutations = await page.evaluate(() => Reflect.get(Reflect.get(window, "__lyMutations"), "mutations"));
  // 8 live frames plus the commit: a few rules of ONE node each time, far below the sheet size.
  expect(mutations).toBeGreaterThan(0);
  expect(mutations / 9).toBeLessThan(Math.max(12, sheetRules / 10));
  // Live, before release: the Hover gradient (red→blue family) changes, the simulation stays, nothing inline.
  expect(during.every((sample) => sample.background.includes("rgb(255, 0, 0)"))).toBe(true);
  expect(new Set(during.map((sample) => sample.background)).size).toBeGreaterThan(1);
  expect(during.every((sample) => sample.inline === "" && sample.override === "style-rule" && sample.forced === "hover")).toBe(true);
  const afterCommit = await style(page, "g1", "background-image");
  expect(afterCommit).toBe(during.at(-1)?.background);
  await expect(node(page, "g1")).not.toHaveAttribute("data-ly-gesture-override");

  // Default and Focus visible are untouched.
  await chooseState(page, "Default");
  const defaultBackground = await style(page, "g1", "background-image");
  expect(defaultBackground).toContain("rgb(0, 0, 0)");
  await chooseState(page, "Focus visible");
  const focusBackground = await style(page, "g1", "background-image");
  expect(focusBackground).toContain("rgb(0, 255, 0)");
  await chooseState(page, "Hover");

  // Undo restores the Hover gradient exactly (one step).
  await page.mouse.move(2, 2);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => style(page, "g1", "background-image")).toBe(before);
  const afterUndo = await style(page, "g1", "background-image");

  // Second gesture, abandoned with Escape: live during, exact afterwards.
  const second = await dragStop(page, "g1", 5, "escape");
  expect(second.some((sample) => sample.background !== before)).toBe(true);
  await expect.poll(() => style(page, "g1", "background-image")).toBe(before);
  const afterEscape = await style(page, "g1", "background-image");
  // Redo still holds the undone commit (Escape kept history).
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(() => style(page, "g1", "background-image")).toBe(afterCommit);
  await shot(page, browserName, "03-hover-gradient-after-redo");

  evidence(browserName, "live-gradient-hover", {
    before,
    during: during.map((sample) => sample.background),
    afterCommit,
    defaultBackground,
    focusBackground,
    afterUndo,
    secondGesture: second.map((sample) => sample.background),
    afterEscape,
    markersDuring: during.map(({ inline, override, forced }) => ({ inline, override, forced })),
    sheet: { rulesInSheet: sheetRules, cssomMutationsDuringDragAndCommit: mutations, liveSteps: 8 },
  });
});

test("QA-01: the live override never beats a state that really applies (Disabled stays on top while Hover is dragged)", async ({ page, browserName }) => {
  await select(page, "g2");
  await chooseState(page, "Hover");
  await page.mouse.move(2, 2);
  await openFill(page);
  const before = await style(page, "g2", "background-image");
  expect(before).toContain("rgb(128, 128, 128)");
  const during = await dragStop(page, "g2", 6, "commit");
  expect(during.every((sample) => sample.background === before)).toBe(true);
  // The Hover rule itself did change (the drag was real): its stop moved.
  await expect(inspector(page).locator('[aria-label^="Gradient stop:"]').last()).not.toHaveAttribute("aria-label", /at 100%/);
  await shot(page, browserName, "04-disabled-wins-during-hover-drag");
  evidence(browserName, "live-gradient-disabled-precedence", { before, during: during.map((sample) => sample.background) });
});

test("QA-04: resize, multi-selection and ancestor simulation measure static geometry; deletion, project replacement and Preview leave nothing forced", async ({ page, browserName }) => {
  const log: Record<string, unknown> = {};
  // BC-17.7.E OD-1 Option C: in a state the canvas offers no resize (handles hidden, hint shown); the gesture
  // isolation is checked on a Free MOVE instead — the simulation is cleared at pointer down, before any measurement.
  await select(page, "fc");
  const staticBox = await node(page, "fc").boundingBox();
  if (!staticBox) throw new Error("no box");
  await chooseState(page, "Hover");
  await page.mouse.move(2, 2);
  await expect.poll(async () => (await node(page, "fc").boundingBox())?.width ?? 0).toBeGreaterThan(staticBox.width * 1.5);
  await expect(page.locator("[data-resize-handle]")).toHaveCount(0);
  await expect(page.locator("[data-state-resize-hint]")).toBeVisible();
  const moveStart = { x: staticBox.x + staticBox.width / 2, y: staticBox.y + staticBox.height / 2 };
  await page.mouse.move(moveStart.x, moveStart.y);
  await page.mouse.down();
  expect(await forcedCount(page)).toBe(0);
  const atDown = await node(page, "fc").boundingBox();
  expect(Math.round(atDown?.width ?? 0)).toBe(Math.round(staticBox.width));
  await page.mouse.move(moveStart.x + 20, moveStart.y, { steps: 4 });
  await page.mouse.move(moveStart.x + 40, moveStart.y, { steps: 4 });
  const mid = await node(page, "fc").boundingBox();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await chooseState(page, "Default");
  expect(Math.round((await node(page, "fc").boundingBox())?.x ?? 0)).toBe(Math.round(staticBox.x));

  // Default: the resize handles are back; a resize commits, and one abandoned with Escape leaves it unchanged.
  const handle = await page.locator('[data-resize-handle="e"]').boundingBox();
  if (!handle) throw new Error("no handle");
  const hx = handle.x + handle.width / 2;
  const hy = handle.y + handle.height / 2;
  await page.mouse.move(hx, hy);
  await page.mouse.down();
  await page.mouse.move(hx + 20, hy, { steps: 4 });
  await page.mouse.move(hx + 40, hy, { steps: 4 });
  await page.mouse.up();
  const resized = await node(page, "fc").boundingBox();
  log.resize = { staticWidth: staticBox.width, moveAtPointerDown: atDown?.width, moveMidGesture: mid?.width, stateHandles: 0, committedInDefault: resized?.width };
  expect(Math.abs((resized?.width ?? 0) - staticBox.width - 40)).toBeLessThanOrEqual(8);
  expect(Math.round(resized?.x ?? 0)).toBe(Math.round(staticBox.x));
  const handle2 = await page.locator('[data-resize-handle="e"]').boundingBox();
  if (!handle2) throw new Error("no handle");
  await page.mouse.move(handle2.x + 4, handle2.y + 4);
  await page.mouse.down();
  await page.mouse.move(handle2.x + 60, handle2.y + 4, { steps: 5 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(Math.round((await node(page, "fc").boundingBox())?.width ?? 0)).toBe(Math.round(resized?.width ?? 0));

  // Multi-selection: both forced; a pointer down clears both before any measurement.
  await node(page, "fc").click();
  await node(page, "fc2").click({ modifiers: ["Shift"] });
  await chooseState(page, "Hover");
  await page.mouse.move(2, 2);
  await expect(node(page, "fc2")).toHaveAttribute("data-ly-force", "hover");
  await expect(node(page, "fc")).toHaveAttribute("data-ly-force", "hover");
  const fc2Static = await page.evaluate(() => {
    const element = document.querySelector('[data-document-surface] [data-node-id="fc2"]');
    return element instanceof HTMLElement ? element.offsetWidth : 0;
  });
  const fcBox = await node(page, "fc").boundingBox();
  if (!fcBox) throw new Error("no box");
  await page.mouse.move(fcBox.x + fcBox.width / 2, fcBox.y + fcBox.height / 2);
  await page.mouse.down();
  expect(await forcedCount(page)).toBe(0);
  expect(Math.round((await node(page, "fc2").boundingBox())?.width ?? 0)).toBe(fc2Static);
  await page.mouse.move(fcBox.x + fcBox.width / 2 + 10, fcBox.y + fcBox.height / 2, { steps: 3 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  log.multiSelection = { forcedAtPointerDown: 0, siblingStaticWidth: fc2Static };

  // Ancestor simulation shared by two descendants. BC-17.7.E.1 (E-QA-06, supersedes "cleared on pointer down"):
  // a plain press on a flow element is not a gesture, so the simulation stays until the click changes the selection
  // (a press that starts moving, or a Free move, still suspends it before measuring — checked above and in E-QA-06).
  await node(page, "k1").click();
  await node(page, "k2").click({ modifiers: ["Shift"] });
  await chooseState(page, "Parent hover");
  await page.mouse.move(2, 2);
  await expect(node(page, "card")).toHaveAttribute("data-ly-force", "hover");
  expect(await style(page, "k1", "color")).toBe("rgb(124, 58, 237)");
  expect(await style(page, "k2", "color")).toBe("rgb(124, 58, 237)");
  const k1 = await node(page, "k1").boundingBox();
  if (!k1) throw new Error("no box");
  await page.mouse.move(k1.x + 5, k1.y + 5);
  await page.mouse.down();
  expect(await forcedCount(page)).toBe(1);
  await page.mouse.up();
  // The click selected the child alone: a new selection starts in Default, so nothing is restored onto the old ancestor.
  await expect(inspector(page).getByLabel("Styling state")).toHaveValue("");
  expect(await forcedCount(page)).toBe(0);
  await node(page, "k2").click({ modifiers: ["Shift"] });
  await chooseState(page, "Parent hover");
  await page.mouse.move(2, 2);
  await expect(node(page, "card")).toHaveAttribute("data-ly-force", "hover");

  // Preview entry and exit.
  await page.getByRole("button", { name: "Enter Preview" }).click();
  expect(await forcedCount(page)).toBe(0);
  await page.getByRole("button", { name: "Exit Preview" }).click();
  await expect(node(page, "card")).toHaveAttribute("data-ly-force", "hover");

  // Deleting the simulated element leaves nothing forced.
  await select(page, "fc2");
  await chooseState(page, "Hover");
  await page.mouse.move(2, 2);
  await expect(node(page, "fc2")).toHaveAttribute("data-ly-force", "hover");
  await page.keyboard.press("Delete");
  await expect(page.locator(`${SURFACE} [data-node-id="fc2"]`)).toHaveCount(0);
  expect(await forcedCount(page)).toBe(0);

  // Project replacement (import) leaves nothing forced and the state selector back on Default.
  await select(page, "fc");
  await chooseState(page, "Hover");
  await expect(node(page, "fc")).toHaveAttribute("data-ly-force", "hover");
  const imported = importDocument(page, fixture, "fc2");
  // The edited project prompts (Unsaved Changes, then Project Already in Library): discard, import as a copy.
  const dontSave = page.getByRole("button", { name: "Don't Save" });
  const asCopy = page.getByRole("button", { name: "Import as Copy" });
  for (let attempt = 0; attempt < 20 && (await node(page, "fc2").count()) === 0; attempt += 1) {
    if (await dontSave.isVisible()) await dontSave.click();
    else if (await asCopy.isVisible()) await asCopy.click();
    else await page.waitForTimeout(250);
  }
  await imported;
  expect(await forcedCount(page)).toBe(0);
  await expect(node(page, "fc2")).not.toHaveAttribute("data-ly-force");
  evidence(browserName, "gesture-isolation", log);
});

/** Design (forced via the Inspector) vs Preview (real) vs standalone Export (real) for one element and property. */
interface ParityCase {
  name: string;
  id: string;
  state: string;
  property: string;
  /** Puts the REAL state on the element in a page (Preview surface or the exported page). */
  real: (page: Page, root: string) => Promise<void>;
  /** Locates the element in the exported page. */
  exported: string;
}

const hoverOn = (selector: string) => async (page: Page, root: string) => page.locator(`${root}${selector}`).first().hover();
const focusOn = (selector: string) => async (page: Page, root: string) => page.locator(`${root}${selector}`).first().focus();
const tabTo = (selector: string) => async (page: Page, root: string) => {
  const target = page.locator(`${root}${selector}`).first();
  // Keyboard focus: focus the previous focusable via script, then Tab (focus-visible needs a keyboard).
  await target.evaluate((element) => {
    const all = [...document.querySelectorAll<HTMLElement>("button, input, a[href], select, textarea")].filter((entry) => entry.offsetParent !== null && !entry.matches(":disabled, [aria-disabled=\"true\"]"));
    const index = all.indexOf(element as HTMLElement);
    all[index - 1]?.focus();
  });
  await page.keyboard.press("Tab");
  await expect(target).toBeFocused();
};

const CASES: ParityCase[] = [
  { name: "focus", id: "fo", state: "Focus", property: "background-color", real: focusOn('[data-node-id="fo"]'), exported: 'input[placeholder="Focus me"]' },
  { name: "focus-visible outline width", id: "btn", state: "Focus visible", property: "outline-width", real: tabTo('[data-node-id="btn"]'), exported: "button:text-is('Save')" },
  { name: "focus-visible outline style", id: "btn", state: "Focus visible", property: "outline-style", real: tabTo('[data-node-id="btn"]'), exported: "button:text-is('Save')" },
  { name: "focus-visible outline color", id: "btn", state: "Focus visible", property: "outline-color", real: tabTo('[data-node-id="btn"]'), exported: "button:text-is('Save')" },
  { name: "focus-visible outline offset", id: "btn", state: "Focus visible", property: "outline-offset", real: tabTo('[data-node-id="btn"]'), exported: "button:text-is('Save')" },
  { name: "focus-within", id: "card", state: "Focus within", property: "background-color", real: focusOn('[data-node-id="inner"]'), exported: "div:has(> button:text-is('Inner'))" },
  {
    name: "active",
    id: "btn",
    state: "Active",
    property: "transform",
    real: async (page, root) => {
      await page.locator(`${root}[data-node-id="btn"]`).first().hover();
      await page.mouse.down();
    },
    exported: "button:text-is('Save')",
  },
  { name: "invalid", id: "fi", state: "Invalid", property: "outline-color", real: async () => {}, exported: 'input[type="email"]' },
  { name: "compound focus + invalid", id: "fi", state: "Focus + Invalid", property: "outline-color", real: focusOn('[data-node-id="fi"]'), exported: 'input[type="email"]' },
  { name: "compound hover + checked", id: "cb", state: "Hover + Checked", property: "outline-color", real: hoverOn('[data-node-id="cb"]'), exported: 'input[type="checkbox"]' },
  { name: "parent hover", id: "k1", state: "Parent hover", property: "color", real: hoverOn('[data-node-id="card"]'), exported: "p:text-is('Child one')" },
  { name: "component focus within", id: "fin", state: "Component focus within — Form", property: "background-color", real: focusOn('[data-node-id="fin"]'), exported: 'input[placeholder="In a form"]' },
  { name: "profile (table) hover", id: "td", state: "Table ancestor hover", property: "color", real: hoverOn('[data-node-id="tbl"]'), exported: "td:text-is('Cell')" },
];

test("QA-06: Design (forced) = Preview (real) = standalone Export (real); no simulation leaks", async ({ page, browserName }) => {
  test.setTimeout(240_000);
  const results: Record<string, { design: string; preview: string; exported: string; defaultDesign: string }> = {};
  // Design, forced through the Inspector.
  for (const entry of CASES) {
    await select(page, entry.id);
    await chooseState(page, "Default");
    await page.mouse.move(2, 2);
    const defaultDesign = await style(page, entry.id, entry.property);
    await chooseState(page, entry.state);
    await page.mouse.move(2, 2);
    const design = await style(page, entry.id, entry.property);
    results[entry.name] = { design, preview: "", exported: "", defaultDesign };
    await chooseState(page, "Default");
  }
  // Preview, real states.
  await page.getByRole("button", { name: "Enter Preview" }).click();
  expect(await forcedCount(page)).toBe(0);
  for (const entry of CASES) {
    await page.mouse.move(2, 2);
    await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
    await entry.real(page, `${SURFACE} `);
    results[entry.name].preview = await style(page, entry.id, entry.property);
    await page.mouse.up();
  }
  const previewSheet = await page.locator("style[data-ly-document-styles]").first().textContent();
  expect(previewSheet ?? "").not.toContain("data-ly-force");
  await page.getByRole("button", { name: "Exit Preview" }).click();

  // Standalone Export, real states.
  const exported = exportHtmlCss(fixture, { mode: "separate", title: "BC-17.5.1" });
  for (const file of exported.files) expect(file.content, file.path).not.toMatch(/data-ly-force/);
  const css = exported.files.find((file) => file.path.endsWith(".css"))?.content ?? "";
  const html = (exported.files.find((file) => file.path.endsWith(".html"))?.content ?? "").replace(/<link[^>]*stylesheet[^>]*>/, `<style>${css}</style>`);
  await page.setContent(html);
  for (const entry of CASES) {
    await page.mouse.move(2, 2);
    await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
    const target = page.locator(entry.exported).first();
    const real =
      entry.name === "parent hover"
        ? () => page.locator("div:has(> p:text-is('Child one'))").first().hover()
        : entry.name === "profile (table) hover"
          ? () => page.locator("table").first().hover()
          : entry.name === "focus-within"
            ? () => page.locator("button:text-is('Inner')").first().focus()
            : entry.name === "active"
              ? async () => {
                  await target.hover();
                  await page.mouse.down();
                }
              : entry.name.startsWith("focus-visible")
                ? async () => {
                    await page.locator("button").first().focus();
                    for (let n = 0; n < 8 && !(await target.evaluate((element) => element === document.activeElement)); n += 1) await page.keyboard.press("Tab");
                  }
                : entry.name === "compound hover + checked"
                  ? () => target.hover()
                  : entry.name === "invalid"
                    ? async () => {}
                    : () => target.focus();
    await real();
    results[entry.name].exported = await target.evaluate((element, name) => getComputedStyle(element).getPropertyValue(name), entry.property);
    await page.mouse.up();
  }
  evidence(browserName, "three-surface-parity", results);
  for (const [name, result] of Object.entries(results)) {
    expect(result.preview, `${name}: Preview = Design`).toBe(result.design);
    expect(result.exported, `${name}: Export = Design`).toBe(result.design);
  }
  // The states really change something (not a trivially equal default).
  for (const name of ["focus", "focus-visible outline color", "focus-within", "active", "compound focus + invalid", "compound hover + checked", "parent hover", "component focus within", "profile (table) hover"])
    expect(results[name].design, `${name}: state differs from Default`).not.toBe(results[name].defaultDesign);
});
