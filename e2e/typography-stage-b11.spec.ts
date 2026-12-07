import fs from "node:fs";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { gotoApp } from "./support/gotoApp";
import { importDocument } from "./support/parityFixtures";
import { exportHtmlCss } from "../src/features/export/utils/exportHtmlCss";
import { createElementNode } from "../src/features/editor/factories/elementFactories";
import type { EditorElementNode } from "../src/features/editor/types/document";
import type { StyleRule } from "../src/features/editor/types/styleRules";

/*
 * BC-17.7.B.1.1 — the remaining browser evidence (Chromium, Firefox, WebKit ×
 * Design / Preview / Export):
 * - B1-QA-01: the line clamp follows the WINNING display. Case A: Default
 *   Block, Hover clamp 2, Parent-hover inline (ranked below Hover), Active
 *   Block (ranked above). Case B: Default Inline-block, Hover clamp 2,
 *   Active Block. Real pointer in Preview/Export: activation, deactivation
 *   and recovery measured as rendered height.
 * - B1-QA-03: real Resource-panel compositions (createElementNode: Basic
 *   card, Stat card) inside a typed section and nested inside each other;
 *   a really disabled button whose Disabled rule reaches its generated
 *   content (only links and buttons can be disabled, and neither holds
 *   child elements — no element ancestor can be disabled);
 *   select, textarea and option inheritance; explicit control typography
 *   overriding inherited typography (B-OD-1); size/weight stay native
 *   (B-OD-2). Evidence: test-results/bc17-7-b11/<browser>.json (copied to
 *   docs/reports/BC-17.7.B.1.1-evidence/).
 */

const SURFACE = "[data-document-surface]";
const OUT = path.join("test-results", "bc17-7-b11");
const px = (value: number) => ({ value, unit: "px" as const });
const LONG =
  "Layoutry builds layouts visually and exports clean code. This paragraph is long enough to wrap onto several lines at the test width. ".repeat(
    4,
  );
const rule = (
  id: string,
  groups: StyleRule["groups"],
  condition: StyleRule["condition"],
): StyleRule => ({ id, target: "element", condition, groups });
const withIds = (node: EditorElementNode): EditorElementNode => ({
  ...node,
  ...(node.tag === "page" ? {} : { htmlId: node.id }),
  ...(node.children ? { children: node.children.map(withIds) } : {}),
});
/** A composition with stable ids (prefix + its own child index path). */
function composition(
  type: "basicCard" | "statCard",
  prefix: string,
): EditorElementNode {
  const rename = (node: EditorElementNode, id: string): EditorElementNode => ({
    ...node,
    id,
    ...(node.children
      ? {
          children: node.children.map((child, index) =>
            rename(child, `${id}-${index}`),
          ),
        }
      : {}),
  });
  return rename(createElementNode(type), prefix);
}

const card = composition("basicCard", "card");
const nestedStat = composition("statCard", "stat");
const greenCard = {
  ...composition("basicCard", "gcard"),
  typography: { color: "#00aa00" },
};
const DOCUMENT: EditorElementNode = withIds({
  id: "page-root",
  tag: "page",
  children: [
    {
      id: "host",
      tag: "section",
      typography: {
        color: "#ff8000",
        fontFamily: "Georgia, serif",
        textTransform: "uppercase",
        fontSize: px(20),
        fontWeight: 700,
      },
      children: [
        // An existing composition, and a composition nested inside it.
        { ...card, children: [...(card.children ?? []), nestedStat] },
        // A composition whose root sets its own colour (nearest container wins).
        greenCard,
        // Controls (B-OD-1) and explicit control typography.
        { id: "ta", tag: "textarea", placeholder: "Notes" },
        {
          id: "ta-own",
          tag: "textarea",
          placeholder: "Own",
          typography: { color: "#0000ff", fontFamily: "Arial, sans-serif" },
        },
        {
          id: "sel",
          tag: "select",
          children: [
            { id: "opt", tag: "option", text: "First" },
            {
              id: "opt-own",
              tag: "option",
              text: "Own",
              typography: { color: "#0000ff" },
            },
          ],
        },
        // A REALLY disabled button (only links and buttons can be disabled in Layoutry, and neither
        // holds child elements): its Disabled rule applies, and its generated content inherits it.
        {
          id: "btn-dis",
          tag: "button",
          text: "Disabled",
          disabled: true,
          styleRules: [
            rule(
              "dis",
              { typography: { color: "#c80000" } },
              { self: ["disabled"] },
            ),
            {
              id: "dis-before",
              target: "before",
              condition: {},
              content: { kind: "parts", parts: [{ kind: "text", text: "* " }] },
              groups: {},
            },
          ],
        },
      ],
    },
    {
      id: "ref-select",
      tag: "select",
      children: [{ id: "ref-opt", tag: "option", text: "Ref" }],
    },
    { id: "ref-ta", tag: "textarea", placeholder: "Ref" },
    // B1-QA-01 case A (inside a wrapper: "Parent hover" resolves to it).
    {
      id: "wrap-a",
      tag: "div",
      children: [
        {
          id: "clamp-a",
          tag: "p",
          text: LONG,
          display: { display: "block" },
          typography: { fontSize: px(16), lineHeight: px(20) },
          styleRules: [
            rule(
              "a-hover",
              { typography: { lineClamp: 2 } },
              { self: ["hover"] },
            ),
            rule(
              "a-parent",
              { display: { display: "inline" } },
              { ancestor: { scope: { kind: "parent" }, atom: "hover" } },
            ),
            rule(
              "a-active",
              { display: { display: "block" } },
              { self: ["active"] },
            ),
          ],
        },
      ],
    },
    // Case B.
    {
      id: "clamp-b",
      tag: "p",
      text: LONG,
      display: { display: "inline-block" },
      typography: { fontSize: px(16), lineHeight: px(20) },
      styleRules: [
        rule("b-hover", { typography: { lineClamp: 2 } }, { self: ["hover"] }),
        rule(
          "b-active",
          { display: { display: "block" } },
          { self: ["active"] },
        ),
      ],
    },
  ],
});

type Locate = (id: string) => Locator;
const PROPS = [
  "color",
  "font-family",
  "text-transform",
  "font-size",
  "font-weight",
];

async function computed(at: Locate, key: string) {
  const [id, pseudo] = key.split("::");
  return at(id).evaluate(
    (element, [props, pseudoElement]) =>
      Object.fromEntries(
        props.map((name) => [
          name,
          getComputedStyle(
            element,
            pseudoElement ? `::${pseudoElement}` : null,
          ).getPropertyValue(name),
        ]),
      ),
    [PROPS, pseudo ?? ""] as const,
  );
}

const IDS = [
  "card-0",
  "card-1",
  "card-2",
  "stat-0",
  "stat-1",
  "gcard-0",
  "gcard-1",
  "ta",
  "ta-own",
  "sel",
  "opt",
  "opt-own",
  "btn-dis",
  "btn-dis::before",
  "ref-select",
  "ref-opt",
  "ref-ta",
];
async function matrix(at: Locate) {
  const out: Record<string, Record<string, string>> = {};
  for (const id of IDS) out[id] = await computed(at, id);
  return out;
}

const ORANGE = "rgb(255, 128, 0)";
function expectMatrix(v: Record<string, Record<string, string>>) {
  // Composition inside a typed section: plain text inherits through the bridge; its own colours win.
  expect(v["card-1"].color, "card paragraph").toBe(ORANGE);
  expect(v["card-0"].color, "card title keeps its own colour").toBe(
    "rgb(24, 24, 27)",
  );
  expect(v["card-0"]["font-family"], "card title takes the font").toContain(
    "Georgia",
  );
  expect(v["card-0"]["text-transform"]).toBe("uppercase");
  expect(v["card-2"].color, "card link keeps its own colour").toBe(
    "rgb(24, 24, 27)",
  );
  // Nested composition: its own colours win, the font still arrives.
  expect(v["stat-0"].color).toBe("rgb(113, 113, 122)");
  expect(v["stat-1"]["font-family"]).toContain("Georgia");
  expect(
    v["stat-1"]["font-size"],
    "stat value keeps its own size (B-OD-2)",
  ).toBe("28px");
  // A composition root with its own colour: the nearest container wins.
  expect(v["gcard-1"].color).toBe("rgb(0, 170, 0)");
  // Controls are bridged (B-OD-1); explicit control typography wins.
  for (const id of ["ta", "sel", "opt"]) {
    expect(v[id].color, `${id} colour`).toBe(ORANGE);
    expect(v[id]["font-family"], `${id} font`).toContain("Georgia");
    expect(v[id]["text-transform"], `${id} transform`).toBe("uppercase");
  }
  expect(v["ta-own"].color).toBe("rgb(0, 0, 255)");
  expect(v["ta-own"]["font-family"]).toContain("Arial");
  expect(v["opt-own"].color).toBe("rgb(0, 0, 255)");
  // B-OD-2: size is never bridged — a control keeps its own default size (the textarea's text-sm), exactly
  // like a reference textarea outside the section; its weight follows plain CSS (recorded in the evidence).
  expect(v["ta"]["font-size"]).toBe(v["ref-ta"]["font-size"]);
  // A really disabled button: its Disabled rule applies and its generated content inherits it.
  expect(v["btn-dis"].color).toBe("rgb(200, 0, 0)");
  expect(v["btn-dis::before"].color).toBe("rgb(200, 0, 0)");
  expect(v["btn-dis::before"]["font-family"]).toContain("Georgia");
  // Controls outside keep their own presentation.
  expect(v["ref-ta"]["text-transform"]).toBe("none");
  expect(v["ref-select"]["font-family"]).not.toContain("Georgia");
}

async function clamp(at: Locate, id: string) {
  return at(id).evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      height: Math.round(element.getBoundingClientRect().height),
      clamp: style.getPropertyValue("-webkit-line-clamp"),
      overflow: style.overflow,
    };
  });
}
const CLAMPED = 42;

/** Hover → press (Active) → release → leave, recording each state. */
async function pointerCycle(page: Page, at: Locate, id: string) {
  const states: Record<string, Awaited<ReturnType<typeof clamp>>> = {};
  await page.mouse.move(0, 0);
  states.rest = await clamp(at, id);
  await at(id).hover({ position: { x: 10, y: 5 } });
  await page.waitForTimeout(50);
  states.hover = await clamp(at, id);
  await page.mouse.down();
  await page.waitForTimeout(50);
  states.active = await clamp(at, id);
  await page.mouse.up();
  await page.waitForTimeout(50);
  states.released = await clamp(at, id);
  await page.mouse.move(0, 0);
  await page.waitForTimeout(50);
  states.left = await clamp(at, id);
  return states;
}

function expectCaseA(s: Record<string, Awaited<ReturnType<typeof clamp>>>) {
  expect(s.rest.height, "A at rest: not clamped").toBeGreaterThan(60);
  // Pointer over the paragraph is over its parent too: Parent-hover's inline wins the display → no clamp.
  expect(s.hover.clamp, "A hover: the matching inline wins").toBe("none");
  expect(s.hover.overflow).toBe("visible");
  // Pressing adds Active's Block, which outranks the inline → the clamp applies.
  expect(s.active.height, "A active: Block wins → clamped").toBeLessThanOrEqual(
    CLAMPED,
  );
  expect(s.active.clamp).toBe("2");
  expect(s.released.clamp, "A released: back to the inline").toBe("none");
  expect(s.left.height).toBeGreaterThan(60);
}
function expectCaseB(s: Record<string, Awaited<ReturnType<typeof clamp>>>) {
  expect(s.rest.clamp).toBe("none");
  expect(s.hover.clamp, "B hover: inline-block wins → no clamp").toBe("none");
  expect(s.active.height, "B active: Block wins → clamped").toBeLessThanOrEqual(
    CLAMPED,
  );
  expect(s.active.clamp).toBe("2");
  expect(s.released.clamp, "B released: recovers").toBe("none");
  expect(s.left.clamp).toBe("none");
}

test("BC-17.7.B.1.1: winning-display line clamp and the remaining inheritance evidence — Design, Preview, Export", async ({
  page,
  browserName,
}) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1600, height: 2400 });
  await gotoApp(page);
  await importDocument(page, DOCUMENT, "clamp-b");
  const canvas: Locate = (id) =>
    page.locator(`${SURFACE} [data-node-id="${id}"]`);
  const evidence: Record<string, unknown> = { browserName };

  // ---- Design: forced states on the selected paragraph only ----
  await page.mouse.move(0, 0);
  const design = await matrix(canvas);
  expectMatrix(design);
  evidence.design = design;
  const designClamp: Record<string, unknown> = {};
  await canvas("clamp-a").click({ position: { x: 4, y: 4 } });
  const state = page.getByLabel("Styling state");
  await state.selectOption({ label: "Hover" });
  await expect
    .poll(async () => (await clamp(canvas, "clamp-a")).clamp)
    .toBe("2");
  designClamp.aHover = await clamp(canvas, "clamp-a");
  expect((designClamp.aHover as { height: number }).height).toBeLessThanOrEqual(
    CLAMPED,
  );
  await state.selectOption({ label: "Parent hover" });
  await expect
    .poll(async () => (await clamp(canvas, "clamp-a")).clamp)
    .toBe("none");
  designClamp.aParentHover = await clamp(canvas, "clamp-a");
  await state.selectOption({ label: "Active" });
  await expect
    .poll(async () => (await clamp(canvas, "clamp-a")).clamp)
    .toBe("none");
  designClamp.aActive = await clamp(canvas, "clamp-a");
  await state.selectOption({ label: "Default" });
  await canvas("clamp-b").click({ position: { x: 4, y: 4 } });
  await state.selectOption({ label: "Hover" });
  await page.waitForTimeout(100);
  designClamp.bHover = await clamp(canvas, "clamp-b");
  expect((designClamp.bHover as { clamp: string }).clamp).toBe("none");
  await state.selectOption({ label: "Default" });
  evidence.designClamp = designClamp;
  await page.mouse.click(5, 5);

  // ---- Preview (real pointer) ----
  await page.getByRole("button", { name: "Enter Preview" }).click();
  await expect(
    page.getByRole("button", { name: "Exit Preview" }),
  ).toBeVisible();
  await page.mouse.move(0, 0);
  const preview = await matrix(canvas);
  expectMatrix(preview);
  evidence.preview = preview;
  const previewA = await pointerCycle(page, canvas, "clamp-a");
  expectCaseA(previewA);
  const previewB = await pointerCycle(page, canvas, "clamp-b");
  expectCaseB(previewB);
  evidence.previewClamp = { a: previewA, b: previewB };

  // ---- Export (standalone, real pointer) ----
  const exported = exportHtmlCss(DOCUMENT, {
    mode: "standalone",
    title: "Stage B.1.1",
  });
  expect(exported.ok).toBe(true);
  const exportPage = await page.context().newPage();
  await exportPage.setViewportSize({ width: 1600, height: 2400 });
  await exportPage.setContent(exported.files[0].content);
  const byId: Locate = (id) => exportPage.locator(`#${id}`);
  await exportPage.mouse.move(0, 0);
  const exportValues = await matrix(byId);
  expectMatrix(exportValues);
  evidence.export = exportValues;
  const exportA = await pointerCycle(exportPage, byId, "clamp-a");
  expectCaseA(exportA);
  const exportB = await pointerCycle(exportPage, byId, "clamp-b");
  expectCaseB(exportB);
  evidence.exportClamp = { a: exportA, b: exportB };

  expect(preview).toEqual(design);
  expect(exportValues).toEqual(design);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(
    path.join(OUT, `${browserName}.json`),
    JSON.stringify(evidence, null, 1),
  );
});
