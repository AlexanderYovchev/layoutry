import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { gotoApp } from "./support/gotoApp";
import { importDocument } from "./support/parityFixtures";
import { exportHtmlCss } from "../src/features/export/utils/exportHtmlCss";
import type { EditorElementNode } from "../src/features/editor/types/document";
import type { StyleRule } from "../src/features/editor/types/styleRules";

/*
 * BC-17.5 — interactive, document-attribute, compound and ancestor state
 * styling in a real browser (Chromium, Firefox, WebKit):
 * - Preview uses REAL browser states (pointer hover/press, keyboard focus,
 *   native checked/invalid/placeholder-shown/indeterminate, the authored
 *   disabled and aria-current attributes);
 * - Design ignores the real pointer and shows the Inspector's state by
 *   forced simulation (data-ly-force), on the element or its resolved
 *   ancestor, without touching semantics, and never in Preview;
 * - the exported page reproduces the same computed results on its own;
 * - a Free drag measures the static geometry, not the simulated state.
 * Native states that need a real interaction use one (hover, mouse down,
 * Tab). Checked/invalid/placeholder-shown/indeterminate come from the
 * authored markup (checked attribute, an invalid email value, an empty
 * field with a placeholder, a progress without a value).
 * Screenshots: LAYOUTRY_SCREENSHOTS=1, Chromium → docs/reports/BC-17.5-screenshots/.
 */

const SHOTS = path.join("docs", "reports", "BC-17.5-screenshots");
const SURFACE = "[data-document-surface]";
const px = (value: number) => ({ value, unit: "px" as const });
const rule = (
  id: string,
  condition: StyleRule["condition"],
  groups: StyleRule["groups"],
): StyleRule => ({ id, target: "element", condition, groups });

const BLUE = "rgb(37, 99, 235)";
const DARK_BLUE = "rgb(29, 78, 216)";
const GRAY = "rgb(148, 163, 184)";

const fixture: EditorElementNode = {
  id: "page-root",
  tag: "page",
  children: [
    {
      id: "wrap",
      tag: "section",
      children: [
        {
          id: "btn",
          tag: "button",
          text: "Save",
          background: { color: "#2563eb" },
          typography: { color: "#ffffff" },
          styleRules: [
            rule(
              "btn-h",
              { self: ["hover"] },
              { background: { color: "#1d4ed8" } },
            ),
            rule("btn-a", { self: ["active"] }, { transform: { scale: 0.9 } }),
            rule(
              "btn-f",
              { self: ["focus-visible"] },
              { outline: { width: px(3), style: "solid", color: "#93c5fd" } },
            ),
          ],
        },
        {
          id: "btnd",
          tag: "button",
          text: "Disabled",
          disabled: true,
          background: { color: "#2563eb" },
          styleRules: [
            rule(
              "d-h",
              { self: ["hover"] },
              { background: { color: "#1d4ed8" } },
            ),
            rule(
              "d-d",
              { self: ["disabled"] },
              { background: { color: "#94a3b8" }, filters: { opacity: 60 } },
            ),
          ],
        },
        {
          id: "cur",
          tag: "a",
          text: "Current page",
          href: "#home",
          ariaCurrent: "page",
          styleRules: [
            rule(
              "cur-c",
              { self: ["current"] },
              { typography: { color: "#dc2626" } },
            ),
          ],
        },
        {
          id: "cb",
          tag: "input",
          inputType: "checkbox",
          checked: true,
          styleRules: [
            rule(
              "cb-h",
              { self: ["hover"] },
              { outline: { width: px(2), style: "solid", color: "#2563eb" } },
            ),
            rule(
              "cb-c",
              { self: ["checked"] },
              { outline: { width: px(2), style: "solid", color: "#16a34a" } },
            ),
            rule(
              "cb-hc",
              { self: ["hover", "checked"] },
              { outline: { color: "#14532d" } },
            ),
          ],
        },
        {
          id: "em",
          tag: "input",
          inputType: "email",
          value: "not-an-email",
          styleRules: [
            rule(
              "em-f",
              { self: ["focus-visible"] },
              { outline: { width: px(2), style: "solid", color: "#2563eb" } },
            ),
            rule(
              "em-i",
              { self: ["invalid"] },
              { outline: { color: "#dc2626" } },
            ),
          ],
        },
        {
          id: "ph",
          tag: "input",
          inputType: "text",
          placeholder: "Your name",
          styleRules: [
            rule(
              "ph-p",
              { self: ["placeholder-shown"] },
              { background: { color: "#fef9c3" } },
            ),
          ],
        },
        {
          id: "pr",
          tag: "progress",
          styleRules: [
            rule(
              "pr-i",
              { self: ["indeterminate"] },
              { filters: { opacity: 50 } },
            ),
          ],
        },
        {
          id: "card",
          tag: "div",
          spacing: { padding: { top: 8, right: 8, bottom: 8, left: 8 } },
          styleRules: [
            rule(
              "card-fw",
              { self: ["focus-within"] },
              { background: { color: "#fef3c7" } },
            ),
          ],
          children: [
            {
              id: "img",
              tag: "img",
              src: "/icon.png",
              dimensions: {
                preferredWidth: 48,
                preferredHeight: 48,
                offsetX: 0,
                offsetY: 0,
              },
              styleRules: [
                rule(
                  "img-ph",
                  { ancestor: { scope: { kind: "parent" }, atom: "hover" } },
                  { transform: { scale: 1.5 } },
                ),
              ],
            },
            {
              id: "inner",
              tag: "button",
              text: "Inner",
              styleRules: [
                rule(
                  "in-f",
                  { self: ["focus"] },
                  { background: { color: "#e0f2fe" } },
                ),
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
                      styleRules: [
                        rule(
                          "td-p",
                          {
                            ancestor: {
                              scope: { kind: "profile", profile: "table" },
                              atom: "hover",
                            },
                          },
                          { typography: { color: "#7c3aed" } },
                        ),
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          id: "orph",
          tag: "p",
          text: "Orphaned",
          styleRules: [
            rule(
              "orph-c",
              { ancestor: { scope: { kind: "component" }, atom: "hover" } },
              { typography: { color: "#ff0000" } },
            ),
          ],
        },
        {
          id: "free",
          tag: "div",
          layoutMode: "free",
          dimensions: {
            preferredWidth: 600,
            preferredHeight: 220,
            offsetX: 0,
            offsetY: 0,
          },
          children: [
            {
              id: "fc",
              tag: "div",
              freeLayout: { x: 40, y: 40, width: 80, height: 60 },
              background: { color: "#c7d2fe" },
              styleRules: [
                rule("fc-h", { self: ["hover"] }, { transform: { scale: 2 } }),
              ],
            },
          ],
        },
      ],
    },
  ],
};

const node = (page: Page, id: string) =>
  page.locator(`${SURFACE} [data-node-id="${id}"]`).first();
const inspector = (page: Page) =>
  page.locator("[data-inspector-palette]").first();
const style = (page: Page, id: string, property: string) =>
  node(page, id).evaluate(
    (element, name) => getComputedStyle(element).getPropertyValue(name),
    property,
  );

async function shot(page: Page, browserName: string, name: string) {
  if (!process.env.LAYOUTRY_SCREENSHOTS || browserName !== "chromium") return;
  mkdirSync(SHOTS, { recursive: true });
  await page.mouse.move(2, 2);
  // Show the Styling part of the Inspector (state selector and categories).
  const styling = inspector(page).locator("[data-inspector-styling]");
  if ((await styling.count()) > 0)
    await styling.evaluate((element) =>
      element.scrollIntoView({ block: "start" }),
    );
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

async function chooseState(page: Page, label: string) {
  await inspector(page).getByLabel("Styling state").selectOption({ label });
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await gotoApp(page);
  await importDocument(page, fixture, "fc");
});

test("Preview: real browser states and the approved precedence", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Enter Preview" }).click();
  await expect(page.locator(`${SURFACE} [data-ly-force]`)).toHaveCount(0);

  // Hover (real pointer), and Active (pointer pressed).
  await node(page, "btn").hover();
  await expect
    .poll(() => style(page, "btn", "background-color"))
    .toBe(DARK_BLUE);
  await page.mouse.down();
  await expect
    .poll(() => style(page, "btn", "transform"))
    .toMatch(/^matrix\(0\.9, 0, 0, 0\.9/);
  await page.mouse.up();

  // Hover + Disabled: Disabled wins; its opacity applies too.
  await node(page, "btnd").hover();
  await expect.poll(() => style(page, "btnd", "background-color")).toBe(GRAY);
  await expect.poll(() => style(page, "btnd", "opacity")).toBe("0.6");

  // Current (aria-current) and Checked; Hover + Checked: the curated compound wins.
  await page.mouse.move(2, 2);
  await expect.poll(() => style(page, "cur", "color")).toBe("rgb(220, 38, 38)");
  await expect
    .poll(() => style(page, "cb", "outline-color"))
    .toBe("rgb(22, 163, 74)");
  await node(page, "cb").hover();
  await expect
    .poll(() => style(page, "cb", "outline-color"))
    .toBe("rgb(20, 83, 45)");

  // Placeholder-shown, Indeterminate (a progress without a value).
  await expect
    .poll(() => style(page, "ph", "background-color"))
    .toBe("rgb(254, 249, 195)");
  await expect.poll(() => style(page, "pr", "opacity")).toBe("0.5");

  // Focus-visible (keyboard) on the button; Invalid + Focus-visible on the field: Invalid wins the colour, the focus width still applies.
  await node(page, "btn").focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect.poll(() => style(page, "btn", "outline-width")).toBe("3px");
  await expect
    .poll(() => style(page, "btn", "outline-color"))
    .toBe("rgb(147, 197, 253)");
  await node(page, "em").focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect
    .poll(() => style(page, "em", "outline-color"))
    .toBe("rgb(220, 38, 38)");
  await expect.poll(() => style(page, "em", "outline-width")).toBe("2px");

  // Focus (inner button) and Focus-within (its card).
  await node(page, "inner").focus();
  await expect
    .poll(() => style(page, "inner", "background-color"))
    .toBe("rgb(224, 242, 254)");
  await expect
    .poll(() => style(page, "card", "background-color"))
    .toBe("rgb(254, 243, 199)");

  // Parent hover (card → image) and profile ancestor hover (list item → link).
  await node(page, "card").hover({ position: { x: 4, y: 4 } });
  await expect
    .poll(() => style(page, "img", "transform"))
    .toMatch(/^matrix\(1\.5, 0, 0, 1\.5/);
  // Profile ancestor: the cell follows its table (a great-grandparent, not its parent row).
  await node(page, "td").hover();
  await expect.poll(() => style(page, "td", "color")).toBe("rgb(124, 58, 237)");

  // The orphaned ancestor rule never applies.
  await expect
    .poll(() => style(page, "orph", "color"))
    .not.toBe("rgb(255, 0, 0)");
});

test("Design: real hover does nothing; the Inspector's state is simulated, on the element or its ancestor, and cleaned up", async ({
  page,
  browserName,
}) => {
  await node(page, "btn").hover();
  await expect.poll(() => style(page, "btn", "background-color")).toBe(BLUE);

  await node(page, "btn").click();
  await shot(page, browserName, "01-button-default");
  const statusBefore = await page
    .locator("[data-project-status]")
    .getAttribute("data-project-status");
  await chooseState(page, "Hover");
  await page.mouse.move(2, 2);
  await expect(node(page, "btn")).toHaveAttribute("data-ly-force", "hover");
  await expect
    .poll(() => style(page, "btn", "background-color"))
    .toBe(DARK_BLUE);
  // Choosing a state is not an edit.
  expect(
    await page
      .locator("[data-project-status]")
      .getAttribute("data-project-status"),
  ).toBe(statusBefore);
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
  await shot(page, browserName, "02-button-hover");
  await chooseState(page, "Focus visible");
  await expect.poll(() => style(page, "btn", "outline-width")).toBe("3px");
  await shot(page, browserName, "03-focus-visible-outline");
  await chooseState(page, "Default");
  await expect(page.locator(`${SURFACE} [data-ly-force]`)).toHaveCount(0);

  // Document-attribute states are truthful in Design without any simulation.
  // Design buttons are aria-disabled (so they stay selectable); Playwright counts that as "not enabled".
  await node(page, "btnd").click({ force: true });
  await expect.poll(() => style(page, "btnd", "background-color")).toBe(GRAY);
  await shot(page, browserName, "04-disabled");

  // Forcing Checked doesn't change the checked value; the compound simulates both atoms.
  await node(page, "cb").click();
  await chooseState(page, "Checked");
  await expect
    .poll(() => style(page, "cb", "outline-color"))
    .toBe("rgb(22, 163, 74)");
  expect(
    await node(page, "cb").evaluate(
      (element) => (element as HTMLInputElement).checked,
    ),
  ).toBe(true);
  await shot(page, browserName, "05-checked");
  await chooseState(page, "Hover + Checked");
  await expect(node(page, "cb")).toHaveAttribute(
    "data-ly-force",
    "hover checked",
  );
  await expect
    .poll(() => style(page, "cb", "outline-color"))
    .toBe("rgb(20, 83, 45)");
  await shot(page, browserName, "06-compound-hover-checked");

  // Parent hover: the force goes on the resolved ancestor (the card).
  await node(page, "img").click();
  await chooseState(page, "Parent hover");
  await expect(node(page, "card")).toHaveAttribute("data-ly-force", "hover");
  await expect
    .poll(() => style(page, "img", "transform"))
    .toMatch(/^matrix\(1\.5, 0, 0, 1\.5/);
  await shot(page, browserName, "07-ancestor-hover");

  // A selection change clears every forced attribute; Preview never has one.
  await node(page, "orph").click();
  await expect(page.locator(`${SURFACE} [data-ly-force]`)).toHaveCount(0);
  await expect(
    inspector(page).getByRole("status", { name: "Inactive styling" }),
  ).toBeVisible();
  await shot(page, browserName, "08-inactive-ancestor-notice");
  await node(page, "btn").click();
  await chooseState(page, "Hover");
  await page.getByRole("button", { name: "Enter Preview" }).click();
  await expect(page.locator(`${SURFACE} [data-ly-force]`)).toHaveCount(0);
});

test("multi-selection Mixed in a state, state CSS menu, dark theme", async ({
  page,
  browserName,
}) => {
  await node(page, "btn").click();
  await node(page, "cb").click({ modifiers: ["Shift"] });
  await chooseState(page, "Hover");
  // Hover outline only on the checkbox: the Outline colour differs → Mixed.
  await expect(
    inspector(page).getByLabel("Outline color", { exact: true }),
  ).toHaveAttribute("placeholder", "Mixed");
  await shot(page, browserName, "09-multi-selection-mixed");
  await node(page, "btn").click();
  await chooseState(page, "Hover");
  await inspector(page)
    .getByRole("button", { name: "Background CSS actions" })
    .click();
  await expect(
    page.getByRole("menuitem", { name: "Copy Background CSS" }),
  ).toBeVisible();
  await shot(page, browserName, "10-state-css-menu");
  await page.keyboard.press("Escape");
  await page.emulateMedia({ colorScheme: "dark" });
  await shot(page, browserName, "11-dark-theme-state");
});

test("Export reproduces the same state styling on its own, with no editor simulation", async ({
  page,
}) => {
  const exported = exportHtmlCss(fixture, {
    mode: "separate",
    title: "BC-17.5",
  });
  for (const file of exported.files)
    expect(file.content, file.path).not.toMatch(/data-ly-force/);
  const css =
    exported.files.find((file) => file.path.endsWith(".css"))?.content ?? "";
  const html = (
    exported.files.find((file) => file.path.endsWith(".html"))?.content ?? ""
  ).replace(/<link[^>]*stylesheet[^>]*>/, `<style>${css}</style>`);
  await page.setContent(html);
  const exportedStyle = (id: string, property: string) =>
    page
      .locator(`#${id}, [data-node-id="${id}"]`)
      .first()
      .evaluate(
        (element, name) => getComputedStyle(element).getPropertyValue(name),
        property,
      );
  // The exporter keeps the authored structure; find elements by text where they have no id.
  const byText = (text: string) =>
    page.getByText(text, { exact: true }).first();
  await byText("Save").hover();
  await expect
    .poll(() =>
      byText("Save").evaluate(
        (element) => getComputedStyle(element).backgroundColor,
      ),
    )
    .toBe(DARK_BLUE);
  await byText("Disabled").hover();
  await expect
    .poll(() =>
      byText("Disabled").evaluate(
        (element) => getComputedStyle(element).backgroundColor,
      ),
    )
    .toBe(GRAY);
  await expect
    .poll(() =>
      byText("Current page").evaluate(
        (element) => getComputedStyle(element).color,
      ),
    )
    .toBe("rgb(220, 38, 38)");
  await expect
    .poll(() =>
      page
        .locator('input[type="checkbox"]')
        .evaluate((element) => getComputedStyle(element).outlineColor),
    )
    .toBe("rgb(22, 163, 74)");
  await expect
    .poll(() =>
      page
        .locator('input[placeholder="Your name"]')
        .evaluate((element) => getComputedStyle(element).backgroundColor),
    )
    .toBe("rgb(254, 249, 195)");
  await expect
    .poll(() =>
      page
        .locator("progress")
        .evaluate((element) => getComputedStyle(element).opacity),
    )
    .toBe("0.5");
  void exportedStyle;
});

test("a Free drag measures the static geometry, not the simulated state; cancel and release restore it", async ({
  page,
}) => {
  await node(page, "fc").click();
  const staticBox = await node(page, "fc").boundingBox();
  if (!staticBox) throw new Error("no box");
  await chooseState(page, "Hover");
  await page.mouse.move(2, 2);
  await expect
    .poll(async () => (await node(page, "fc").boundingBox())?.width ?? 0)
    .toBeGreaterThan(staticBox.width * 1.5);

  // Pointer down: the simulation is gone before any measurement.
  const start = {
    x: staticBox.x + staticBox.width / 2,
    y: staticBox.y + staticBox.height / 2,
  };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  expect(await node(page, "fc").getAttribute("data-ly-force")).toBeNull();
  expect(Math.round((await node(page, "fc").boundingBox())?.width ?? 0)).toBe(
    Math.round(staticBox.width),
  );
  await page.mouse.move(start.x + 20, start.y + 10, { steps: 4 });
  await page.mouse.move(start.x + 40, start.y + 20, { steps: 4 });
  expect(Math.round((await node(page, "fc").boundingBox())?.width ?? 0)).toBe(
    Math.round(staticBox.width),
  );
  await page.keyboard.press("Escape");
  await page.mouse.up();
  // Cancelled: same place, and the simulation is back (the selection and state are unchanged).
  await expect
    .poll(async () =>
      Math.round((await node(page, "fc").boundingBox())?.width ?? 0),
    )
    .toBeGreaterThan(Math.round(staticBox.width * 1.5));
  await chooseState(page, "Default");
  const after = await node(page, "fc").boundingBox();
  expect(Math.round(after?.x ?? 0)).toBe(Math.round(staticBox.x));

  // A committed drag moves the element by the pointer delta (no jump from the simulated size).
  await chooseState(page, "Hover");
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 30, start.y, { steps: 6 });
  await page.mouse.move(start.x + 60, start.y, { steps: 6 });
  await page.mouse.up();
  await chooseState(page, "Default");
  const moved = await node(page, "fc").boundingBox();
  expect(Math.abs((moved?.x ?? 0) - staticBox.x - 60)).toBeLessThanOrEqual(8);
  expect(Math.round(moved?.width ?? 0)).toBe(Math.round(staticBox.width));
});
