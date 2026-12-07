import fs from "node:fs";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { gotoApp } from "./support/gotoApp";
import { importDocument } from "./support/parityFixtures";
import { exportHtmlCss } from "../src/features/export/utils/exportHtmlCss";
import type { EditorElementNode } from "../src/features/editor/types/document";
import type { StyleRule } from "../src/features/editor/types/styleRules";

/*
 * BC-17.7.B.2.1 — Chromium, Firefox and WebKit × Design / Preview / standalone Export:
 * - B2-QA-02: ::after line clamp — a Block generated box clamps (against an
 *   unclamped twin); an inline one is never clamped; a Hover clamp stands
 *   aside completely while Active's inline display wins and recovers after;
 *   the originating element's own styling never changes (display, clamp,
 *   overflow, its own text) and no supporting declaration remains.
 * - B2-QA-03: white-space: nowrap on a wrapping TEXT AREA placeholder (newly
 *   offered there), pixels against a twin that wraps. (A text-area placeholder
 *   already keeps runs of spaces by default, so the visible difference is the
 *   wrapping.)
 * Evidence: test-results/bc17-7-b21/<browser>.json (copied to docs/reports/BC-17.7.B.2.1-evidence/browser/).
 */

const SURFACE = "[data-document-surface]";
const OUT = path.join("test-results", "bc17-7-b21");
const px = (value: number) => ({ value, unit: "px" as const });
/** Generated text holds at most 200 characters in total. */
const LONG =
  "Generated text long enough to wrap onto several lines inside this narrow box, and then a few more lines of it, so that a two-line clamp visibly cuts it short. End.";
const TYPE = { fontSize: px(24), lineHeight: px(30) };
/** Wraps over several lines in a text area (its default placeholder white-space wraps; `nowrap` keeps one line). */
const TEXTAREA_PLACEHOLDER =
  "Placeholder text long enough to wrap onto several lines inside this text area, and then some more words so the default wrapping is clearly visible against a single unwrapped line here.";

const after = (
  id: string,
  groups: StyleRule["groups"],
  condition: StyleRule["condition"] = {},
): StyleRule => ({
  id,
  target: "after",
  condition,
  groups,
  ...(Object.keys(condition).length === 0
    ? {
        content: {
          kind: "parts" as const,
          parts: [{ kind: "text" as const, text: LONG }],
        },
      }
    : {}),
});
const host = (id: string, styleRules: StyleRule[]): EditorElementNode => ({
  id,
  htmlId: id,
  tag: "p",
  text: "Host",
  styleRules,
});

const DOCUMENT: EditorElementNode = {
  id: "page-root",
  tag: "page",
  children: [
    host("blk", [
      after("blk-r", {
        display: { display: "block" },
        typography: { ...TYPE, lineClamp: 2 },
      }),
    ]),
    host("blk-twin", [
      after("blk-twin-r", { display: { display: "block" }, typography: TYPE }),
    ]),
    host("inl", [after("inl-r", { typography: { ...TYPE, lineClamp: 2 } })]),
    host("inl-twin", [after("inl-twin-r", { typography: TYPE })]),
    host("cond", [
      after("cond-d", { display: { display: "block" }, typography: TYPE }),
      after("cond-h", { typography: { lineClamp: 2 } }, { self: ["hover"] }),
      after("cond-a", { display: { display: "inline" } }, { self: ["active"] }),
    ]),
    {
      id: "ta",
      htmlId: "ta",
      tag: "textarea",
      placeholder: TEXTAREA_PLACEHOLDER,
      styleRules: [
        {
          id: "ta-r",
          target: "placeholder",
          condition: {},
          groups: {
            typography: {
              color: "#202020",
              fontSize: px(28),
              whiteSpace: "nowrap",
            },
          },
        },
      ],
    },
    {
      id: "ta-twin",
      htmlId: "ta-twin",
      tag: "textarea",
      placeholder: TEXTAREA_PLACEHOLDER,
      styleRules: [
        {
          id: "ta-twin-r",
          target: "placeholder",
          condition: {},
          groups: { typography: { color: "#202020", fontSize: px(28) } },
        },
      ],
    },
  ],
};

type Locate = (id: string) => Locator;

async function box(at: Locate, id: string) {
  return at(id).evaluate((element) => {
    const own = getComputedStyle(element);
    const generated = getComputedStyle(element, "::after");
    return {
      height: Math.round(element.getBoundingClientRect().height),
      after: {
        clamp: generated.getPropertyValue("-webkit-line-clamp"),
        overflow: generated.overflow,
        orient: generated.getPropertyValue("-webkit-box-orient"),
      },
      host: {
        display: own.display,
        clamp: own.getPropertyValue("-webkit-line-clamp"),
        overflow: own.overflow,
        text: element.firstChild?.textContent ?? "",
      },
    };
  });
}
type Box = Awaited<ReturnType<typeof box>>;
const HOST = {
  display: "block",
  clamp: "none",
  overflow: "visible",
  text: "Host",
};
const expectHostUntouched = (b: Box, label: string) =>
  expect(b.host, `${label}: originating element untouched`).toEqual(HOST);

async function staticChecks(page: Page, at: Locate, label: string) {
  const blk = await box(at, "blk");
  const blkTwin = await box(at, "blk-twin");
  expect(blk.after.clamp, `${label} block ::after clamp`).toBe("2");
  expect(
    blkTwin.height - blk.height,
    `${label} block ::after clamped`,
  ).toBeGreaterThanOrEqual(30);
  const inl = await box(at, "inl");
  const inlTwin = await box(at, "inl-twin");
  expect(inl.after.clamp, `${label} inline ::after never clamped`).toBe("none");
  expect(inl.height).toBe(inlTwin.height);
  for (const [name, b] of Object.entries({ blk, inl }))
    expectHostUntouched(b, `${label} ${name}`);
  fs.mkdirSync(OUT, { recursive: true });
  const ta = await at("ta").screenshot({
    path: path.join(OUT, `${label}-ta.png`),
  });
  const taTwin = await at("ta-twin").screenshot({
    path: path.join(OUT, `${label}-ta-twin.png`),
  });
  const placeholderWhiteSpace = !ta.equals(taTwin);
  const computedWhiteSpace = await at("ta").evaluate(
    (element) => getComputedStyle(element, "::placeholder").whiteSpace,
  );
  fs.writeFileSync(
    path.join(OUT, `${label}-ta.json`),
    JSON.stringify({ placeholderWhiteSpace, computedWhiteSpace }),
  );
  expect(
    placeholderWhiteSpace,
    `${label} text-area placeholder white-space`,
  ).toBe(true);
  return { blk, blkTwin, inl, inlTwin, placeholderWhiteSpace };
}

/** Real pointer: rest → hover (clamped) → press (Active's inline wins: nothing) → release (clamped) → leave. */
async function pointerCycle(page: Page, at: Locate) {
  const states: Record<string, Box> = {};
  await page.mouse.move(0, 0);
  states.rest = await box(at, "cond");
  await at("cond").hover({ position: { x: 5, y: 5 } });
  await page.waitForTimeout(50);
  states.hover = await box(at, "cond");
  await page.mouse.down();
  await page.waitForTimeout(50);
  states.active = await box(at, "cond");
  await page.mouse.up();
  await page.waitForTimeout(50);
  states.released = await box(at, "cond");
  await page.mouse.move(0, 0);
  await page.waitForTimeout(50);
  states.left = await box(at, "cond");
  expect(states.rest.after.clamp).toBe("none");
  expect(states.hover.after.clamp, "hover: clamped").toBe("2");
  expect(states.rest.height - states.hover.height).toBeGreaterThanOrEqual(30);
  expect(states.active.after.clamp, "active inline wins: no clamp").toBe(
    "none",
  );
  expect(states.active.after.overflow, "no residual overflow").toBe("visible");
  expect(states.active.after.orient, "no residual box orientation").not.toBe(
    "vertical",
  );
  expect(states.released.after.clamp, "recovers").toBe("2");
  expect(states.left.after.clamp).toBe("none");
  for (const [name, b] of Object.entries(states)) expectHostUntouched(b, name);
  return states;
}

test("BC-17.7.B.2.1: ::after line clamp and text-area placeholder white-space — Design, Preview, Export", async ({
  page,
  browserName,
}) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1600, height: 2000 });
  await gotoApp(page);
  await importDocument(page, DOCUMENT, "ta-twin");
  const canvas: Locate = (id) =>
    page.locator(`${SURFACE} [data-node-id="${id}"]`);
  const evidence: Record<string, unknown> = { browserName };

  // Design: static + forced states on the conditional host.
  await page.mouse.move(0, 0);
  evidence.design = await staticChecks(page, canvas, `${browserName}-design`);
  await canvas("cond").click({ position: { x: 3, y: 3 } });
  const state = page.getByLabel("Styling state");
  await state.selectOption({ label: "Hover" });
  await expect
    .poll(async () => (await box(canvas, "cond")).after.clamp)
    .toBe("2");
  const designHover = await box(canvas, "cond");
  await state.selectOption({ label: "Active" });
  await expect
    .poll(async () => (await box(canvas, "cond")).after.clamp)
    .toBe("none");
  const designActive = await box(canvas, "cond");
  expect(designActive.after.overflow).toBe("visible");
  await state.selectOption({ label: "Default" });
  await expect
    .poll(async () => (await box(canvas, "cond")).after.clamp)
    .toBe("none");
  for (const [name, b] of Object.entries({ designHover, designActive }))
    expectHostUntouched(b, name);
  evidence.designStates = { designHover, designActive };
  await page.mouse.click(5, 5);

  // Preview (real pointer).
  await page.getByRole("button", { name: "Enter Preview" }).click();
  await expect(
    page.getByRole("button", { name: "Exit Preview" }),
  ).toBeVisible();
  await page.mouse.move(0, 0);
  evidence.preview = await staticChecks(page, canvas, `${browserName}-preview`);
  evidence.previewCycle = await pointerCycle(page, canvas);

  // Export (standalone, real pointer).
  const exported = exportHtmlCss(DOCUMENT, {
    mode: "standalone",
    title: "Stage B.2.1",
  });
  expect(exported.ok).toBe(true);
  const exportPage = await page.context().newPage();
  await exportPage.setViewportSize({ width: 1600, height: 2000 });
  await exportPage.setContent(exported.files[0].content);
  const byId: Locate = (id) => exportPage.locator(`#${id}`);
  await exportPage.mouse.move(0, 0);
  evidence.export = await staticChecks(exportPage, byId, `${browserName}-export`);
  evidence.exportCycle = await pointerCycle(exportPage, byId);

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(
    path.join(OUT, `${browserName}.json`),
    JSON.stringify(evidence, null, 1),
  );
});
