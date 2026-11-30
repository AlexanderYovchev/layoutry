import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { gotoApp } from "./support/gotoApp";
import { importDocument } from "./support/parityFixtures";
import { exportHtmlCss } from "../src/features/export/utils/exportHtmlCss";
import type { EditorElementNode } from "../src/features/editor/types/document";

/*
 * BC-17.4 — the unified CSS Inspector in a real browser (Chromium):
 * category navigation, remembered expansion across a reload, property
 * search, keyboard use, the Logical sides disclosure and logical
 * authoring, Language & direction, counter authoring, multi-selection,
 * save/reopen and export of the newly authorable settings, the narrowest
 * Inspector width and the dark theme. Screenshots of the running app go to
 * docs/reports/BC-17.4-screenshots/ (LAYOUTRY_SCREENSHOTS=1).
 */

const SHOTS = path.join("docs", "reports", "BC-17.4-screenshots");
const SURFACE = "[data-document-surface]";
const px = (value: number) => ({ value, unit: "px" as const });

const fixture: EditorElementNode = {
  id: "page-root",
  tag: "page",
  children: [
    {
      id: "wrap",
      tag: "section",
      background: { color: "#f1f5f9" },
      spacing: { padding: { top: 16, right: 16, bottom: 16, left: 16 } },
      border: { top: { width: px(1), style: "solid", color: "#94a3b8" } },
      children: [
        {
          id: "title",
          tag: "h2",
          text: "Unified Inspector",
          typography: { color: "#1e293b" },
        },
        {
          id: "para",
          tag: "p",
          text: "A paragraph to style.",
          spacing: { margin: { left: 4 } },
        },
        {
          id: "para2",
          tag: "p",
          text: "Another paragraph.",
          spacing: { margin: { left: 4 } },
        },
        { id: "prog", tag: "progress", progressValue: 40, progressMax: 100 },
      ],
    },
  ],
};

const node = (page: Page, id: string) =>
  page.locator(`${SURFACE} [data-node-id="${id}"]`).first();
const inspector = (page: Page) =>
  page.locator("[data-inspector-palette]").first();
const category = (page: Page, name: string) =>
  inspector(page)
    .getByRole("button", { name, exact: true })
    .and(page.locator("[aria-expanded]"));

async function open(page: Page) {
  await gotoApp(page);
  await importDocument(page, fixture, "prog");
}

async function selectNode(page: Page, id: string, shift = false) {
  await node(page, id).click({ modifiers: shift ? ["Shift"] : undefined });
}

async function shot(page: Page, name: string) {
  if (!process.env.LAYOUTRY_SCREENSHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await inspector(page).screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

async function ensureExpanded(page: Page, name: string) {
  const header = category(page, name);
  if ((await header.getAttribute("aria-expanded")) !== "true")
    await header.click();
}

async function commitNumber(page: Page, label: string, value: string) {
  const field = inspector(page).getByLabel(label, { exact: true });
  await field.click();
  await field.press("Control+a");
  await page.keyboard.type(value);
  await page.keyboard.press("Enter");
}

const computed = (page: Page, id: string, property: string) =>
  node(page, id).evaluate(
    (element, name) => getComputedStyle(element).getPropertyValue(name),
    property,
  );

async function saveProject(page: Page) {
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await page.keyboard.press("Control+s");
  const dialog = page.getByRole("dialog", { name: "Save Project" });
  const saved = page.locator('[data-project-status="saved"]');
  await expect(dialog.or(saved)).toBeVisible();
  if (await dialog.isVisible()) {
    await dialog.getByRole("textbox", { name: "Project name" }).fill("BC-17.4");
    await dialog.getByRole("button", { name: "Save" }).click();
  }
  await expect(page.locator("[data-project-status]")).toHaveAttribute(
    "data-project-status",
    "saved",
  );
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

const find = (
  root: EditorElementNode,
  id: string,
): EditorElementNode | undefined =>
  root.id === id
    ? root
    : (root.children ?? []).map((child) => find(child, id)).find(Boolean);

test("frame, search, remembered expansion across a reload, keyboard", async ({
  page,
}) => {
  await open(page);
  await selectNode(page, "para");
  await expect(
    inspector(page).getByRole("heading", {
      name: "Component properties",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    inspector(page).getByRole("heading", { name: "Styling", exact: true }),
  ).toBeVisible();
  const order = await inspector(page)
    .locator("[data-inspector-category]")
    .evaluateAll((sections) =>
      sections.map((section) =>
        section.getAttribute("data-inspector-category"),
      ),
    );
  expect(order).toEqual([
    "layout",
    "size",
    "spacing",
    "typography",
    "fill",
    "borders",
    "effects",
    "transform",
    "motion",
    "counters",
  ]);
  await shot(page, "01-text-element");
  await inspector(page)
    .getByRole("heading", { name: "Styling", exact: true })
    .scrollIntoViewIfNeeded();
  await inspector(page)
    .locator("[data-inspector-styling]")
    .evaluate((element) => element.scrollIntoView({ block: "start" }));
  await shot(page, "01b-text-element-styling");

  // Collapse Typography: its controls unmount; nothing becomes unsaved.
  const before = await page
    .locator("[data-project-status]")
    .getAttribute("data-project-status");
  await category(page, "Typography").click();
  await expect(
    inspector(page).getByLabel("Font size", { exact: true }),
  ).toHaveCount(0);
  expect(
    await page
      .locator("[data-project-status]")
      .getAttribute("data-project-status"),
  ).toBe(before);

  // Remembered for the viewer: a fresh app in the same browser profile (as after a restart) reads the same storage.
  await page.reload();
  await gotoApp(page);
  await page.keyboard.press("ControlOrMeta+o");
  const library = page.getByRole("dialog", { name: "Open Project" });
  await library
    .getByRole("button", { name: /^Open BC-02\.5 parity$/ })
    .first()
    .click();
  await expect(library).toBeHidden();
  await selectNode(page, "para");
  await expect(category(page, "Typography")).toHaveAttribute(
    "aria-expanded",
    "false",
  );

  // Search reveals the logical field temporarily; Escape restores the view.
  const search = inspector(page).getByRole("searchbox", {
    name: "Search properties",
  });
  await search.fill("margin-inline-start");
  await expect(
    inspector(page).getByLabel("Margin inline start", { exact: true }),
  ).toBeVisible();
  await expect(
    inspector(page).locator("[data-inspector-category]"),
  ).toHaveCount(1);
  await shot(page, "05-property-search");
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await expect(category(page, "Typography")).toHaveAttribute(
    "aria-expanded",
    "false",
  );

  // Keyboard: tab from the search box reaches a category header; Enter toggles it.
  await search.focus();
  let reached = false;
  for (let index = 0; index < 12 && !reached; index += 1) {
    await page.keyboard.press("Tab");
    reached = await page.evaluate(
      () =>
        document.activeElement?.closest("[data-inspector-category]") !== null &&
        document.activeElement?.hasAttribute("aria-expanded") === true,
    );
  }
  expect(reached).toBe(true);
  const focusedName = await page.evaluate(
    () => document.activeElement?.textContent ?? "",
  );
  const header = category(page, focusedName.trim());
  const was = await header.getAttribute("aria-expanded");
  await page.keyboard.press("Enter");
  await expect(header).toHaveAttribute(
    "aria-expanded",
    was === "true" ? "false" : "true",
  );
  await category(page, "Typography").click();
});

test("logical spacing, dir and counters: rendered on the Canvas, saved, reopened and exported; one Undo each", async ({
  page,
}) => {
  await open(page);
  await selectNode(page, "para");

  // Logical margin (opening the disclosure writes nothing).
  await inspector(page)
    .locator('[data-inspector-category="spacing"]')
    .getByRole("button", { name: "Logical sides", exact: true })
    .click();
  await commitNumber(page, "Margin inline start", "24");
  await expect.poll(() => computed(page, "para", "margin-left")).toBe("24px");
  await expect(
    inspector(page).getByRole("list", {
      name: "Physical and logical collisions",
    }),
  ).toContainText("Margin left is overridden by margin inline start");
  await shot(page, "06-logical-controls");

  // dir=rtl: the logical margin moves to the right, the attribute is rendered, no CSS direction is written.
  await inspector(page)
    .getByLabel("Text direction (dir)", { exact: true })
    .selectOption("rtl");
  await expect(node(page, "para")).toHaveAttribute("dir", "rtl");
  await expect.poll(() => computed(page, "para", "margin-right")).toBe("24px");
  await expect(
    inspector(page).getByRole("list", {
      name: "Physical and logical collisions",
    }),
  ).toHaveCount(0);

  // Counters: a definition, then an increment on this element.
  await ensureExpanded(page, "Counters & Content");
  await inspector(page).getByLabel("New counter name").fill("Steps");
  await inspector(page).getByLabel("New counter name").press("Enter");
  await inspector(page).getByRole("button", { name: "Add increment" }).click();
  await expect
    .poll(() => computed(page, "para", "counter-increment"))
    .toBe("c-steps 1");
  await shot(page, "07-counters");

  // Undo removes exactly the last action.
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await page.keyboard.press("Control+z");
  await expect
    .poll(() => computed(page, "para", "counter-increment"))
    .toBe("none");
  await page.keyboard.press("Control+Shift+z");
  await expect
    .poll(() => computed(page, "para", "counter-increment"))
    .toBe("c-steps 1");

  await saveProject(page);
  const saved = find(await savedDocument(page), "para");
  expect(saved?.spacing).toEqual({
    margin: { left: 4 },
    marginLogical: { inlineStart: 24 },
  });
  expect(saved?.dir).toBe("rtl");
  expect(saved?.counters?.increment?.[0].value).toBe(1);

  const exported = exportHtmlCss(await savedDocument(page), {
    mode: "separate",
    title: "BC-17.4",
  });
  const css =
    exported.files.find((file) => file.path.endsWith(".css"))?.content ?? "";
  const html =
    exported.files.find((file) => file.path.endsWith(".html"))?.content ?? "";
  expect(css).toMatch(/margin-inline-start: 24px/);
  expect(css).toMatch(/counter-increment: c-steps 1/);
  expect(css).not.toMatch(/(^|[^-])direction:/m);
  expect(html).toMatch(/dir="rtl"/);

  // Reopen through the project library after a reload: the canvas renders the saved settings.
  await page.reload();
  await gotoApp(page);
  await page.keyboard.press("ControlOrMeta+o");
  const library = page.getByRole("dialog", { name: "Open Project" });
  await library
    .getByRole("button", { name: /^Open (BC-02\.5 parity|BC-17\.4)$/ })
    .first()
    .click();
  await expect(library).toBeHidden();
  await expect(node(page, "para")).toHaveAttribute("dir", "rtl");
  await expect.poll(() => computed(page, "para", "margin-right")).toBe("24px");
  await expect
    .poll(() => computed(page, "para", "counter-increment"))
    .toBe("c-steps 1");
});

test("multi-selection: shared categories, Reset all styling is one Undo step for every element", async ({
  page,
}) => {
  await open(page);
  await selectNode(page, "para");
  await selectNode(page, "para2", true);
  await expect(
    inspector(page).getByText("2 Paragraphs selected"),
  ).toBeVisible();
  await expect(category(page, "Spacing")).toBeVisible();
  await shot(page, "04-multi-selection");
  await inspector(page)
    .getByRole("button", { name: "Reset all styling" })
    .click();
  await expect.poll(() => computed(page, "para", "margin-left")).toBe("0px");
  await expect.poll(() => computed(page, "para2", "margin-left")).toBe("0px");
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await page.keyboard.press("Control+z");
  await expect.poll(() => computed(page, "para", "margin-left")).toBe("4px");
  await expect.poll(() => computed(page, "para2", "margin-left")).toBe("4px");
});

test("container and Progress Bar views; narrowest width and dark theme without horizontal overflow", async ({
  page,
}) => {
  await open(page);
  await selectNode(page, "wrap");
  await expect(category(page, "Layout")).toBeVisible();
  await shot(page, "02-container");
  await selectNode(page, "prog");
  await expect(
    inspector(page).getByRole("button", { name: "Progress", exact: true }),
  ).toBeVisible();
  await shot(page, "03-progress-bar");

  await page.emulateMedia({ colorScheme: "dark" });
  await selectNode(page, "para");
  await inspector(page)
    .locator('[data-inspector-category="spacing"]')
    .getByRole("button", { name: "Logical sides", exact: true })
    .click();
  await shot(page, "08-dark-theme");

  const handle = page.getByRole("separator", {
    name: "Resize Inspector Panel",
  });
  const box = await handle.boundingBox();
  if (!box) throw new Error("resize handle not visible");
  await page.mouse.move(box.x + box.width / 2, box.y + 300);
  await page.mouse.down();
  await page.mouse.move(1599, box.y + 300, { steps: 10 });
  await page.mouse.up();
  await expect(handle).toHaveAttribute(
    "aria-valuenow",
    (await handle.getAttribute("aria-valuemin")) ?? "",
  );
  await page.emulateMedia({ colorScheme: "light" });
  for (const name of ["Border & Corners", "Counters & Content", "Size"])
    await ensureExpanded(page, name);
  for (const toggle of await inspector(page)
    .getByRole("button", { name: "Logical sides", exact: true })
    .all())
    if ((await toggle.getAttribute("aria-expanded")) !== "true")
      await toggle.click();
  // Scroll containers that could scroll sideways (truncated labels hide overflow by design and don't count).
  const sideways = await inspector(page).evaluate(
    (panel) =>
      [panel, ...panel.querySelectorAll("*")].filter(
        (element) =>
          element.scrollWidth > element.clientWidth + 1 &&
          ["auto", "scroll"].includes(getComputedStyle(element).overflowX),
      ).length,
  );
  if (sideways !== 0)
    console.log(
      await inspector(page).evaluate((panel) =>
        [panel, ...panel.querySelectorAll("*")]
          .filter(
            (element) =>
              element.scrollWidth > element.clientWidth + 1 &&
              ["auto", "scroll"].includes(getComputedStyle(element).overflowX),
          )
          .map(
            (element) =>
              `${element.tagName}.${element.className} ${element.scrollWidth}/${element.clientWidth}`,
          )
          .concat(
            [...panel.querySelectorAll("*")]
              .filter(
                (element) =>
                  element.getBoundingClientRect().right >
                    panel.getBoundingClientRect().right + 1 &&
                  element.getBoundingClientRect().width > 0,
              )
              .slice(0, 6)
              .map(
                (element) =>
                  `WIDE ${element.tagName} ${(element.getAttribute("aria-label") ?? element.textContent ?? "").slice(0, 40)} w=${Math.round(element.getBoundingClientRect().width)}`,
              ),
          ),
      ),
    );
  expect(sideways).toBe(0);
  // Nothing sticks out past the panel's right edge.
  const overflowing = await inspector(page).evaluate((panel) => {
    const right = panel.getBoundingClientRect().right + 1;
    return [...panel.querySelectorAll("button, input, select, label")].filter(
      (element) => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.right > right;
      },
    ).length;
  });
  expect(overflowing).toBe(0);
  await shot(page, "09-narrow-width");
});
