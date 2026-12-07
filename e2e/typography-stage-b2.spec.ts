import fs from "node:fs";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { gotoApp } from "./support/gotoApp";
import { importDocument } from "./support/parityFixtures";
import { exportHtmlCss } from "../src/features/export/utils/exportHtmlCss";
import type { EditorElementNode } from "../src/features/editor/types/document";
import type { StyleRule } from "../src/features/editor/types/styleRules";

/*
 * BC-17.7.B.2 (B2-OD-1) — the newly enabled pseudo-element typography
 * through Layoutry's own document model and shared compiler, in Chromium,
 * Firefox and WebKit, on Design, Preview and standalone Export: each case is
 * a styled element next to an identical twin without the new field, compared
 * by PIXELS on every surface (the established CSS behaviour is reused from
 * the B.1.1 matrix and the B.2 narrow probe; this verifies the integration).
 * Plus the ::before line clamp on a Block generated box: clamped at rest and
 * standing aside (no clamp at all) while Active's inline display wins
 * (real pointer in Preview / Export). Evidence:
 * test-results/bc17-7-b2/<browser>.json (copied to docs/reports/BC-17.7.B.2-evidence/).
 */

const SURFACE = "[data-document-surface]";
const OUT = path.join("test-results", "bc17-7-b2");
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
const GEIST_TYPE = { fontFamily: '"Geist Test", sans-serif', fontSize: px(22) };
const TEXT =
  "office Fluffy 1/2 3/4 AVAV To. A longer first line that wraps onto a second line here.";
/** Generated text holds at most 200 characters in total (the content schema). */
const LONG =
  "Generated text long enough to wrap onto several lines inside this narrow box, and then a few more lines of it, so that a two-line clamp visibly cuts it short. End.";

const pseudo = (
  id: string,
  target: StyleRule["target"],
  groups: StyleRule["groups"],
  condition: StyleRule["condition"] = {},
  content?: StyleRule["content"],
): StyleRule => ({
  id,
  target,
  condition,
  groups,
  ...(content ? { content } : {}),
});
const withIds = (node: EditorElementNode): EditorElementNode => ({
  ...node,
  ...(node.tag === "page" ? {} : { htmlId: node.id }),
  ...(node.children ? { children: node.children.map(withIds) } : {}),
});
/** A case and its twin: the same element, the twin without `extra`. */
function pair(
  id: string,
  make: (extra: boolean) => EditorElementNode,
): EditorElementNode[] {
  // Rule ids are unique per document: prefix them with the element id.
  const named = (
    node: EditorElementNode,
    nodeId: string,
  ): EditorElementNode => ({
    ...node,
    id: nodeId,
    ...(node.styleRules
      ? {
          styleRules: node.styleRules.map((rule) => ({
            ...rule,
            id: `${nodeId}-${rule.id}`,
          })),
        }
      : {}),
  });
  return [named(make(true), id), named(make(false), `${id}-twin`)];
}
const markerContent: StyleRule["content"] = {
  kind: "parts",
  parts: [{ kind: "text", text: "Ab cd fi " }],
};

const DOCUMENT: EditorElementNode = withIds({
  id: "page-root",
  tag: "page",
  children: [
    ...pair("fl-caps", (on) => ({
      id: "",
      tag: "p",
      text: TEXT,
      typography: GEIST_TYPE,
      sizeConstraints: { maxWidth: px(320) },
      styleRules: [
        pseudo("r", "first-line", {
          typography: {
            color: "#111111",
            ...(on ? { fontVariantCaps: "small-caps" } : {}),
          },
        }),
      ],
    })),
    ...pair("fl-thick", (on) => ({
      id: "",
      tag: "p",
      text: TEXT,
      typography: GEIST_TYPE,
      sizeConstraints: { maxWidth: px(320) },
      styleRules: [
        pseudo("r", "first-line", {
          typography: {
            textDecorationLine: "underline",
            ...(on ? { textDecorationThickness: px(5) } : {}),
          },
        }),
      ],
    })),
    ...pair("lt-num", (on) => ({
      id: "",
      tag: "p",
      text: "1/2 is the first letter here",
      typography: GEIST_TYPE,
      styleRules: [
        pseudo("r", "first-letter", {
          typography: {
            color: "#111111",
            ...(on
              ? { fontVariationSettings: [{ axis: "wght", value: 900 }] }
              : {}),
          },
        }),
      ],
    })),
    ...pair("ph-axis", (on) => ({
      id: "",
      tag: "input",
      placeholder: "Placeholder weight",
      typography: GEIST_TYPE,
      styleRules: [
        pseudo("r", "placeholder", {
          typography: {
            color: "#333333",
            ...(on
              ? { fontVariationSettings: [{ axis: "wght", value: 900 }] }
              : {}),
          },
        }),
      ],
    })),
    {
      id: "lists",
      tag: "ul",
      children: [
        ...pair("mk-shadow", (on) => ({
          id: "",
          tag: "li",
          text: "Marker text item",
          typography: GEIST_TYPE,
          styleRules: [
            pseudo(
              "r",
              "marker",
              {
                typography: {
                  color: "#111111",
                  ...(on
                    ? {
                        textShadow: [
                          {
                            id: "m",
                            enabled: true,
                            offsetX: px(3),
                            offsetY: px(3),
                            color: "#ff0000",
                          },
                        ],
                      }
                    : {}),
                },
              },
              {},
              markerContent,
            ),
          ],
        })),
        ...pair("mk-caps", (on) => ({
          id: "",
          tag: "li",
          text: "Marker caps item",
          typography: GEIST_TYPE,
          styleRules: [
            pseudo(
              "r",
              "marker",
              {
                typography: {
                  color: "#111111",
                  ...(on ? { fontVariantCaps: "small-caps" } : {}),
                },
              },
              {},
              markerContent,
            ),
          ],
        })),
      ],
    },
    ...pair("sel-thick", (on) => ({
      id: "",
      tag: "p",
      text: "Selected text with an underline",
      typography: GEIST_TYPE,
      styleRules: [
        pseudo("r", "selection", {
          typography: {
            textDecorationLine: "underline",
            ...(on ? { textDecorationThickness: px(6) } : {}),
          },
        }),
      ],
    })),
    // ::before line clamp on a Block generated box; Active's inline display wins over it.
    {
      id: "gen",
      tag: "p",
      text: "",
      styleRules: [
        pseudo(
          "g",
          "before",
          {
            display: { display: "block" },
            typography: { lineClamp: 2, fontSize: px(24), lineHeight: px(30) },
          },
          {},
          {
            kind: "parts",
            parts: [{ kind: "text", text: LONG }],
          },
        ),
        pseudo(
          "ga",
          "before",
          { display: { display: "inline" } },
          { self: ["active"] },
        ),
      ],
    },
    // Its unclamped twin (the same block generated box, no clamp).
    {
      id: "gen-twin",
      tag: "p",
      text: "",
      styleRules: [
        pseudo(
          "gt",
          "before",
          {
            display: { display: "block" },
            typography: { fontSize: px(24), lineHeight: px(30) },
          },
          {},
          {
            kind: "parts",
            parts: [{ kind: "text", text: LONG }],
          },
        ),
      ],
    },
  ],
});

type Locate = (id: string) => Locator;
const CASES = [
  "fl-caps",
  "fl-thick",
  "lt-num",
  "ph-axis",
  "mk-shadow",
  "mk-caps",
  "sel-thick",
] as const;
/** Engines where the B.1.1 matrix / B.2 narrow probe show the combination (notes cover the rest). */
const EXPECTED: Record<(typeof CASES)[number], readonly string[]> = {
  "fl-caps": ["chromium", "firefox", "webkit"],
  "fl-thick": ["chromium", "firefox", "webkit"],
  "lt-num": ["chromium", "firefox", "webkit"],
  "ph-axis": ["chromium", "firefox", "webkit"],
  "mk-shadow": ["chromium", "firefox"],
  // WebKit draws its native marker in place of ::marker generated content (BC-17.6.1 note).
  "mk-caps": ["chromium", "firefox"],
  "sel-thick": ["chromium", "firefox"],
};

async function differs(page: Page, at: Locate, id: string) {
  const shot = async (target: string) => {
    if (id.startsWith("sel"))
      await at(target).evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      });
    const image = await at(target).screenshot();
    if (id.startsWith("sel"))
      await page.evaluate(() => window.getSelection()?.removeAllRanges());
    return image;
  };
  return !(await shot(id)).equals(await shot(`${id}-twin`));
}

async function genHeight(at: Locate, id = "gen") {
  return at(id).evaluate((element) => ({
    height: Math.round(element.getBoundingClientRect().height),
    clamp: getComputedStyle(element, "::before").getPropertyValue(
      "-webkit-line-clamp",
    ),
  }));
}

async function surface(
  page: Page,
  at: Locate,
  browserName: string,
  label: string,
) {
  const visible: Record<string, boolean> = {};
  for (const id of CASES) {
    visible[id] = await differs(page, at, id);
    if (EXPECTED[id].includes(browserName))
      expect(visible[id], `${label} ${id}`).toBe(true);
  }
  const rest = await genHeight(at);
  const twin = await genHeight(at, "gen-twin");
  expect(rest.clamp, `${label} generated clamp`).toBe("2");
  // Two 30px lines instead of the twin's several: at least one line shorter.
  expect(
    twin.height - rest.height,
    `${label} clamped generated box`,
  ).toBeGreaterThanOrEqual(30);
  return { visible, rest, twin };
}

async function pressGenerated(page: Page, at: Locate) {
  await at("gen").hover({ position: { x: 10, y: 5 } });
  await page.mouse.down();
  await page.waitForTimeout(50);
  const active = await genHeight(at);
  await page.mouse.up();
  await page.mouse.move(0, 0);
  await page.waitForTimeout(50);
  const recovered = await genHeight(at);
  expect(active.clamp, "Active's inline wins: no clamp at all").toBe("none");
  expect(
    active.height - recovered.height,
    "unclamped while Active wins",
  ).toBeGreaterThanOrEqual(30);
  expect(recovered.clamp).toBe("2");
  return { active, recovered };
}

test("BC-17.7.B.2: newly enabled pseudo-element typography and the generated-box clamp — Design, Preview, Export", async ({
  page,
  browserName,
}) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1600, height: 2000 });
  await gotoApp(page);
  await importDocument(page, DOCUMENT, "gen");
  await page.addStyleTag({ content: FONT_FACE });
  await page.evaluate(() => document.fonts.ready);
  const canvas: Locate = (id) =>
    page.locator(`${SURFACE} [data-node-id="${id}"]`);
  const evidence: Record<string, unknown> = { browserName };

  await page.mouse.move(0, 0);
  evidence.design = await surface(page, canvas, browserName, "design");

  await page.getByRole("button", { name: "Enter Preview" }).click();
  await expect(
    page.getByRole("button", { name: "Exit Preview" }),
  ).toBeVisible();
  await page.mouse.move(0, 0);
  evidence.preview = await surface(page, canvas, browserName, "preview");
  evidence.previewPress = await pressGenerated(page, canvas);

  const exported = exportHtmlCss(DOCUMENT, {
    mode: "standalone",
    title: "Stage B.2",
  });
  expect(exported.ok).toBe(true);
  const exportPage = await page.context().newPage();
  await exportPage.setViewportSize({ width: 1600, height: 2000 });
  await exportPage.setContent(exported.files[0].content);
  await exportPage.addStyleTag({ content: FONT_FACE });
  await exportPage.evaluate(() => document.fonts.ready);
  const byId: Locate = (id) => exportPage.locator(`#${id}`);
  await exportPage.mouse.move(0, 0);
  evidence.export = await surface(exportPage, byId, browserName, "export");
  evidence.exportPress = await pressGenerated(exportPage, byId);

  // Parity: the same visibility on every surface.
  expect((evidence.preview as { visible: unknown }).visible).toEqual(
    (evidence.design as { visible: unknown }).visible,
  );
  expect((evidence.export as { visible: unknown }).visible).toEqual(
    (evidence.design as { visible: unknown }).visible,
  );
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(
    path.join(OUT, `${browserName}.json`),
    JSON.stringify(evidence, null, 1),
  );
});
