import fs from "node:fs";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { gotoApp } from "./support/gotoApp";
import { importDocument } from "./support/parityFixtures";
import { exportHtmlCss } from "../src/features/export/utils/exportHtmlCss";
import type { EditorElementNode } from "../src/features/editor/types/document";
import type { StyleRule } from "../src/features/editor/types/styleRules";

/*
 * BC-17.7.B.1 — the typography corrections in a real browser (run in
 * Chromium, Firefox and WebKit for the report), Design / Preview / Export:
 * - B-QA-02: Default Block, Hover clamp 2, Active inline-block (text
 *   elements take Hover and Active; Active ranks above Hover) — Hover alone
 *   clamps VISIBLY; while Active also matches its display wins and no clamp
 *   styling remains (no residual overflow or line clamp; the inline-block
 *   itself is blockified by the flex-column parent); the clamp returns when
 *   Active ends. Plus the authored Default display: block clamp (printed last).
 * - B-QA-04 / B-OD-1 / B-OD-2: the inheritance matrix — nested containers,
 *   explicit overrides, overlapping states (Hover vs Active), form controls
 *   bridged with an explicit control colour winning, lists, links, a dialog,
 *   generated content, and container font size/weight by native
 *   inheritance (fixed, em, %, rem, nested, weight); an Inspector edit and
 *   Undo; Design = Preview = Export.
 * - B-QA-07: logical alignment geometry (Start in RTL and Right in LTR on
 *   the same edge; vertical start at the top) and the Inspector's shared
 *   value for them.
 * Evidence JSON per engine in test-results/bc17-7-b1/<browser>.json.
 */

const SURFACE = "[data-document-surface]";
const OUT = path.join("test-results", "bc17-7-b1");
const px = (value: number) => ({ value, unit: "px" as const });
const rule = (
  id: string,
  groups: StyleRule["groups"],
  condition: StyleRule["condition"],
  target: StyleRule["target"] = "element",
): StyleRule => ({ id, target, condition, groups });
const LONG =
  "Layoutry builds layouts visually and exports clean code. This paragraph is long enough to wrap onto several lines at the test width. ".repeat(
    4,
  );
/** Every node carries an HTML id equal to its node id, so the export page can be read by id. */
const withIds = (node: EditorElementNode): EditorElementNode => ({
  ...node,
  ...(node.tag === "page" ? {} : { htmlId: node.id }),
  ...(node.children ? { children: node.children.map(withIds) } : {}),
});

const DOCUMENT: EditorElementNode = withIds({
  id: "page-root",
  tag: "page",
  children: [
    {
      id: "card",
      tag: "div",
      displayName: "Card",
      background: { color: "#0f172a" },
      typography: {
        color: "#ffffff",
        fontFamily: "Georgia, serif",
        textTransform: "uppercase",
        lineHeight: { value: 2, unit: "unitless" },
        // B-OD-2: authorable, inherited natively (never bridged).
        fontSize: px(20),
        fontWeight: 700,
      },
      styleRules: [
        rule(
          "card-hover",
          { typography: { color: "#ffcc00" } },
          { self: ["hover"] },
        ),
        rule(
          "card-active",
          { typography: { color: "#ff0000" } },
          { self: ["active"] },
        ),
      ],
      children: [
        { id: "c-h2", tag: "h2", text: "Heading" },
        { id: "c-p", tag: "p", text: "Plain paragraph" },
        {
          id: "c-em",
          tag: "p",
          text: "Em paragraph",
          typography: { fontSize: { value: 1.5, unit: "em" } },
        },
        {
          id: "c-pct",
          tag: "p",
          text: "Percent paragraph",
          typography: { fontSize: { value: 150, unit: "%" } },
        },
        {
          id: "c-rem",
          tag: "p",
          text: "Rem paragraph",
          typography: { fontSize: { value: 2, unit: "rem" } },
        },
        {
          id: "c-own",
          tag: "p",
          text: "Own colour",
          typography: { color: "#00ff00" },
        },
        {
          id: "c-inner",
          tag: "section",
          typography: {
            fontSize: { value: 1.25, unit: "em" },
            color: "#ff00ff",
          },
          children: [
            {
              id: "c-inner-em",
              tag: "p",
              text: "Nested em",
              typography: { fontSize: { value: 1.5, unit: "em" } },
            },
          ],
        },
        {
          id: "c-list",
          tag: "ul",
          children: [{ id: "c-li", tag: "li", text: "List item" }],
        },
        { id: "c-link", tag: "a", text: "A link", href: "#" },
        { id: "c-button", tag: "button", text: "Bridged button" },
        {
          id: "c-button-own",
          tag: "button",
          text: "Own button",
          typography: { color: "#00ff00" },
        },
        { id: "c-input", tag: "input", placeholder: "Field" },
        {
          id: "c-gen",
          tag: "p",
          text: "Generated",
          styleRules: [
            {
              id: "gen-before",
              target: "before",
              condition: {},
              content: { kind: "parts", parts: [{ kind: "text", text: "* " }] },
              groups: {},
            },
          ],
        },
        {
          id: "c-dialog",
          tag: "dialog",
          // Closed in Preview/Export (it would cover the page); a closed dialog's content still computes its styles.
          initialPreviewVisibility: "hidden",
          typography: { color: "#00ffff" },
          children: [{ id: "c-dialog-p", tag: "p", text: "In dialog" }],
        },
      ],
    },
    { id: "ref-p", tag: "p", text: "Reference paragraph" },
    { id: "ref-button", tag: "button", text: "Reference button" },
    // B-QA-02.
    {
      id: "clamp",
      tag: "p",
      text: LONG,
      display: { display: "block" },
      typography: { fontSize: px(16), lineHeight: px(20) },
      sizeConstraints: { maxWidth: px(300) },
      styleRules: [
        rule(
          "clamp-hover",
          { typography: { lineClamp: 2 } },
          { self: ["hover"] },
        ),
        rule(
          "clamp-active",
          { display: { display: "inline-block" } },
          { self: ["active"] },
        ),
      ],
    },
    {
      id: "clamp-default",
      tag: "p",
      text: LONG,
      display: { display: "block" },
      typography: { fontSize: px(16), lineHeight: px(20), lineClamp: 2 },
      sizeConstraints: { maxWidth: px(300) },
    },
    // B-QA-07.
    {
      id: "rtl-wrap",
      tag: "div",
      dir: "rtl",
      children: [
        {
          id: "rtl-start",
          tag: "p",
          text: "abc",
          typography: { textAlign: "start" },
        },
      ],
    },
    {
      id: "ltr-right",
      tag: "p",
      text: "abc",
      typography: { textAlign: "right" },
    },
    {
      id: "ltr-start",
      tag: "p",
      text: "abc",
      typography: { textAlign: "start" },
    },
  ],
});

type Locate = (id: string) => Locator;

async function computed(at: Locate, id: string, pseudo?: string) {
  return at(id).evaluate((element, pseudoElement) => {
    const style = getComputedStyle(element, pseudoElement ?? null);
    const pick = [
      "color",
      "font-family",
      "font-size",
      "font-weight",
      "text-transform",
      "line-height",
      "display",
      "overflow",
      "-webkit-line-clamp",
    ];
    return Object.fromEntries(
      pick.map((name) => [name, style.getPropertyValue(name)]),
    );
  }, pseudo);
}

async function measure(at: Locate) {
  const ids = [
    "c-h2",
    "c-p",
    "c-em",
    "c-pct",
    "c-rem",
    "c-own",
    "c-inner",
    "c-inner-em",
    "c-li",
    "c-link",
    "c-button",
    "c-button-own",
    "c-input",
    "c-dialog-p",
    "ref-p",
    "ref-button",
  ];
  const values: Record<string, Record<string, string>> = {};
  for (const id of ids) values[id] = await computed(at, id);
  values["c-gen::before"] = await computed(at, "c-gen", "::before");
  return values;
}

function expectMatrix(v: Record<string, Record<string, string>>) {
  // Bridged fields reach every kind of descendant (B-OD-1: form controls too), explicit values win.
  for (const id of [
    "c-h2",
    "c-p",
    "c-li",
    "c-link",
    "c-button",
    "c-input",
    "c-gen::before",
  ])
    expect(v[id].color, `${id} colour`).toBe("rgb(255, 255, 255)");
  for (const id of ["c-h2", "c-p", "c-button", "c-input"]) {
    expect(v[id]["font-family"], `${id} font`).toContain("Georgia");
    expect(v[id]["text-transform"], `${id} transform`).toBe("uppercase");
  }
  expect(v["c-own"].color).toBe("rgb(0, 255, 0)");
  expect(v["c-button-own"].color, "explicit control typography wins").toBe(
    "rgb(0, 255, 0)",
  );
  // A control outside the card keeps its own presentation (the default button text is white too, so compare transform/font).
  expect(
    v["ref-button"]["text-transform"],
    "a control outside keeps its own",
  ).toBe("none");
  expect(v["ref-button"]["font-family"]).not.toContain("Georgia");
  // The nearest container wins (nested section) and a dialog bridges its own.
  expect(v["c-inner-em"].color).toBe("rgb(255, 0, 255)");
  expect(v["c-dialog-p"].color).toBe("rgb(0, 255, 255)");
  // B-OD-2: size/weight are never bridged — a heading and a plain paragraph keep their own sizes;
  // relative units resolve against the container (native inheritance), rem doesn't.
  expect(v["c-h2"]["font-size"]).not.toBe("20px");
  expect(v["c-p"]["font-size"]).toBe(v["ref-p"]["font-size"]);
  expect(v["c-em"]["font-size"]).toBe("30px");
  expect(v["c-pct"]["font-size"]).toBe("30px");
  expect(v["c-rem"]["font-size"]).toBe("32px");
  expect(v["c-inner"]["font-size"]).toBe("25px");
  expect(v["c-inner-em"]["font-size"]).toBe("37.5px");
  // Weight: inherited natively where the element has no built-in weight of its own.
  expect(v["c-p"]["font-weight"]).toBe("700");
  expect(v["ref-p"]["font-weight"]).toBe("400");
}

async function clampState(at: Locate, id: string) {
  return at(id).evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      height: element.getBoundingClientRect().height,
      display: style.display,
      overflow: style.overflow,
      clamp: style.getPropertyValue("-webkit-line-clamp"),
    };
  });
}

async function alignGeometry(at: Locate, id: string) {
  return at(id).evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const text = range.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    return text.left - box.left < box.right - text.right ? "left" : "right";
  });
}

test("BC-17.7.B.1: effective line clamp, inheritance matrix with both owner decisions, logical alignment — Design, Preview, Export", async ({
  page,
  browserName,
}) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1600, height: 2200 });
  await gotoApp(page);
  await importDocument(page, DOCUMENT, "clamp");
  const canvas: Locate = (id) =>
    page.locator(`${SURFACE} [data-node-id="${id}"]`);
  const evidence: Record<string, unknown> = { browserName };

  // ---- Design ----
  await page.mouse.move(0, 0);
  const design = await measure(canvas);
  expectMatrix(design);
  evidence.design = design;
  const full = await clampState(canvas, "clamp");
  expect(full.height, "Default: not clamped").toBeGreaterThan(60);
  const defaultClamp = await clampState(canvas, "clamp-default");
  expect(
    defaultClamp.height,
    "authored display: block + Default clamp clamps",
  ).toBeLessThanOrEqual(42);
  // (Chromium computes a clamped -webkit-box as flow-root; the clamp itself is what matters.)
  expect(defaultClamp.clamp).toBe("2");
  // Forced Hover: clamped; forced Active: its display, no clamp styling at all.
  await canvas("clamp").click({ position: { x: 4, y: 4 } });
  await page.getByLabel("Styling state").selectOption({ label: "Hover" });
  await expect
    .poll(async () => (await clampState(canvas, "clamp")).height)
    .toBeLessThanOrEqual(42);
  const designHover = await clampState(canvas, "clamp");
  expect(designHover.overflow).toBe("hidden");
  await page.getByLabel("Styling state").selectOption({ label: "Active" });
  // Layoutry parents are flex columns, so inline-block is blockified: what matters is that no clamp styling remains.
  await expect
    .poll(async () => (await clampState(canvas, "clamp")).clamp)
    .toBe("none");
  const designActive = await clampState(canvas, "clamp");
  expect(designActive.overflow).toBe("visible");
  expect(designActive.height).toBeGreaterThan(60);
  await page.getByLabel("Styling state").selectOption({ label: "Default" });
  evidence.designClamp = { full, defaultClamp, designHover, designActive };

  // Forced card states: Hover → yellow, Active (ranks above) → red, Default → white again.
  await canvas("card").click({ position: { x: 4, y: 4 } });
  await page.getByLabel("Styling state").selectOption({ label: "Hover" });
  await expect
    .poll(() => computed(canvas, "c-p").then((v) => v.color))
    .toBe("rgb(255, 204, 0)");
  expect((await computed(canvas, "c-own")).color).toBe("rgb(0, 255, 0)");
  expect((await computed(canvas, "c-button")).color).toBe("rgb(255, 204, 0)");
  await page.getByLabel("Styling state").selectOption({ label: "Active" });
  await expect
    .poll(() => computed(canvas, "c-p").then((v) => v.color))
    .toBe("rgb(255, 0, 0)");
  await page.getByLabel("Styling state").selectOption({ label: "Default" });
  await expect
    .poll(() => computed(canvas, "c-p").then((v) => v.color))
    .toBe("rgb(255, 255, 255)");

  // An Inspector edit of the container reaches its descendants; Undo restores it.
  const text = page
    .locator("button[aria-expanded]")
    .filter({ hasText: /^Text$/ });
  if ((await text.getAttribute("aria-expanded")) !== "true") await text.click();
  await page
    .getByRole("combobox", { name: "Transform", exact: true })
    .selectOption("lowercase");
  await expect
    .poll(() => computed(canvas, "c-button").then((v) => v["text-transform"]))
    .toBe("lowercase");
  await page.keyboard.press("Control+z");
  await expect
    .poll(() => computed(canvas, "c-button").then((v) => v["text-transform"]))
    .toBe("uppercase");

  // B-QA-07 geometry and the Inspector's shared value.
  for (const id of ["rtl-start", "ltr-right"])
    expect(await alignGeometry(canvas, id), id).toBe("right");
  expect(await alignGeometry(canvas, "ltr-start")).toBe("left");
  await canvas("rtl-start").click();
  await canvas("ltr-right").click({ modifiers: ["Shift"] });
  const align = page.getByRole("group", { name: "Align" });
  await expect(
    align.getByRole("button", { name: "Right", pressed: true }),
  ).toBeVisible();
  await canvas("ltr-start").click({ modifiers: ["Shift"] });
  await expect(align.getByRole("button", { pressed: true })).toHaveCount(0);
  await page.mouse.click(5, 5);

  // ---- Preview (real pointer) ----
  await page.getByRole("button", { name: "Enter Preview" }).click();
  await expect(
    page.getByRole("button", { name: "Exit Preview" }),
  ).toBeVisible();
  await page.mouse.move(0, 0);
  const preview = await measure(canvas);
  expectMatrix(preview);
  evidence.preview = preview;
  evidence.previewClamp = await realPointerClamp(page, canvas("clamp"), canvas);

  // ---- Export (standalone, real pointer) ----
  const exported = exportHtmlCss(DOCUMENT, {
    mode: "standalone",
    title: "Stage B.1",
  });
  expect(exported.ok).toBe(true);
  const exportPage = await page.context().newPage();
  await exportPage.setViewportSize({ width: 1600, height: 2200 });
  await exportPage.setContent(exported.files[0].content);
  const byId: Locate = (id) => exportPage.locator(`#${id}`);
  await exportPage.mouse.move(0, 0);
  const exportValues = await measure(byId);
  expectMatrix(exportValues);
  evidence.export = exportValues;
  evidence.exportClamp = await realPointerClamp(
    exportPage,
    byId("clamp"),
    byId,
  );
  for (const id of ["rtl-start", "ltr-right"])
    expect(await alignGeometry(byId, id), `export ${id}`).toBe("right");

  // Design = Preview = Export for every measured value.
  expect(preview).toEqual(design);
  expect(exportValues).toEqual(design);

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(
    path.join(OUT, `${browserName}.json`),
    JSON.stringify(evidence, null, 1),
  );
});

/** Hover alone clamps; hover + press (Active) shows Active's display with no clamp styling; release recovers. */
async function realPointerClamp(page: Page, clamp: Locator, at: Locate) {
  await clamp.hover({ position: { x: 10, y: 5 } });
  await expect
    .poll(async () => (await clampState(at, "clamp")).height)
    .toBeLessThanOrEqual(42);
  const hover = await clampState(at, "clamp");
  expect(hover.overflow).toBe("hidden");
  await page.mouse.down();
  await expect
    .poll(async () => (await clampState(at, "clamp")).clamp)
    .toBe("none");
  const active = await clampState(at, "clamp");
  expect(active.overflow, "no residual clamp overflow while Active wins").toBe(
    "visible",
  );
  expect(active.height).toBeGreaterThan(60);
  await page.mouse.up();
  await expect
    .poll(async () => (await clampState(at, "clamp")).height)
    .toBeLessThanOrEqual(42);
  const recovered = await clampState(at, "clamp");
  await page.mouse.move(0, 0);
  return { hover, active, recovered };
}
