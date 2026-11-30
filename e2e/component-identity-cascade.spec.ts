import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { gotoApp } from "./support/gotoApp";
import { importDocument } from "./support/parityFixtures";
import { exportHtmlCss } from "../src/features/export/utils/exportHtmlCss";
import type { EditorElementNode } from "../src/features/editor/types/document";
import type { StyleRule } from "../src/features/editor/types/styleRules";

/*
 * BC-17.5.2 — owner decisions D2 (persistent component identity) and D3
 * (curated compounds above Invalid, Disabled on top) in a real browser
 * (Chromium, Firefox, WebKit), Design (forced) vs Preview (real) vs a
 * standalone Export (real), on computed values:
 * 1/2 Invalid vs Focus + Invalid, per property;  3 Disabled on top;
 * 4 a Card inserted from the Resource Panel offers Component hover — Card;
 * 5 nested Cards resolve to the nearest;  6 reparenting re-resolves;
 * 7 an unresolved Component rule is kept, inactive, and returns;
 * 8 the exported ancestor CSS works with no identity in HTML/JS.
 * Native states: the field's invalidity comes from its authored value
 * (an invalid email); the button is authored disabled. Everything else is
 * real interaction (focus, hover).
 * Evidence: test-results/bc17-5-2/<engine>-*.json; screenshots with
 * LAYOUTRY_SCREENSHOTS=1 (Chromium) → docs/reports/BC-17.5.2-screenshots/.
 */

const SHOTS = path.join("docs", "reports", "BC-17.5.2-screenshots");
const EVIDENCE = path.join("test-results", "bc17-5-2");
const SURFACE = "[data-document-surface]";
const px = (value: number) => ({ value, unit: "px" as const });
const rule = (id: string, condition: StyleRule["condition"], groups: StyleRule["groups"]): StyleRule => ({ id, target: "element", condition, groups });
const COMPONENT_HOVER = { ancestor: { scope: { kind: "component" as const }, atom: "hover" as const } };
const ORANGE = "rgb(249, 115, 22)";
const RED = "rgb(220, 38, 38)";
const PALE = "rgb(255, 247, 237)";
const BLUE = "rgb(29, 78, 216)";

const cardNode = (id: string, children: EditorElementNode[]): EditorElementNode => ({
  id,
  tag: "div",
  component: "card",
  spacing: { padding: { top: 24, right: 24, bottom: 24, left: 24 } },
  border: { top: { width: px(1), style: "solid", color: "#cbd5e1" }, right: { width: px(1), style: "solid", color: "#cbd5e1" }, bottom: { width: px(1), style: "solid", color: "#cbd5e1" }, left: { width: px(1), style: "solid", color: "#cbd5e1" } },
  children,
});
const deepButton = (): EditorElementNode => ({
  id: "deep",
  tag: "button",
  text: "Deep button",
  styleRules: [rule("deep-ch", COMPONENT_HOVER, { background: { color: "#1d4ed8" } })],
});

const fixture: EditorElementNode = {
  id: "page-root",
  tag: "page",
  children: [
    {
      id: "wrap",
      tag: "section",
      children: [
        {
          id: "fi",
          tag: "input",
          inputType: "email",
          value: "not-an-email",
          styleRules: [
            rule("fi-i", { self: ["invalid"] }, { outline: { width: px(3), style: "solid", color: "#f97316" }, background: { color: "#fff7ed" } }),
            rule("fi-fi", { self: ["focus", "invalid"] }, { outline: { color: "#dc2626" } }),
          ],
        },
        {
          id: "dis",
          tag: "button",
          text: "Disabled",
          disabled: true,
          styleRules: [
            rule("dis-h", { self: ["hover"] }, { background: { color: "#1d4ed8" } }),
            rule("dis-d", { self: ["disabled"] }, { background: { color: "#94a3b8" } }),
          ],
        },
        cardNode("outer", [{ id: "outer-title", tag: "p", text: "Outer card" }, { id: "body", tag: "div", children: [cardNode("inner", [{ id: "content", tag: "div", children: [deepButton()] }])] }]),
        cardNode("other", [{ id: "other-title", tag: "p", text: "Other card" }]),
        { id: "plain", tag: "section", children: [{ id: "plain-title", tag: "p", text: "Outside every card" }] },
      ],
    },
  ],
};

const node = (page: Page, id: string) => page.locator(`${SURFACE} [data-node-id="${id}"]`).first();
const inspector = (page: Page) => page.locator("[data-inspector-palette]").first();
const style = (page: Page, id: string, property: string) => node(page, id).evaluate((element, name) => getComputedStyle(element).getPropertyValue(name), property);
const stateSelect = (page: Page) => inspector(page).getByLabel("Styling state");
const chooseState = (page: Page, label: string) => stateSelect(page).selectOption({ label });
const optionLabels = (page: Page) => stateSelect(page).locator("option").allTextContents();

function evidence(engine: string, name: string, data: unknown) {
  mkdirSync(EVIDENCE, { recursive: true });
  writeFileSync(path.join(EVIDENCE, `${engine}-${name}.json`), JSON.stringify(data, null, 2));
}
async function shot(page: Page, browserName: string, name: string, scrollToStyling = true) {
  if (!process.env.LAYOUTRY_SCREENSHOTS || browserName !== "chromium") return;
  mkdirSync(SHOTS, { recursive: true });
  const styling = inspector(page).locator("[data-inspector-styling]");
  if (scrollToStyling && (await styling.count()) > 0) await styling.evaluate((element) => element.scrollIntoView({ block: "start" }));
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}
async function select(page: Page, id: string) {
  await node(page, id).click({ force: true, position: { x: 4, y: 4 } });
  await expect(stateSelect(page)).toBeVisible();
}
async function exportedPage(page: Page, document: EditorElementNode) {
  const exported = exportHtmlCss(document, { mode: "separate", title: "BC-17.5.2" });
  const html = exported.files.filter((file) => file.path.endsWith(".html")).map((file) => file.content).join("\n");
  const js = exported.files.filter((file) => file.path.endsWith(".js")).map((file) => file.content).join("\n");
  const css = exported.files.find((file) => file.path.endsWith(".css"))?.content ?? "";
  for (const text of [html, js]) expect(text).not.toMatch(/component|"card"|data-ly-force/);
  await page.setContent(html.replace(/<link[^>]*stylesheet[^>]*>/, `<style>${css}</style>`));
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await gotoApp(page);
  await importDocument(page, fixture, "deep");
});

test("D3: Focus + Invalid overrides Invalid per property; Disabled stays on top — Design, Preview and Export", async ({ page, browserName }) => {
  const results: Record<string, unknown> = {};
  // Design (forced).
  await select(page, "fi");
  await chooseState(page, "Invalid");
  await page.mouse.move(2, 2);
  const designInvalid = { outline: await style(page, "fi", "outline-color"), background: await style(page, "fi", "background-color"), width: await style(page, "fi", "outline-width") };
  await shot(page, browserName, "04-invalid-before-compound");
  // Inspector, editing Invalid: the compound is a conditional override of the colour only (it no longer loses to Invalid).
  const borders = inspector(page).locator('[data-inspector-category="borders"] [aria-expanded]').first();
  if ((await borders.count()) > 0 && (await borders.getAttribute("aria-expanded")) !== "true") await borders.click();
  await expect(inspector(page).getByRole("note", { name: "Values not set in Invalid" }).first()).toContainText("Focus + Invalid overrides this when it applies");
  await inspector(page).getByRole("note", { name: "Values not set in Invalid" }).first().evaluate((element) => element.scrollIntoView({ block: "center" }));
  await shot(page, browserName, "06-inspector-conditional-override-invalid", false);
  await chooseState(page, "Focus + Invalid");
  await page.mouse.move(2, 2);
  const designCompound = { outline: await style(page, "fi", "outline-color"), background: await style(page, "fi", "background-color"), width: await style(page, "fi", "outline-width") };
  await shot(page, browserName, "05-focus-invalid-overrides-invalid");
  expect(designInvalid).toEqual({ outline: ORANGE, background: PALE, width: "3px" });
  expect(designCompound).toEqual({ outline: RED, background: PALE, width: "3px" });
  await select(page, "dis");
  await chooseState(page, "Hover");
  await page.mouse.move(2, 2);
  const designDisabledHover = await style(page, "dis", "background-color");
  expect(designDisabledHover).toBe("rgb(148, 163, 184)");
  await chooseState(page, "Default");

  // Preview (real): invalid from the authored value; focus by focus().
  await page.getByRole("button", { name: "Enter Preview" }).click();
  await page.mouse.move(2, 2);
  const previewInvalid = { outline: await style(page, "fi", "outline-color"), background: await style(page, "fi", "background-color"), width: await style(page, "fi", "outline-width") };
  await node(page, "fi").focus();
  const previewCompound = { outline: await style(page, "fi", "outline-color"), background: await style(page, "fi", "background-color"), width: await style(page, "fi", "outline-width") };
  await node(page, "dis").hover({ force: true });
  const previewDisabledHover = await style(page, "dis", "background-color");
  await page.getByRole("button", { name: "Exit Preview" }).click();

  // Standalone Export (real).
  await exportedPage(page, fixture);
  const field = page.locator('input[type="email"]').first();
  const read = () => field.evaluate((element) => ({ outline: getComputedStyle(element).outlineColor, background: getComputedStyle(element).backgroundColor, width: getComputedStyle(element).outlineWidth }));
  const exportInvalid = await read();
  await field.focus();
  const exportCompound = await read();
  await page.locator("button:text-is('Disabled')").first().hover({ force: true });
  const exportDisabledHover = await page.locator("button:text-is('Disabled')").first().evaluate((element) => getComputedStyle(element).backgroundColor);

  Object.assign(results, { designInvalid, designCompound, previewInvalid, previewCompound, exportInvalid, exportCompound, designDisabledHover, previewDisabledHover, exportDisabledHover });
  evidence(browserName, "precedence", results);
  expect(previewInvalid).toEqual(designInvalid);
  expect(exportInvalid).toEqual(designInvalid);
  expect(previewCompound).toEqual(designCompound);
  expect(exportCompound).toEqual(designCompound);
  expect(previewDisabledHover).toBe(designDisabledHover);
  expect(exportDisabledHover).toBe(designDisabledHover);
});

test("D2: a Card inserted from the Resource Panel carries identity: Component hover — Card styles its descendant", async ({ page, browserName }) => {
  await select(page, "plain");
  await page.getByRole("tab", { name: "Components" }).click();
  const tile = page.locator('aside[aria-label="Resource panel"]').getByRole("button", { name: "Basic Card", exact: true });
  await tile.scrollIntoViewIfNeeded();
  await tile.click();
  const link = page.locator(`${SURFACE} a`, { hasText: "Learn More" }).first();
  await expect(link).toBeVisible();
  await link.click({ force: true });
  const labels = await optionLabels(page);
  expect(labels).toContain("Component hover — Card");
  await chooseState(page, "Component hover — Card");
  await page.mouse.move(2, 2);
  const cardId = await link.evaluate((element) => element.parentElement?.closest("[data-node-id]")?.getAttribute("data-node-id") ?? "");
  await expect(node(page, cardId)).toHaveAttribute("data-ly-force", "hover");
  await shot(page, browserName, "01-inserted-card-component-state");
  // Author the link's background in Component hover through the existing Background section.
  const fill = inspector(page).locator('[data-inspector-category="fill"] [aria-expanded]').first();
  if ((await fill.getAttribute("aria-expanded")) !== "true") await fill.click();
  const color = inspector(page).getByLabel("Background color").first();
  await color.fill("#1d4ed8");
  await color.press("Enter");
  const linkId = (await link.getAttribute("data-node-id")) ?? "";
  await expect.poll(() => style(page, linkId, "background-color")).toBe(BLUE);
  await shot(page, browserName, "03-component-hover-styles-descendant");
  // Preview: real hover over the card's own padding area.
  await page.getByRole("button", { name: "Enter Preview" }).click();
  await page.mouse.move(2, 2);
  const before = await style(page, linkId, "background-color");
  await node(page, cardId).hover({ position: { x: 6, y: 6 } });
  await expect.poll(() => style(page, linkId, "background-color")).toBe(BLUE);
  expect(before).not.toBe(BLUE);
  evidence(browserName, "inserted-card", { labels: labels.filter((label) => label.startsWith("Component")), previewBefore: before, previewHovered: BLUE });
});

test("D2: nested Cards resolve to the nearest; reparenting re-resolves; an unresolved rule is kept, inactive, and returns; Export works without identity", async ({ page, browserName }) => {
  const log: Record<string, unknown> = {};
  await select(page, "deep");
  expect(await optionLabels(page)).toContain("Component hover — Card (nearest)");
  await chooseState(page, "Component hover — Card (nearest)");
  await page.mouse.move(2, 2);
  await expect(node(page, "inner")).toHaveAttribute("data-ly-force", "hover");
  await expect(node(page, "outer")).not.toHaveAttribute("data-ly-force");
  expect(await style(page, "deep", "background-color")).toBe(BLUE);
  await shot(page, browserName, "02-nested-card-nearest-root");
  await chooseState(page, "Default");

  // Preview: hovering the OUTER card only (its title) doesn't apply; hovering the inner card does.
  await page.getByRole("button", { name: "Enter Preview" }).click();
  await node(page, "outer-title").hover();
  log.previewOuterOnly = await style(page, "deep", "background-color");
  await node(page, "inner").hover({ position: { x: 6, y: 6 } });
  await expect.poll(() => style(page, "deep", "background-color")).toBe(BLUE);
  log.previewInner = BLUE;
  expect(log.previewOuterOnly).not.toBe(BLUE);
  await page.getByRole("button", { name: "Exit Preview" }).click();

  // Reparent into the other Card (cut / paste): the rule now hangs on that card.
  await select(page, "deep");
  await page.keyboard.press("ControlOrMeta+x");
  await expect(page.locator(`${SURFACE} button`, { hasText: "Deep button" })).toHaveCount(0);
  await select(page, "other");
  await page.keyboard.press("ControlOrMeta+v");
  const moved = page.locator(`${SURFACE} button`, { hasText: "Deep button" }).first();
  await expect(moved).toBeVisible();
  const movedId = (await moved.getAttribute("data-node-id")) ?? "";
  await page.getByRole("button", { name: "Enter Preview" }).click();
  await node(page, "other").hover({ position: { x: 6, y: 6 } });
  await expect.poll(() => style(page, movedId, "background-color")).toBe(BLUE);
  log.reparentedHover = BLUE;
  await page.getByRole("button", { name: "Exit Preview" }).click();

  // Out of every component: kept, inactive, explained.
  await select(page, movedId);
  await page.keyboard.press("ControlOrMeta+x");
  await select(page, "plain");
  await page.keyboard.press("ControlOrMeta+v");
  const orphan = page.locator(`${SURFACE} button`, { hasText: "Deep button" }).first();
  const orphanId = (await orphan.getAttribute("data-node-id")) ?? "";
  await select(page, orphanId);
  await expect(inspector(page).getByRole("status", { name: "Inactive styling" })).toContainText("No component");
  await page.getByRole("button", { name: "Enter Preview" }).click();
  await node(page, "plain").hover({ position: { x: 4, y: 4 } });
  log.orphanHover = await style(page, orphanId, "background-color");
  expect(log.orphanHover).not.toBe(BLUE);
  await page.getByRole("button", { name: "Exit Preview" }).click();

  // Back inside a Card: active again.
  await select(page, orphanId);
  await page.keyboard.press("ControlOrMeta+x");
  await select(page, "other");
  await page.keyboard.press("ControlOrMeta+v");
  const back = page.locator(`${SURFACE} button`, { hasText: "Deep button" }).first();
  const backId = (await back.getAttribute("data-node-id")) ?? "";
  await page.getByRole("button", { name: "Enter Preview" }).click();
  await node(page, "other").hover({ position: { x: 6, y: 6 } });
  await expect.poll(() => style(page, backId, "background-color")).toBe(BLUE);
  log.restored = BLUE;
  await page.getByRole("button", { name: "Exit Preview" }).click();

  // Export of the original nested fixture: the ancestor CSS works on its own, with no identity in HTML/JS.
  await exportedPage(page, fixture);
  const exportedDeep = page.locator("button:text-is('Deep button')").first();
  await page.locator("p:text-is('Outer card')").first().hover();
  log.exportOuterOnly = await exportedDeep.evaluate((element) => getComputedStyle(element).backgroundColor);
  await exportedDeep.hover();
  log.exportInner = await exportedDeep.evaluate((element) => getComputedStyle(element).backgroundColor);
  expect(log.exportOuterOnly).not.toBe(BLUE);
  expect(log.exportInner).toBe(BLUE);
  evidence(browserName, "nested-components", log);
});
