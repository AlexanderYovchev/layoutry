import { expect, test, type Page } from "@playwright/test";
import { gotoApp } from "./support/gotoApp";
import { importDocument } from "./support/parityFixtures";
import type { EditorElementNode } from "../src/features/editor/types/document";

/*
 * BC-17.7.B — the Stage B typography subsections in the real Inspector
 * (Chromium): at the Inspector's narrowest width nothing scrolls sideways or
 * leaves the panel; the controls are reachable and operable by keyboard;
 * a live text-shadow draft cancelled with Escape restores the exact
 * rendering and leaves no Undo step; changing the selection mid-draft never
 * writes into the newly selected element.
 */

const SURFACE = "[data-document-surface]";
const inspector = (page: Page) =>
  page.getByRole("complementary", { name: "Inspector panel" });
const canvas = (page: Page, id: string) =>
  page.locator(`${SURFACE} [data-node-id="${id}"]`);
const DOCUMENT: EditorElementNode = {
  id: "page-root",
  tag: "page",
  children: [
    {
      id: "p1",
      tag: "p",
      text: "First paragraph",
      typography: {
        textShadow: [
          {
            id: "s1",
            enabled: true,
            offsetX: { value: 1, unit: "px" },
            offsetY: { value: 1, unit: "px" },
            color: "#ff0000",
          },
        ],
      },
    },
    { id: "p2", tag: "p", text: "Second paragraph" },
  ],
};
/** A subsection header by its exact label ("Text" must not match "Text shadow"). */
const subsection = (page: Page, name: string) =>
  inspector(page)
    .locator("h4 button[aria-expanded]")
    .filter({ has: page.locator(`text="${name}"`) });
const shadowOf = (page: Page, id: string) =>
  canvas(page, id).evaluate((element) => getComputedStyle(element).textShadow);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await gotoApp(page);
  await importDocument(page, DOCUMENT, "p2");
});

test("at the Inspector's narrowest width every Stage B subsection stays inside the panel, with no sideways scroll", async ({
  page,
}) => {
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
  await canvas(page, "p1").click();
  for (const name of [
    "Text",
    "Decoration",
    "Font features",
    "Text shadow",
    "Direction & writing mode",
  ]) {
    const header = subsection(page, name);
    if ((await header.getAttribute("aria-expanded")) !== "true")
      await header.click();
  }
  const overflow = await inspector(page).evaluate((root) => {
    const bounds = root.getBoundingClientRect();
    const scrollers = [root, ...root.querySelectorAll("*")].filter(
      (element) =>
        element.scrollWidth > element.clientWidth + 1 &&
        ["auto", "scroll"].includes(getComputedStyle(element).overflowX),
    ).length;
    const outside = [...root.querySelectorAll("select, input, button")]
      .filter((element) => (element as HTMLElement).offsetParent !== null)
      .filter(
        (element) => element.getBoundingClientRect().right > bounds.right + 0.5,
      )
      .map(
        (element) => element.getAttribute("aria-label") ?? element.textContent,
      );
    return { scrollers, outside };
  });
  expect(overflow).toEqual({ scrollers: 0, outside: [] });
});

test("keyboard: the subsection header and its selects are reachable and operable without a pointer", async ({
  page,
}) => {
  await canvas(page, "p2").click();
  const header = subsection(page, "Text");
  await header.focus();
  await page.keyboard.press("Enter");
  await expect(header).toHaveAttribute("aria-expanded", "true");
  const transform = inspector(page).getByRole("combobox", {
    name: "Transform",
  });
  await transform.focus();
  await expect(transform).toBeFocused();
  await transform.selectOption("uppercase");
  await expect
    .poll(() =>
      canvas(page, "p2").evaluate(
        (element) => getComputedStyle(element).textTransform,
      ),
    )
    .toBe("uppercase");
});

test("a live text-shadow draft: Escape restores the exact rendering with no Undo step; a selection change never writes into the new element", async ({
  page,
}) => {
  await canvas(page, "p1").click();
  await subsection(page, "Text shadow").click();
  const before = await shadowOf(page, "p1");
  const undo = page.getByRole("button", { name: "Undo" });
  const undoDisabledBefore = await undo.isDisabled().catch(() => true);
  const offsetX = inspector(page).getByRole("spinbutton", {
    name: "Text shadow offset x",
  });
  await offsetX.click();
  await offsetX.fill("9");
  await expect.poll(() => shadowOf(page, "p1")).not.toBe(before);
  await page.keyboard.press("Escape");
  await expect.poll(() => shadowOf(page, "p1")).toBe(before);
  expect(await undo.isDisabled().catch(() => true)).toBe(undoDisabledBefore);

  // Mid-draft selection change: the draft belongs to p1 (resolved by its own session), never to p2.
  await offsetX.click();
  await offsetX.fill("7");
  await canvas(page, "p2").click();
  expect(await shadowOf(page, "p2")).toBe("none");
});
