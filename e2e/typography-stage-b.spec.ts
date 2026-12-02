import fs from "node:fs";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { gotoApp } from "./support/gotoApp";
import { importDocument } from "./support/parityFixtures";
import { exportHtmlCss } from "../src/features/export/utils/exportHtmlCss";
import type { EditorElementNode } from "../src/features/editor/types/document";
import type { StyleRule } from "../src/features/editor/types/styleRules";

/*
 * BC-17.7.B — Stage B typography in a real browser (run in Chromium,
 * Firefox and WebKit for the report): the OD-3 container inheritance bridge
 * (computed styles: inherited, explicit child override, nearest container,
 * headings keep size and weight) in Design, Preview and Export alike; Hover
 * container typography reaching descendants only while the state matches
 * (Design: forced simulation; Preview/Export: real hover); and VISIBLE
 * rendering (pixels or geometry, never only a declaration) for text shadow,
 * a variable-font axis and an OpenType feature (Geist, SIL OFL, from the
 * installed next package — a font that really has the wght axis and the
 * frac feature), line clamping, a sideways writing mode, and ::first-line /
 * ::placeholder / ::selection typography. Evidence JSON per engine:
 * test-results/bc17-7-b/<browser>.json.
 */

const SURFACE = "[data-document-surface]";
const OUT = path.join("test-results", "bc17-7-b");
const GEIST = fs
  .readFileSync(
    path.join(
      "node_modules",
      "next",
      "dist",
      "next-devtools",
      "server",
      "font",
      "geist-latin.woff2",
    ),
  )
  .toString("base64");
const FONT_FACE = `@font-face { font-family: "Geist Test"; src: url(data:font/woff2;base64,${GEIST}) format("woff2"); font-weight: 100 900; }`;
const px = (value: number) => ({ value, unit: "px" as const });
const rule = (
  id: string,
  target: StyleRule["target"],
  groups: StyleRule["groups"],
  condition: StyleRule["condition"] = {},
): StyleRule => ({ id, target, condition, groups });
const LONG =
  "Layoutry builds layouts visually and exports clean code. This paragraph is long enough to wrap onto several lines at the test width.";
const geist = (
  id: string,
  typography: NonNullable<EditorElementNode["typography"]>,
): EditorElementNode => ({
  id,
  tag: "p",
  text: "Hamburg 1/2 0123",
  typography: {
    fontFamily: '"Geist Test", sans-serif',
    fontSize: px(32),
    ...typography,
  },
});

const DOCUMENT: EditorElementNode = {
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
        lineHeight: { value: 2, unit: "unitless" },
        letterSpacing: px(1),
        textTransform: "uppercase",
      },
      styleRules: [
        rule(
          "card-hover",
          "element",
          { typography: { color: "#ffcc00" } },
          { self: ["hover"] },
        ),
      ],
      children: [
        { id: "card-h2", tag: "h2", text: "Inherited heading" },
        {
          id: "card-own",
          tag: "p",
          text: "Own colour",
          typography: { color: "#00ff00" },
        },
        {
          id: "card-list",
          tag: "ul",
          children: [{ id: "card-li", tag: "li", text: "Item" }],
        },
        {
          id: "inner",
          tag: "div",
          typography: { color: "#ff0000" },
          children: [{ id: "inner-p", tag: "p", text: "Nearest wins" }],
        },
        { id: "card-button", tag: "button", text: "Button" },
      ],
    },
    { id: "ref-h2", tag: "h2", text: "Reference heading" },
    { id: "ref-button", tag: "button", text: "Reference" },
    {
      id: "sized",
      tag: "div",
      typography: { fontSize: px(40), fontWeight: 900 },
      children: [{ id: "sized-h2", tag: "h2", text: "Size stays" }],
    },
    {
      id: "shadow",
      tag: "p",
      text: "Shadow text",
      typography: {
        textShadow: [
          {
            id: "s1",
            enabled: true,
            offsetX: px(2),
            offsetY: px(2),
            color: "#ff0000",
          },
        ],
      },
    },
    { id: "noshadow", tag: "p", text: "Shadow text" },
    geist("thin", { fontVariationSettings: [{ axis: "wght", value: 200 }] }),
    geist("heavy", { fontVariationSettings: [{ axis: "wght", value: 800 }] }),
    geist("frac-off", { fontFeatureSettings: [{ tag: "frac", value: 0 }] }),
    geist("frac-on", { fontFeatureSettings: [{ tag: "frac", value: 1 }] }),
    {
      id: "clamp",
      tag: "p",
      text: LONG,
      typography: { lineClamp: 2, lineHeight: px(20), fontSize: px(16) },
      size: { width: px(240) },
    },
    {
      id: "sideways",
      tag: "p",
      text: "Sideways",
      typography: { writingMode: "sideways-lr" },
    },
    {
      id: "vertical",
      tag: "p",
      text: "Sideways",
      typography: { writingMode: "vertical-lr" },
    },
    {
      id: "fl",
      tag: "p",
      text: "First line styled",
      styleRules: [
        rule("fl-r", "first-line", {
          typography: {
            textTransform: "uppercase",
            textShadow: [
              {
                id: "f1",
                enabled: true,
                offsetX: px(2),
                offsetY: px(0),
                color: "#2563eb",
              },
            ],
          },
        }),
      ],
    },
    { id: "fl-plain", tag: "p", text: "First line styled" },
    {
      id: "ph",
      tag: "input",
      placeholder: "placeholder text",
      styleRules: [
        rule("ph-r", "placeholder", {
          typography: { textTransform: "uppercase" },
        }),
      ],
    },
    { id: "ph-plain", tag: "input", placeholder: "placeholder text" },
    {
      id: "sel",
      tag: "p",
      text: "Selected text",
      styleRules: [
        rule("sel-r", "selection", {
          typography: {
            textShadow: [
              {
                id: "x1",
                enabled: true,
                offsetX: px(2),
                offsetY: px(2),
                color: "#16a34a",
              },
            ],
          },
        }),
      ],
    },
    { id: "sel-plain", tag: "p", text: "Selected text" },
  ],
};

type Locate = (id: string) => Locator;
const COMPUTED = [
  "color",
  "font-family",
  "font-size",
  "font-weight",
  "line-height",
  "letter-spacing",
  "text-transform",
] as const;

async function measure(page: Page, at: Locate) {
  const computed = async (id: string) =>
    at(id).evaluate(
      (element, properties) => {
        const style = getComputedStyle(element);
        return Object.fromEntries(
          properties.map((property) => [
            property,
            style.getPropertyValue(property),
          ]),
        );
      },
      [...COMPUTED],
    );
  const shotsDiffer = async (a: string, b: string) => {
    const [left, right] = [await at(a).screenshot(), await at(b).screenshot()];
    return !left.equals(right);
  };
  const box = async (id: string) =>
    at(id).evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { width: Math.round(rect.width), height: Math.round(rect.height) };
    });
  /** The rendered TEXT box (a Range), so a stretched element box can't hide the orientation. */
  const textBox = async (id: string) =>
    at(id).evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const rect = range.getBoundingClientRect();
      return { width: Math.round(rect.width), height: Math.round(rect.height) };
    });
  const selectionDiffers = async () => {
    const shots: Buffer[] = [];
    for (const id of ["sel", "sel-plain"]) {
      await at(id).evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      });
      shots.push(await at(id).screenshot());
    }
    await at("sel").evaluate(() => window.getSelection()?.removeAllRanges());
    return !shots[0].equals(shots[1]);
  };
  return {
    cardH2: await computed("card-h2"),
    cardOwn: await computed("card-own"),
    cardLi: await computed("card-li"),
    innerP: await computed("inner-p"),
    cardButton: await computed("card-button"),
    refButton: await computed("ref-button"),
    refH2: await computed("ref-h2"),
    sizedH2: await computed("sized-h2"),
    visible: {
      textShadow: await shotsDiffer("shadow", "noshadow"),
      variationAxis: await shotsDiffer("thin", "heavy"),
      featureFrac: await shotsDiffer("frac-off", "frac-on"),
      firstLine: await shotsDiffer("fl", "fl-plain"),
      placeholder: await shotsDiffer("ph", "ph-plain"),
      selection: await selectionDiffers(),
    },
    clamp: await box("clamp"),
    sideways: await textBox("sideways"),
    sidewaysVsVertical: await shotsDiffer("sideways", "vertical"),
  };
}

function expectInheritance(result: Awaited<ReturnType<typeof measure>>) {
  // Inherited from the card in place of the heading's built-in default; size and weight kept.
  expect(result.cardH2.color).toBe("rgb(255, 255, 255)");
  expect(result.cardH2["font-family"]).toContain("Georgia");
  expect(result.cardH2["text-transform"]).toBe("uppercase");
  expect(result.cardH2["letter-spacing"]).toBe("1px");
  expect(result.cardH2["font-size"]).toBe(result.refH2["font-size"]);
  expect(result.cardH2["font-weight"]).toBe(result.refH2["font-weight"]);
  expect(result.sizedH2["font-size"]).toBe(result.refH2["font-size"]);
  expect(result.sizedH2["font-weight"]).toBe(result.refH2["font-weight"]);
  // An explicit child value wins; the nearest container wins; lists inherit.
  expect(result.cardOwn.color).toBe("rgb(0, 255, 0)");
  expect(result.cardOwn["font-family"]).toContain("Georgia");
  expect(result.innerP.color).toBe("rgb(255, 0, 0)");
  expect(result.cardLi.color).toBe("rgb(255, 255, 255)");
  // B-OD-1 Option B: form controls are bridged too — the card's typography reaches its button
  // (no background compensation); the reference button outside keeps its own presentation.
  expect(result.cardButton.color).toBe("rgb(255, 255, 255)");
  expect(result.refButton["text-transform"]).toBe("none");
  expect(result.cardButton["font-family"]).toContain("Georgia");
  expect(result.cardButton["text-transform"]).toBe("uppercase");
}

test("Stage B typography: inheritance, conditional inheritance and visible rendering in Design, Preview and Export", async ({
  page,
  browserName,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1600, height: 1400 });
  await gotoApp(page);
  await importDocument(page, DOCUMENT, "sel-plain");
  await page.addStyleTag({ content: FONT_FACE });
  await page.evaluate(() => document.fonts.ready);
  const canvas: Locate = (id) =>
    page.locator(`${SURFACE} [data-node-id="${id}"]`);

  // Design.
  await page.mouse.move(0, 0);
  const design = await measure(page, canvas);
  expectInheritance(design);
  // Design forced Hover on the card (the state selector): its descendants follow.
  await canvas("card").click({ position: { x: 4, y: 4 } });
  await page.getByLabel("Styling state").selectOption({ label: "Hover" });
  await expect
    .poll(() =>
      canvas("card-h2").evaluate((element) => getComputedStyle(element).color),
    )
    .toBe("rgb(255, 204, 0)");
  expect(
    await canvas("card-own").evaluate(
      (element) => getComputedStyle(element).color,
    ),
  ).toBe("rgb(0, 255, 0)");
  await page.getByLabel("Styling state").selectOption({ label: "Default" });
  await expect
    .poll(() =>
      canvas("card-h2").evaluate((element) => getComputedStyle(element).color),
    )
    .toBe("rgb(255, 255, 255)");

  // Preview (real hover).
  await page.getByRole("button", { name: "Enter Preview" }).click();
  await expect(
    page.getByRole("button", { name: "Exit Preview" }),
  ).toBeVisible();
  await page.mouse.move(0, 0);
  const preview = await measure(page, canvas);
  expectInheritance(preview);
  await canvas("card-h2").hover();
  await expect
    .poll(() =>
      canvas("card-h2").evaluate((element) => getComputedStyle(element).color),
    )
    .toBe("rgb(255, 204, 0)");
  await page.mouse.move(0, 0);
  await expect
    .poll(() =>
      canvas("card-h2").evaluate((element) => getComputedStyle(element).color),
    )
    .toBe("rgb(255, 255, 255)");

  // Export (standalone file, real hover).
  const exported = exportHtmlCss(DOCUMENT, {
    mode: "standalone",
    title: "Stage B",
  });
  expect(exported.ok).toBe(true);
  const exportPage = await page.context().newPage();
  await exportPage.setViewportSize({ width: 1600, height: 1400 });
  await exportPage.setContent(exported.files[0].content);
  await exportPage.addStyleTag({ content: FONT_FACE });
  await exportPage.evaluate(() => document.fonts.ready);
  // Export ids: the source node id is on data attributes only in Design; find by text order instead.
  const byText = (id: string) => {
    const source = findNode(DOCUMENT, id);
    const tag = source?.tag ?? "p";
    const text = source?.text ?? source?.placeholder ?? "";
    if (tag === "input")
      return exportPage
        .locator(`input[placeholder="${text}"]`)
        .nth(id === "ph" ? 0 : 1);
    const all = exportPage.locator(tag, { hasText: text });
    const twin = ["noshadow", "fl-plain", "sel-plain", "vertical"].includes(id);
    const geistIndex = ["thin", "heavy", "frac-off", "frac-on"].indexOf(id);
    return geistIndex >= 0
      ? all.nth(geistIndex)
      : twin
        ? all.nth(1)
        : all.first();
  };
  await exportPage.mouse.move(0, 0);
  const exportResult = await measure(exportPage, byText);
  expectInheritance(exportResult);
  await byText("card-h2").hover();
  await expect
    .poll(() =>
      byText("card-h2").evaluate((element) => getComputedStyle(element).color),
    )
    .toBe("rgb(255, 204, 0)");

  // Design, Preview and Export agree on every computed value.
  for (const key of [
    "cardH2",
    "cardOwn",
    "cardLi",
    "innerP",
    "sizedH2",
  ] as const) {
    expect(preview[key], `Preview ${key}`).toEqual(design[key]);
    expect(exportResult[key], `Export ${key}`).toEqual(design[key]);
  }

  // Visible rendering (pixels/geometry) on every surface.
  for (const [surface, result] of [
    ["design", design],
    ["preview", preview],
    ["export", exportResult],
  ] as const) {
    expect(result.visible.textShadow, `${surface} text-shadow`).toBe(true);
    expect(result.visible.variationAxis, `${surface} wght axis`).toBe(true);
    expect(result.visible.featureFrac, `${surface} frac feature`).toBe(true);
    expect(result.visible.firstLine, `${surface} ::first-line`).toBe(true);
    expect(result.visible.placeholder, `${surface} ::placeholder`).toBe(true);
    expect(result.visible.selection, `${surface} ::selection`).toBe(true);
    expect(result.clamp.height, `${surface} line clamp`).toBeLessThanOrEqual(
      42,
    );
    expect(
      result.sideways.height,
      `${surface} sideways text runs vertically`,
    ).toBeGreaterThan(result.sideways.width);
    expect(
      result.sidewaysVsVertical,
      `${surface} sideways-lr rotates the other way than vertical-lr`,
    ).toBe(true);
  }
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(
    path.join(OUT, `${browserName}.json`),
    JSON.stringify(
      { browserName, design, preview, export: exportResult },
      null,
      1,
    ),
  );
});

function findNode(
  root: EditorElementNode,
  id: string,
): EditorElementNode | undefined {
  if (root.id === id) return root;
  for (const child of root.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return undefined;
}
