import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { gotoApp } from "./support/gotoApp";
import { importDocument } from "./support/parityFixtures";
import { exportHtmlCss } from "../src/features/export/utils/exportHtmlCss";
import type { EditorElementNode } from "../src/features/editor/types/document";

/*
 * BC-17.4.1 — logical styling for NON-UNIFORM multi-selections, in a
 * real browser (run in Chromium, Firefox and WebKit): LTR/RTL mapping,
 * effective bulk comparison (computed logical padding), one-field bulk
 * edit with atomic Undo/Redo, Free-layout restrictions (Inspector and the
 * compiler's gating), save/reopen and export. Screenshots (Chromium,
 * LAYOUTRY_SCREENSHOTS=1) go to docs/reports/BC-17.4.1-screenshots/.
 */

const SHOTS = path.join("docs", "reports", "BC-17.4.1-screenshots");
const SURFACE = "[data-document-surface]";

const fixture: EditorElementNode = {
  id: "page-root",
  tag: "page",
  children: [
    {
      id: "wrap",
      tag: "section",
      children: [
        {
          id: "ltr",
          tag: "p",
          text: "Left to right",
          spacing: { marginLogical: { inlineStart: 4 }, padding: { left: 8 } },
        },
        {
          id: "rtlbox",
          tag: "section",
          dir: "rtl",
          children: [
            {
              id: "rtl",
              tag: "p",
              text: "Right to left",
              spacing: {
                marginLogical: { inlineStart: 20 },
                paddingLogical: { inlineStart: 8 },
              },
            },
          ],
        },
        {
          id: "free",
          tag: "div",
          layoutMode: "free",
          dimensions: {
            preferredWidth: 300,
            preferredHeight: 120,
            offsetX: 0,
            offsetY: 0,
          },
          spacing: { paddingLogical: { inlineStart: 30 } },
          children: [
            {
              id: "fc",
              tag: "p",
              text: "Free child",
              freeLayout: { x: 10, y: 10, width: 120, height: 30 },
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
const computed = (page: Page, id: string, property: string) =>
  node(page, id).evaluate(
    (element, name) => getComputedStyle(element).getPropertyValue(name),
    property,
  );
const spacingLogical = (page: Page) =>
  inspector(page)
    .locator('[data-inspector-category="spacing"]')
    .getByRole("group", { name: "Logical sides" });

async function selectBoth(page: Page, a: string, b: string) {
  await node(page, a).click();
  await node(page, b).click({ modifiers: ["Shift"] });
  await expect(
    inspector(page)
      .getByText(/^2 .*selected$/)
      .first(),
  ).toBeVisible();
}

async function ensureSpacingLogicalOpen(page: Page) {
  const toggle = inspector(page)
    .locator('[data-inspector-category="spacing"]')
    .getByRole("button", { name: "Logical sides", exact: true });
  if ((await toggle.getAttribute("aria-expanded")) !== "true")
    await toggle.click();
}

async function shot(
  page: Page,
  testName: string,
  name: string,
  browserName: string,
) {
  if (!process.env.LAYOUTRY_SCREENSHOTS || browserName !== "chromium") return;
  mkdirSync(SHOTS, { recursive: true });
  await spacingLogical(page).scrollIntoViewIfNeeded();
  await inspector(page).screenshot({ path: path.join(SHOTS, `${name}.png`) });
  void testName;
}

function savedDocument(page: Page): Promise<EditorElementNode> {
  return page.evaluate(
    () =>
      new Promise<EditorElementNode>((resolve, reject) => {
        const request = indexedDB.open("layoutry-projects");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const database = request.result;
          const all = database
            .transaction("documents")
            .objectStore("documents")
            .getAll();
          all.onsuccess = () => {
            database.close();
            resolve(JSON.parse(all.result[0].text).document);
          };
          all.onerror = () => reject(all.error);
        };
      }),
  );
}

async function save(page: Page) {
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await page.keyboard.press("Control+s");
  const dialog = page.getByRole("dialog", { name: "Save Project" });
  const saved = page.locator('[data-project-status="saved"]');
  await expect(dialog.or(saved)).toBeVisible();
  if (await dialog.isVisible()) {
    await dialog
      .getByRole("textbox", { name: "Project name" })
      .fill("BC-17.4.1");
    await dialog.getByRole("button", { name: "Save" }).click();
  }
  await expect(page.locator("[data-project-status]")).toHaveAttribute(
    "data-project-status",
    "saved",
  );
}

test.beforeEach(async ({ page }) => {
  await gotoApp(page);
  await importDocument(page, fixture, "fc");
});

test("LTR/RTL mapping, effective bulk comparison and a non-uniform bulk edit with atomic Undo/Redo, saved, reopened and exported", async ({
  page,
  browserName,
}, testInfo) => {
  // Mapping: margin-inline-start is the left in LTR, the right in RTL; padding likewise.
  await expect.poll(() => computed(page, "ltr", "margin-left")).toBe("4px");
  await expect.poll(() => computed(page, "rtl", "margin-right")).toBe("20px");
  await expect.poll(() => computed(page, "rtl", "padding-right")).toBe("8px");

  await selectBoth(page, "ltr", "rtl");
  await ensureSpacingLogicalOpen(page);
  if (process.env.LAYOUTRY_SCREENSHOTS && browserName === "chromium") {
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({
      path: path.join(SHOTS, "00-two-elements-selected.png"),
    });
  }
  // Different effective margins → Mixed; equal effective padding (physical left 8 in LTR, logical inline-start 8 in RTL) → one value.
  const margin = spacingLogical(page).getByLabel("Margin inline start", {
    exact: true,
  });
  await expect(margin).toHaveAttribute("placeholder", "Mixed");
  await expect(
    spacingLogical(page).getByLabel("Padding inline start", { exact: true }),
  ).toHaveValue("8");
  await shot(
    page,
    testInfo.title,
    "01-different-logical-values-mixed",
    browserName,
  );

  await margin.click();
  await margin.fill("16");
  await margin.press("Enter");
  await expect.poll(() => computed(page, "ltr", "margin-left")).toBe("16px");
  await expect.poll(() => computed(page, "rtl", "margin-right")).toBe("16px");
  await expect(margin).toHaveValue("16");
  // Only that field changed: the LTR element's physical padding is untouched.
  await expect.poll(() => computed(page, "ltr", "padding-left")).toBe("8px");
  await shot(page, testInfo.title, "02-after-shared-value", browserName);

  // One Undo restores both elements; Redo restores the whole edit.
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await page.keyboard.press("Control+z");
  await expect.poll(() => computed(page, "ltr", "margin-left")).toBe("4px");
  await expect.poll(() => computed(page, "rtl", "margin-right")).toBe("20px");
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(() => computed(page, "ltr", "margin-left")).toBe("16px");
  await expect.poll(() => computed(page, "rtl", "margin-right")).toBe("16px");

  await save(page);
  const saved = await savedDocument(page);
  const find = (
    root: EditorElementNode,
    id: string,
  ): EditorElementNode | undefined =>
    root.id === id
      ? root
      : (root.children ?? []).map((child) => find(child, id)).find(Boolean);
  expect(find(saved, "ltr")?.spacing).toEqual({
    marginLogical: { inlineStart: 16 },
    padding: { left: 8 },
  });
  expect(find(saved, "rtl")?.spacing).toEqual({
    marginLogical: { inlineStart: 16 },
    paddingLogical: { inlineStart: 8 },
  });
  const exported = exportHtmlCss(saved, {
    mode: "separate",
    title: "BC-17.4.1",
  });
  const css =
    exported.files.find((file) => file.path.endsWith(".css"))?.content ?? "";
  expect(css.match(/margin-inline-start: 16px/g)?.length).toBe(2);
  // The Free container's logical padding is not printed (Free layout stays physical).
  expect(css).not.toMatch(/padding-inline-start: 30px/);

  // Reopen from the library: the canvas renders the saved values.
  await page.reload();
  await gotoApp(page);
  await page.keyboard.press("ControlOrMeta+o");
  const library = page.getByRole("dialog", { name: "Open Project" });
  await library
    .getByRole("button", { name: /^Open (BC-02\.5 parity|BC-17\.4\.1)$/ })
    .first()
    .click();
  await expect(library).toBeHidden();
  await expect.poll(() => computed(page, "ltr", "margin-left")).toBe("16px");
  await expect.poll(() => computed(page, "rtl", "margin-right")).toBe("16px");
});

test("Free layout: logical margins aren't offered when a Free child is selected; a Free container's logical padding doesn't render", async ({
  page,
}) => {
  await expect.poll(() => computed(page, "free", "padding-left")).toBe("0px");
  await selectBoth(page, "ltr", "fc");
  await ensureSpacingLogicalOpen(page);
  await expect(
    spacingLogical(page).getByLabel("Margin inline start", { exact: true }),
  ).toHaveCount(0);
  await expect(spacingLogical(page).getByRole("note").first()).toContainText(
    "Not every selected element offers this",
  );
  // Padding is still offered (neither element is a Free container).
  await expect(
    spacingLogical(page).getByLabel("Padding inline start", { exact: true }),
  ).toBeVisible();
});
