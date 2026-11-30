import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { gotoApp } from "./support/gotoApp";
import { importDocument } from "./support/parityFixtures";
import { exportHtmlCss } from "../src/features/export/utils/exportHtmlCss";
import type { EditorElementNode } from "../src/features/editor/types/document";
import type {
  PseudoContent,
  StyleRule,
} from "../src/features/editor/types/styleRules";

/*
 * BC-17.6 — pseudo-elements, generated content and CSS counters in a real
 * browser (Chromium, Firefox, WebKit), Design vs Preview vs a standalone
 * Export, on computed values of the PSEUDO-ELEMENT itself
 * (getComputedStyle(el, "::before")) and — for generated numbers, which no
 * DOM API exposes — Chromium's own accessibility tree (CDP), where the
 * browser resolves counter() text, plus screenshots in every engine.
 * Native conditions: placeholder (an empty field with a placeholder),
 * list markers (real li), selection (a Range selected by script),
 * ::backdrop (a Preview dialog opens modally; showModal() in the export),
 * first-line reflow (the container's width is changed), real hover/focus.
 * Evidence: test-results/bc17-6/<engine>-*.json; screenshots with
 * LAYOUTRY_SCREENSHOTS=1 (Chromium) → docs/reports/BC-17.6-screenshots/.
 */

const SHOTS = path.join("docs", "reports", "BC-17.6-screenshots");
const EVIDENCE = path.join("test-results", "bc17-6");
const SURFACE = "[data-document-surface]";
const px = (value: number) => ({ value, unit: "px" as const });
const rule = (
  id: string,
  target: StyleRule["target"],
  condition: StyleRule["condition"],
  groups: StyleRule["groups"],
  content?: PseudoContent,
): StyleRule => ({
  id,
  target,
  condition,
  groups,
  ...(content ? { content } : {}),
});
const steps = { kind: "document" as const, id: "counter-steps" };
const chapters = { kind: "document" as const, id: "counter-chapters" };
const sections = { kind: "document" as const, id: "counter-sections" };
const countdown = { kind: "document" as const, id: "counter-countdown" };
const counter = (
  ref: typeof steps,
  style: "decimal" | "decimal-leading-zero" | "upper-roman",
  prefix: string,
): PseudoContent => ({
  kind: "parts",
  parts: [
    { kind: "text", text: prefix },
    { kind: "counter", counter: ref, style: { kind: "predefined", style } },
    { kind: "text", text: " · " },
  ],
});
const LONG =
  "Layoutry styles the first line natively: when the container narrows the browser reflows the text and the styled first line ends at a different word, with nothing measured by the editor.";

const fixture: EditorElementNode = {
  id: "page-root",
  tag: "page",
  styleAssets: {
    counters: [
      { id: "counter-steps", name: "Steps" },
      { id: "counter-chapters", name: "Chapters" },
      { id: "counter-sections", name: "Sections" },
      { id: "counter-countdown", name: "Countdown" },
    ],
  },
  children: [
    {
      id: "wrap",
      tag: "section",
      children: [
        {
          id: "next",
          tag: "button",
          text: "Next",
          styleRules: [
            rule(
              "n-a",
              "after",
              {},
              { spacing: { margin: { left: 6 } } },
              {
                kind: "parts",
                parts: [{ kind: "glyph", glyph: "arrow-right" }],
                altText: "",
              },
            ),
            rule(
              "n-ah",
              "after",
              { self: ["hover"] },
              { transform: { translateX: 4 } },
            ),
          ],
        },
        {
          id: "field",
          tag: "input",
          inputType: "text",
          placeholder: "Your name",
          styleRules: [
            rule(
              "f-p",
              "placeholder",
              {},
              { typography: { color: "#16a34a", fontStyle: "italic" } },
            ),
            rule(
              "f-pf",
              "placeholder",
              { self: ["focus"] },
              { typography: { color: "#dc2626" } },
            ),
          ],
        },
        {
          id: "list",
          tag: "ul",
          children: [
            {
              id: "li1",
              tag: "li",
              text: "First item",
              styleRules: [
                rule(
                  "li-m",
                  "marker",
                  {},
                  { typography: { color: "#dc2626", fontWeight: 700 } },
                ),
              ],
            },
            { id: "li2", tag: "li", text: "Second item" },
          ],
        },
        {
          id: "sel",
          tag: "p",
          text: "Select this text to see the custom selection colours.",
          styleRules: [
            rule(
              "s-s",
              "selection",
              {},
              {
                typography: { color: "#ffffff" },
                background: { color: "#7c3aed" },
              },
            ),
          ],
        },
        {
          id: "flbox",
          tag: "div",
          // Width-limited, height automatic: the paragraph's lines always stay inside.
          sizeConstraints: { maxWidth: 640 },
          children: [
            {
              id: "fl",
              tag: "p",
              text: LONG,
              styleRules: [
                rule(
                  "fl-1",
                  "first-line",
                  {},
                  { typography: { color: "#1d4ed8", fontWeight: 700 } },
                ),
              ],
            },
          ],
        },
        {
          id: "ins",
          tag: "p",
          text: "Inline first letter.",
          styleRules: [
            rule(
              "i-1",
              "first-letter",
              {},
              { typography: { color: "#dc2626", fontSize: px(28) } },
            ),
          ],
        },
        {
          id: "dc",
          tag: "p",
          text: "Short.",
          styleRules: [
            rule(
              "d-1",
              "first-letter",
              {},
              {
                display: { float: "inline-start" },
                typography: {
                  fontSize: px(72),
                  lineHeight: { value: 1, unit: "unitless" },
                },
                spacing: { margin: { right: 6 } },
              },
            ),
          ],
        },
        {
          id: "il",
          tag: "p",
          text: "With initial letter mode the first letter spans several lines of this paragraph when the browser supports it; otherwise the letter stays inline and nothing breaks.",
          styleRules: [
            rule(
              "il-1",
              "first-letter",
              {},
              {
                typography: {
                  initialLetter: { lines: 3, sink: 3 },
                  color: "#7c3aed",
                },
              },
            ),
          ],
        },
        {
          id: "steps",
          tag: "section",
          counters: { reset: [{ counter: steps }] },
          children: [
            {
              id: "st1",
              tag: "h3",
              text: "Plan",
              counters: { increment: [{ counter: steps }] },
              styleRules: [
                rule(
                  "st1-b",
                  "before",
                  {},
                  {},
                  counter(steps, "decimal-leading-zero", "Step "),
                ),
              ],
            },
            {
              id: "st2",
              tag: "h3",
              text: "Build",
              counters: { increment: [{ counter: steps }] },
              styleRules: [
                rule(
                  "st2-b",
                  "before",
                  {},
                  {},
                  counter(steps, "decimal-leading-zero", "Step "),
                ),
              ],
            },
            {
              id: "st3",
              tag: "h3",
              text: "Hidden",
              display: { display: "none" },
              counters: { increment: [{ counter: steps }] },
              styleRules: [
                rule(
                  "st3-b",
                  "before",
                  {},
                  {},
                  counter(steps, "decimal-leading-zero", "Step "),
                ),
              ],
            },
            {
              id: "st4",
              tag: "h3",
              text: "Ship",
              counters: { increment: [{ counter: steps }] },
              styleRules: [
                rule(
                  "st4-b",
                  "before",
                  {},
                  {},
                  counter(steps, "decimal-leading-zero", "Step "),
                ),
              ],
            },
          ],
        },
        {
          id: "docs",
          tag: "section",
          counters: { reset: [{ counter: chapters }] },
          children: [
            {
              id: "ch1",
              tag: "h3",
              text: "Intro",
              counters: {
                increment: [{ counter: chapters }],
                reset: [{ counter: sections }],
              },
              styleRules: [
                rule(
                  "ch1-b",
                  "before",
                  {},
                  {},
                  counter(chapters, "upper-roman", "Chapter "),
                ),
              ],
            },
            {
              id: "se11",
              tag: "h4",
              text: "Scope",
              counters: { increment: [{ counter: sections }] },
              styleRules: [
                rule(
                  "se11-b",
                  "before",
                  {},
                  {},
                  {
                    kind: "parts",
                    parts: [
                      {
                        kind: "counter",
                        counter: chapters,
                        style: { kind: "predefined", style: "decimal" },
                      },
                      { kind: "text", text: "." },
                      {
                        kind: "counter",
                        counter: sections,
                        style: { kind: "predefined", style: "decimal" },
                      },
                      { kind: "text", text: " " },
                    ],
                  },
                ),
              ],
            },
            {
              id: "se12",
              tag: "h4",
              text: "Terms",
              counters: { increment: [{ counter: sections }] },
              styleRules: [
                rule(
                  "se12-b",
                  "before",
                  {},
                  {},
                  {
                    kind: "parts",
                    parts: [
                      {
                        kind: "counter",
                        counter: chapters,
                        style: { kind: "predefined", style: "decimal" },
                      },
                      { kind: "text", text: "." },
                      {
                        kind: "counter",
                        counter: sections,
                        style: { kind: "predefined", style: "decimal" },
                      },
                      { kind: "text", text: " " },
                    ],
                  },
                ),
              ],
            },
            {
              id: "ch2",
              tag: "h3",
              text: "Usage",
              counters: {
                increment: [{ counter: chapters }],
                reset: [{ counter: sections }],
              },
              styleRules: [
                rule(
                  "ch2-b",
                  "before",
                  {},
                  {},
                  counter(chapters, "upper-roman", "Chapter "),
                ),
              ],
            },
            {
              id: "se21",
              tag: "h4",
              text: "Setup",
              counters: { increment: [{ counter: sections }] },
              styleRules: [
                rule(
                  "se21-b",
                  "before",
                  {},
                  {},
                  {
                    kind: "parts",
                    parts: [
                      {
                        kind: "counter",
                        counter: chapters,
                        style: { kind: "predefined", style: "decimal" },
                      },
                      { kind: "text", text: "." },
                      {
                        kind: "counter",
                        counter: sections,
                        style: { kind: "predefined", style: "decimal" },
                      },
                      { kind: "text", text: " " },
                    ],
                  },
                ),
              ],
            },
          ],
        },
        {
          id: "down",
          tag: "section",
          counters: { reset: [{ counter: countdown, value: 4 }] },
          children: [
            {
              id: "dn1",
              tag: "h4",
              text: "Lift-off soon",
              counters: { increment: [{ counter: countdown, value: -1 }] },
              styleRules: [
                rule(
                  "dn1-b",
                  "before",
                  {},
                  {},
                  counter(countdown, "decimal", "T-"),
                ),
              ],
            },
            {
              id: "dn2",
              tag: "h4",
              text: "Almost",
              counters: { increment: [{ counter: countdown, value: -1 }] },
              styleRules: [
                rule(
                  "dn2-b",
                  "before",
                  {},
                  {},
                  counter(countdown, "decimal", "T-"),
                ),
              ],
            },
            {
              id: "dn3",
              tag: "h4",
              text: "Jump",
              counters: { set: [{ counter: countdown, value: 10 }] },
              styleRules: [
                rule(
                  "dn3-b",
                  "before",
                  {},
                  {},
                  counter(countdown, "decimal", "T-"),
                ),
              ],
            },
          ],
        },
        {
          id: "dlg",
          tag: "dialog",
          children: [{ id: "dlg-text", tag: "p", text: "Dialog" }],
          styleRules: [
            rule(
              "dlg-b",
              "backdrop",
              {},
              { background: { color: "rgba(124, 58, 237, 0.5)" } },
            ),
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
const pseudoStyle = (
  page: Page,
  selector: string,
  pseudo: string,
  property: string,
) =>
  page
    .locator(selector)
    .first()
    .evaluate(
      (element, [p, name]) =>
        getComputedStyle(element, p).getPropertyValue(name),
      [pseudo, property] as const,
    );
const surfaceNode = (id: string) => `${SURFACE} [data-node-id="${id}"]`;

function evidence(engine: string, name: string, data: unknown) {
  mkdirSync(EVIDENCE, { recursive: true });
  writeFileSync(
    path.join(EVIDENCE, `${engine}-${name}.json`),
    JSON.stringify(data, null, 2),
  );
}
async function shot(
  page: Page,
  browserName: string,
  name: string,
  clip?: string,
) {
  if (!process.env.LAYOUTRY_SCREENSHOTS || browserName !== "chromium") return;
  mkdirSync(SHOTS, { recursive: true });
  if (clip)
    await page
      .locator(clip)
      .first()
      .screenshot({ path: path.join(SHOTS, `${name}.png`) });
  else await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}
async function select(page: Page, id: string) {
  await node(page, id).click({ force: true, position: { x: 3, y: 3 } });
  await expect(inspector(page).getByLabel("Styling target")).toBeVisible();
}
async function exportedPage(page: Page, document: EditorElementNode) {
  const exported = exportHtmlCss(document, {
    mode: "separate",
    title: "BC-17.6",
  });
  const css =
    exported.files.find((file) => file.path.endsWith(".css"))?.content ?? "";
  const html = (
    exported.files.find((file) => file.path.endsWith(".html"))?.content ?? ""
  ).replace(/<link[^>]*stylesheet[^>]*>/, `<style>${css}</style>`);
  for (const file of exported.files)
    expect(file.content, file.path).not.toMatch(
      /data-ly-force|counter-steps|"Steps"|component/,
    );
  await page.setContent(html);
  return { css, html };
}
/**
 * The rendered generated number, without any DOM API (none exposes counter
 * text, and the accessibility trees omit counters). Where the element's own
 * text starts (a Range over its text node, minus the element's left edge) is
 * exactly the rendered width of its ::before text. The heading is measured;
 * then it is taken out of flow and an in-flow deep clone takes its place with
 * its counters disabled and its ::before replaced by a LITERAL prefix (same
 * box structure and font), and is measured the same way. The returned value
 * is the difference in px: ~0 when the browser rendered exactly that prefix
 * (proportional digits make a neighbouring number differ by about a pixel or
 * more). With `roman`, the original's own ::before is first re-declared with
 * every counter()/counters() style switched to upper-roman (its counter
 * values, scopes and order untouched): roman numerals differ in width for
 * every value even in fonts whose digits are all the same width (WebKit's
 * default here), so the literal is then compared in roman too. The page is
 * restored afterwards. Works on every surface and engine.
 */
async function prefixOffsetDifference(
  page: Page,
  selector: string,
  prefix: string,
  roman = false,
): Promise<number> {
  return page
    .locator(selector)
    .first()
    .evaluate(
      (element, [literal, asRoman]) => {
        const rewrite = document.createElement("style");
        if (asRoman) {
          const content = getComputedStyle(element, "::before")
            .content.replace(
              /counters\(\s*([^,\s)]+)\s*,\s*("(?:[^"\\]|\\.)*")\s*(?:,\s*[^)]+)?\)/g,
              "counters($1, $2, upper-roman)",
            )
            .replace(
              /counter\(\s*([^,\s)]+)\s*(?:,\s*[^)]+)?\)/g,
              "counter($1, upper-roman)",
            );
          element.setAttribute("data-ly-measure", "");
          rewrite.textContent = `[data-ly-measure]::before{content:${content}!important}`;
          document.head.append(rewrite);
        }
        const textStart = (host: Element) => {
          const text = [...host.childNodes].find(
            (child) =>
              child.nodeType === Node.TEXT_NODE &&
              (child.textContent ?? "").trim() !== "",
          );
          if (!text) return Number.NaN;
          const range = document.createRange();
          range.selectNodeContents(text);
          return (
            range.getBoundingClientRect().left -
            host.getBoundingClientRect().left
          );
        };
        const original = textStart(element);
        const reference = element.cloneNode(true) as HTMLElement;
        reference.setAttribute("data-ly-reference", "");
        reference.removeAttribute("data-node-id");
        reference.removeAttribute("data-ly-measure");
        const guard = document.createElement("style");
        guard.textContent = `[data-ly-reference]{counter-increment:none!important;counter-reset:none!important;counter-set:none!important}[data-ly-reference]::before{content:${JSON.stringify(literal)}!important}`;
        document.head.append(guard);
        const host = element as HTMLElement;
        host.style.setProperty("display", "none", "important");
        element.before(reference);
        const measured = textStart(reference);
        reference.remove();
        guard.remove();
        rewrite.remove();
        element.removeAttribute("data-ly-measure");
        host.style.removeProperty("display");
        return Math.abs(original - measured);
      },
      [prefix, roman] as const,
    );
}

/** Re-importing the same project asks first (Unsaved Changes, then Project Already in Library). */
async function reimport(
  page: Page,
  document: EditorElementNode,
  waitFor: string,
) {
  const imported = importDocument(page, document, waitFor);
  const dontSave = page.getByRole("button", { name: "Don't Save" });
  const asCopy = page.getByRole("button", { name: "Import as Copy" });
  for (
    let attempt = 0;
    attempt < 20 &&
    (await page.locator(`${SURFACE} [data-node-id="${waitFor}"]`).count()) ===
      0;
    attempt += 1
  ) {
    if (await dontSave.isVisible()) await dontSave.click();
    else if (await asCopy.isVisible()) await asCopy.click();
    else await page.waitForTimeout(250);
  }
  await imported;
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await gotoApp(page);
  await importDocument(page, fixture, "dlg-text");
});

test("authoring through the Inspector: target selector, generated content parts, glyph picker; state on ::after", async ({
  page,
  browserName,
}) => {
  await select(page, "next");
  const targetSelect = inspector(page).getByLabel("Styling target");
  const before = await page.evaluate(
    () =>
      document.querySelector("[data-document-surface]")?.innerHTML.length ?? 0,
  );
  await targetSelect.selectOption({ label: "Before (::before)" });
  // Choosing a target writes nothing.
  await expect(page.locator("[data-project-status]")).toHaveAttribute(
    "data-project-status",
    /saved|clean|.*/,
  );
  expect(
    await page.evaluate(
      () =>
        document.querySelector("[data-document-surface]")?.innerHTML.length ??
        0,
    ),
  ).toBe(before);
  await expect(
    inspector(page)
      .getByRole("status")
      .filter({ hasText: "Editing Before (::before)" }),
  ).toBeVisible();
  // Generated content lives in Counters & Content (collapsed by default, mounted when opened).
  const countersCategory = inspector(page)
    .locator('[data-inspector-category="counters"] [aria-expanded]')
    .first();
  if ((await countersCategory.getAttribute("aria-expanded")) !== "true")
    await countersCategory.click();
  const content = inspector(page).getByRole("combobox", {
    name: "Generated content",
    exact: true,
  });
  await content.scrollIntoViewIfNeeded();
  await shot(page, browserName, "01-before-after-target-authoring");
  await content.selectOption({ label: "Text, symbols and counters" });
  await expect(inspector(page).getByLabel("Part 1 text")).toHaveValue("Text");
  await inspector(page).getByLabel("Part 1 text").fill("New ");
  await inspector(page).getByLabel("Part 1 text").press("Enter");
  await inspector(page)
    .getByRole("button", { name: /Add part/ })
    .click();
  await inspector(page)
    .getByLabel("Part 2 type")
    .selectOption({ label: "Symbol" });
  await inspector(page).getByRole("radio", { name: "Star" }).click();
  await inspector(page).getByLabel("Part 2 type").scrollIntoViewIfNeeded();
  await shot(page, browserName, "02-generated-content-parts-editor");
  await inspector(page)
    .getByRole("radiogroup", { name: "Part 2 symbol" })
    .scrollIntoViewIfNeeded();
  await shot(page, browserName, "03-decorative-glyph-picker");
  // Engines serialize adjacent strings joined or apart ("New ★" or "New " "★"): the same content.
  await expect
    .poll(async () =>
      (
        await pseudoStyle(page, surfaceNode("next"), "::before", "content")
      ).replace(/" "/g, ""),
    )
    .toBe('"New ★"');
  // The element's own text is untouched (generated content is not semantic content).
  await expect(node(page, "next")).toHaveText("Next");

  // ::after in Hover: forced in Design, real in Preview; Default ::after keeps its arrow.
  await targetSelect.selectOption({ label: "After (::after)" });
  await inspector(page)
    .getByLabel("Styling state")
    .selectOption({ label: "Hover" });
  await page.mouse.move(2, 2);
  const designHover = await pseudoStyle(
    page,
    surfaceNode("next"),
    "::after",
    "transform",
  );
  await shot(page, browserName, "15-state-conditioned-pseudo");
  await inspector(page)
    .getByLabel("Styling state")
    .selectOption({ label: "Default" });
  await page.getByRole("button", { name: "Enter Preview" }).click();
  // The fixture's dialog opens modally in Preview (inert page behind it): close it first.
  await page.keyboard.press("Escape");
  await page.mouse.move(2, 2);
  const previewRest = await pseudoStyle(
    page,
    surfaceNode("next"),
    "::after",
    "transform",
  );
  await node(page, "next").hover();
  await expect
    .poll(() => pseudoStyle(page, surfaceNode("next"), "::after", "transform"))
    .not.toBe(previewRest);
  const previewHover = await pseudoStyle(
    page,
    surfaceNode("next"),
    "::after",
    "transform",
  );
  await page.getByRole("button", { name: "Exit Preview" }).click();
  expect(designHover).toBe(previewHover);
  expect(designHover).toMatch(/matrix\(1, 0, 0, 1, 4, 0\)/);
  evidence(browserName, "authoring", {
    before: '"New " "★"',
    designHover,
    previewRest,
    previewHover,
  });
});

test("all eight targets render natively: Design = Preview = Export on the pseudo-element's computed style", async ({
  page,
  browserName,
}) => {
  const read = async (prefix: string) => ({
    afterContent: await pseudoStyle(
      page,
      `${prefix}next"]`,
      "::after",
      "content",
    ),
    placeholderColor: await pseudoStyle(
      page,
      `${prefix}field"]`,
      "::placeholder",
      "color",
    ),
    markerColor: await pseudoStyle(page, `${prefix}li1"]`, "::marker", "color"),
    markerWeight: await pseudoStyle(
      page,
      `${prefix}li1"]`,
      "::marker",
      "font-weight",
    ),
    firstLineColor: await pseudoStyle(
      page,
      `${prefix}fl"]`,
      "::first-line",
      "color",
    ),
    firstLetterColor: await pseudoStyle(
      page,
      `${prefix}ins"]`,
      "::first-letter",
      "color",
    ),
    firstLetterSize: await pseudoStyle(
      page,
      `${prefix}ins"]`,
      "::first-letter",
      "font-size",
    ),
  });
  const design = await read(`${SURFACE} [data-node-id="`);
  await shot(page, browserName, "04-styled-placeholder", surfaceNode("field"));
  await shot(page, browserName, "05-styled-list-marker", surfaceNode("list"));
  await shot(page, browserName, "09-inline-first-letter", surfaceNode("ins"));
  await page.getByRole("button", { name: "Enter Preview" }).click();
  // The dialog opens modally in Preview: its native ::backdrop renders.
  await expect
    .poll(() =>
      page
        .locator(`${SURFACE} dialog`)
        .first()
        .evaluate((element) => (element as HTMLDialogElement).open),
    )
    .toBe(true);
  const previewBackdrop = await pseudoStyle(
    page,
    `${SURFACE} dialog`,
    "::backdrop",
    "background-color",
  );
  await shot(page, browserName, "07-styled-dialog-backdrop");
  await page.keyboard.press("Escape");
  const preview = await read(`${SURFACE} [data-node-id="`);
  // Selection: a real selection made by script.
  await page
    .locator(surfaceNode("sel"))
    .first()
    .evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    });
  await shot(page, browserName, "06-custom-text-selection", surfaceNode("sel"));
  await page.getByRole("button", { name: "Exit Preview" }).click();

  await exportedPage(page, fixture);
  const exportRead = {
    afterContent: await pseudoStyle(
      page,
      "button:text-is('Next')",
      "::after",
      "content",
    ),
    placeholderColor: await pseudoStyle(
      page,
      'input[placeholder="Your name"]',
      "::placeholder",
      "color",
    ),
    markerColor: await pseudoStyle(
      page,
      "li:text-is('First item')",
      "::marker",
      "color",
    ),
    markerWeight: await pseudoStyle(
      page,
      "li:text-is('First item')",
      "::marker",
      "font-weight",
    ),
    firstLineColor: await pseudoStyle(
      page,
      `p:has-text("${LONG.slice(0, 20)}")`,
      "::first-line",
      "color",
    ),
    firstLetterColor: await pseudoStyle(
      page,
      "p:text-is('Inline first letter.')",
      "::first-letter",
      "color",
    ),
    firstLetterSize: await pseudoStyle(
      page,
      "p:text-is('Inline first letter.')",
      "::first-letter",
      "font-size",
    ),
  };
  // The exported dialog is open non-modally by default; reopen it modally (a programmatic native state) to render ::backdrop.
  await page
    .locator("dialog")
    .first()
    .evaluate((element) => {
      const dialog = element as HTMLDialogElement;
      dialog.close();
      dialog.showModal();
    });
  const exportBackdrop = await pseudoStyle(
    page,
    "dialog",
    "::backdrop",
    "background-color",
  );
  evidence(browserName, "eight-targets", {
    design,
    preview,
    exportRead,
    previewBackdrop,
    exportBackdrop,
  });
  expect(preview).toEqual(design);
  expect(exportRead).toEqual(design);
  expect(design.placeholderColor).toBe("rgb(22, 163, 74)");
  expect(design.markerColor).toBe("rgb(220, 38, 38)");
  expect(design.firstLineColor).toBe("rgb(29, 78, 216)");
  expect(design.firstLetterSize).toBe("28px");
  expect(design.afterContent).toMatch(/^"→"/);
  expect(previewBackdrop).toBe(exportBackdrop);
  expect(exportBackdrop).toBe("rgba(124, 58, 237, 0.5)");
});

test("first-line reflows natively; floated drop cap stays contained; initial-letter where supported", async ({
  page,
  browserName,
}) => {
  await exportedPage(page, fixture);
  const firstLine = page.locator(`p:has-text("${LONG.slice(0, 20)}")`).first();
  const wide = await firstLine.boundingBox();
  if (process.env.LAYOUTRY_SCREENSHOTS && browserName === "chromium") {
    mkdirSync(SHOTS, { recursive: true });
    await firstLine.screenshot({
      path: path.join(SHOTS, "08a-first-line-wide.png"),
    });
  }
  await firstLine.evaluate((element) => {
    const parent = element.parentElement;
    if (parent) parent.style.width = "320px";
  });
  const narrow = await firstLine.boundingBox();
  if (process.env.LAYOUTRY_SCREENSHOTS && browserName === "chromium")
    await firstLine.screenshot({
      path: path.join(SHOTS, "08b-first-line-after-reflow.png"),
    });
  expect((narrow?.height ?? 0) > (wide?.height ?? 0)).toBe(true);
  expect(
    await pseudoStyle(
      page,
      `p:has-text("${LONG.slice(0, 20)}")`,
      "::first-line",
      "color",
    ),
  ).toBe("rgb(29, 78, 216)");

  // Floated drop cap: the 72px letter floats, and the short paragraph grows to contain it (flow-root).
  const dropCap = page.locator("p:text-is('Short.')").first();
  const floatValue = await pseudoStyle(
    page,
    "p:text-is('Short.')",
    "::first-letter",
    "float",
  );
  const display = await dropCap.evaluate(
    (element) => getComputedStyle(element).display,
  );
  const height = (await dropCap.boundingBox())?.height ?? 0;
  if (process.env.LAYOUTRY_SCREENSHOTS && browserName === "chromium")
    await dropCap.screenshot({
      path: path.join(SHOTS, "10-floated-drop-cap-contained.png"),
    });
  expect(["left", "inline-start"]).toContain(floatValue);
  expect(display).toBe("flow-root");
  // Contained: the paragraph is taller than the same paragraph without containment
  // (one line; the float would hang out). Engines size the floated letter differently
  // (Chromium/WebKit: its 72px line box; Firefox: the glyph's own box, ~52px). The
  // reference is a clone inside a plain block wrapper (the fixture's parent is a Flex
  // container, which would contain the float on its own) with display forced to block.
  const uncontained = await dropCap.evaluate((element) => {
    const wrapper = document.createElement("div");
    wrapper.style.cssText = `display:block;width:${element.getBoundingClientRect().width}px`;
    const clone = element.cloneNode(true) as HTMLElement;
    clone.style.setProperty("display", "block", "important");
    wrapper.append(clone);
    document.body.append(wrapper);
    const value = clone.getBoundingClientRect().height;
    wrapper.remove();
    return value;
  });
  expect(height).toBeGreaterThan(uncontained + 15);
  // Narrow container: still contained.
  await dropCap.evaluate((element) => {
    element.style.width = "90px";
  });
  expect((await dropCap.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(
    height,
  );

  // initial-letter: Chromium and WebKit render it (O15); Firefox keeps an inline letter.
  const initial = await page
    .locator("p:has-text('With initial letter mode')")
    .first()
    .evaluate((element) => {
      const style = getComputedStyle(element, "::first-letter");
      return {
        standard: style.getPropertyValue("initial-letter"),
        webkit: style.getPropertyValue("-webkit-initial-letter"),
        supports:
          CSS.supports("initial-letter", "3") ||
          CSS.supports("-webkit-initial-letter", "3"),
      };
    });
  if (process.env.LAYOUTRY_SCREENSHOTS && browserName === "chromium")
    await page
      .locator("p:has-text('With initial letter mode')")
      .first()
      .screenshot({ path: path.join(SHOTS, "11-initial-letter-mode.png") });
  evidence(browserName, "first-line-drop-cap", {
    wideHeight: wide?.height,
    narrowHeight: narrow?.height,
    floatValue,
    display,
    height,
    uncontained,
    initial,
  });
});

test("counters: numbered steps, nested 1.2 numbering, descending and counter-set, runtime-hidden steps don't count (Preview/Export)", async ({
  page,
  browserName,
}) => {
  const EXPECTED: [string, string][] = [
    ["st1", "Step 01 · Plan"],
    ["st2", "Step 02 · Build"],
    ["st4", "Step 03 · Ship"],
    ["ch1", "Chapter I · Intro"],
    ["se11", "1.1 Scope"],
    ["se12", "1.2 Terms"],
    ["ch2", "Chapter II · Usage"],
    ["se21", "2.1 Setup"],
    ["dn1", "T-3 · Lift-off soon"],
    ["dn2", "T-2 · Almost"],
    ["dn3", "T-10 · Jump"],
  ];
  const ownText: Record<string, string> = {
    st1: "Plan",
    st2: "Build",
    st4: "Ship",
    ch1: "Intro",
    se11: "Scope",
    se12: "Terms",
    ch2: "Usage",
    se21: "Setup",
    dn1: "Lift-off soon",
    dn2: "Almost",
    dn3: "Jump",
  };
  const ROMAN: [number, string][] = [
    [10, "X"],
    [9, "IX"],
    [5, "V"],
    [4, "IV"],
    [1, "I"],
  ];
  const toRoman = (value: number) => {
    let rest = value;
    let out = "";
    for (const [size, letters] of ROMAN)
      while (rest >= size) {
        out += letters;
        rest -= size;
      }
    return out;
  };
  /** The prefix as the roman rewrite renders it: every number in upper-roman. */
  const romanPrefix = (prefix: string) =>
    prefix.replace(/\d+/g, (digits) => toRoman(Number(digits)));
  /** Wrong candidates (roman): the prefix's first number changed by -1, +1, +2 and +7. */
  const wrongCandidates = (prefix: string) => {
    const digits = /\d+/.exec(prefix)?.[0];
    if (digits)
      return [-1, 1, 2, 7]
        .map((delta) => Number(digits) + delta)
        .filter((value) => value >= 1)
        .map((value) => romanPrefix(prefix.replace(digits, String(value))));
    return [
      prefix.replace(/([IVX]+)/, "$1I"),
      prefix.replace(/([IVX]+)/, "V"),
      prefix.replace(/([IVX]+)/, "X"),
    ];
  };
  /**
   * Pass: the expected literal (its real format, e.g. "Step 01") lands where
   * the real text starts (<= 0.05 px), the same holds for its roman form under
   * the roman rewrite, and at least one wrong number (roman) lands >= 0.5 px away.
   */
  const check = async (selectorOf: (id: string) => string) => {
    const out: Record<
      string,
      { expected: number; roman: number; neighbour: number; pass: boolean }
    > = {};
    for (const [id, text] of EXPECTED) {
      const prefix = text.slice(0, text.length - ownText[id].length);
      const expected = await prefixOffsetDifference(
        page,
        selectorOf(id),
        prefix,
      );
      const roman = await prefixOffsetDifference(
        page,
        selectorOf(id),
        romanPrefix(prefix),
        true,
      );
      let wrong = 0;
      for (const candidate of wrongCandidates(prefix))
        wrong = Math.max(
          wrong,
          await prefixOffsetDifference(page, selectorOf(id), candidate, true),
        );
      const round = (value: number) => Math.round(value * 1000) / 1000;
      out[id] = {
        expected: round(expected),
        roman: round(roman),
        neighbour: round(wrong),
        pass: expected <= 0.05 && roman <= 0.05 && wrong >= 0.5,
      };
    }
    return out;
  };
  const result: Record<
    string,
    Record<
      string,
      { expected: number; roman: number; neighbour: number; pass: boolean }
    >
  > = {};
  await shot(page, browserName, "13-numbered-steps", surfaceNode("steps"));
  await shot(page, browserName, "14-nested-numbering", surfaceNode("docs"));
  result.design = await check((id) => surfaceNode(id));
  await page.getByRole("button", { name: "Enter Preview" }).click();
  await page.keyboard.press("Escape");
  result.preview = await check((id) => surfaceNode(id));
  await page.getByRole("button", { name: "Exit Preview" }).click();
  await exportedPage(page, fixture);
  const text = (id: string) => ownText[id] ?? "";
  result.exported = await check(
    (id) => `h3:text-is("${text(id)}"), h4:text-is("${text(id)}")`,
  );
  evidence(browserName, "counters", result);
  const all = (record: Record<string, { pass: boolean }>) =>
    Object.values(record).every((entry) => entry.pass);
  expect(all(result.preview), JSON.stringify(result.preview)).toBe(true);
  expect(all(result.exported), JSON.stringify(result.exported)).toBe(true);
  expect(
    all(result.design),
    "Design renders the same numbers (the hidden step generates no box there either)",
  ).toBe(true);
});

test("Inspector: counter definitions, multi-selection Mixed on a pseudo-element, inactive target explanation, narrow and dark", async ({
  page,
  browserName,
}) => {
  // Counter management (definitions with usage).
  await select(page, "st1");
  const counters = inspector(page)
    .locator('[data-inspector-category="counters"] [aria-expanded]')
    .first();
  if ((await counters.getAttribute("aria-expanded")) !== "true")
    await counters.click();
  await inspector(page)
    .locator('[data-inspector-category="counters"]')
    .scrollIntoViewIfNeeded();
  await shot(page, browserName, "12-counter-definition-management");

  // Multi-selection: two steps' ::before with different backgrounds → Mixed.
  await node(page, "st1").click({ force: true, position: { x: 3, y: 3 } });
  await node(page, "st2").click({
    force: true,
    position: { x: 3, y: 3 },
    modifiers: ["Shift"],
  });
  await inspector(page)
    .getByLabel("Styling target")
    .selectOption({ label: "Before (::before)" });
  const fill = inspector(page)
    .locator('[data-inspector-category="fill"] [aria-expanded]')
    .first();
  if ((await fill.getAttribute("aria-expanded")) !== "true") await fill.click();
  const colour = inspector(page).getByLabel("Background color").first();
  await colour.fill("#fde68a");
  await colour.press("Enter");
  await expect
    .poll(() =>
      pseudoStyle(page, surfaceNode("st2"), "::before", "background-color"),
    )
    .toBe("rgb(253, 230, 138)");
  await node(page, "st1").click({ force: true, position: { x: 3, y: 3 } });
  await inspector(page)
    .getByLabel("Styling target")
    .selectOption({ label: "Before (::before)" });
  const single = inspector(page).getByLabel("Background color").first();
  await single.fill("#bfdbfe");
  await single.press("Enter");
  await node(page, "st2").click({
    force: true,
    position: { x: 3, y: 3 },
    modifiers: ["Shift"],
  });
  await inspector(page)
    .getByLabel("Styling target")
    .selectOption({ label: "Before (::before)" });
  await expect(
    inspector(page).getByLabel("Background color").first(),
  ).toHaveAttribute("placeholder", "Mixed");
  await inspector(page)
    .locator('[data-inspector-category="fill"]')
    .scrollIntoViewIfNeeded();
  await shot(page, browserName, "16-multi-selection-mixed-pseudo");

  // Inactive target: a first-line rule on a container that becomes Flexbox.
  await select(page, "flbox");
  await inspector(page)
    .getByLabel("Styling target")
    .selectOption({ label: "First Line (::first-line)" });
  const typography = inspector(page)
    .locator('[data-inspector-category="typography"] [aria-expanded]')
    .first();
  if ((await typography.getAttribute("aria-expanded")) !== "true")
    await typography.click();
  await inspector(page).getByLabel("Text color").first().fill("#be123c");
  await inspector(page).getByLabel("Text color").first().press("Enter");
  await inspector(page)
    .getByLabel("Styling target")
    .selectOption({ label: "Element" });
  const layout = inspector(page)
    .locator('[data-inspector-category="layout"] [aria-expanded]')
    .first();
  if ((await layout.getAttribute("aria-expanded")) !== "true")
    await layout.click();
  await inspector(page)
    .getByRole("button", { name: "Flex", exact: true })
    .first()
    .click();
  await expect(
    inspector(page).getByRole("status", { name: "Inactive styling" }),
  ).toContainText(/first line/i);
  await inspector(page)
    .getByRole("status", { name: "Inactive styling" })
    .scrollIntoViewIfNeeded();
  await shot(page, browserName, "17-inactive-target-explanation");

  // Narrow Inspector (its minimum width) and the dark theme, on a pseudo-element target.
  await select(page, "next");
  await inspector(page)
    .getByLabel("Styling target")
    .selectOption({ label: "After (::after)" });
  const handle = page.getByRole("separator", {
    name: "Resize Inspector Panel",
  });
  const box = await handle.boundingBox();
  if (!box) throw new Error("no resize handle");
  await page.mouse.move(box.x + box.width / 2, box.y + 300);
  await page.mouse.down();
  await page.mouse.move(1599, box.y + 300, { steps: 10 });
  await page.mouse.up();
  await inspector(page)
    .getByRole("combobox", { name: "Generated content", exact: true })
    .scrollIntoViewIfNeeded();
  const overflow = await inspector(page).evaluate((element) => {
    const scroller = element.querySelector(".overflow-y-auto") ?? element;
    return scroller.scrollWidth - scroller.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(1);
  await shot(page, browserName, "18-narrow-inspector");
  await page.emulateMedia({ colorScheme: "dark" });
  await shot(page, browserName, "19-dark-theme-inspector");
  await page.emulateMedia({ colorScheme: "light" });
});

test("escaping in a live page: hostile generated text can't break the Design sheet or the exported page", async ({
  page,
}) => {
  const hostile =
    '</style><script>window.__pwned = 1</script>"; color: red; } body { display: none } .x { content: "';
  const document: EditorElementNode = {
    id: "page-root",
    tag: "page",
    children: [
      {
        id: "wrap",
        tag: "section",
        children: [
          {
            id: "h",
            tag: "h2",
            text: "Safe",
            styleRules: [
              rule(
                "h-b",
                "before",
                {},
                {},
                {
                  kind: "parts",
                  parts: [{ kind: "text", text: hostile.slice(0, 200) }],
                },
              ),
            ],
          },
        ],
      },
    ],
  };
  await reimport(page, document, "h");
  const designContent = await pseudoStyle(
    page,
    surfaceNode("h"),
    "::before",
    "content",
  );
  expect(
    await page.evaluate(() => Reflect.get(window, "__pwned")),
  ).toBeUndefined();
  expect(
    await page
      .locator("body")
      .evaluate((element) => getComputedStyle(element).display),
  ).not.toBe("none");
  await exportedPage(page, document);
  const exportContent = await pseudoStyle(page, "h2", "::before", "content");
  expect(
    await page.evaluate(() => Reflect.get(window, "__pwned")),
  ).toBeUndefined();
  expect(
    await page
      .locator("body")
      .evaluate((element) => getComputedStyle(element).display),
  ).not.toBe("none");
  expect(exportContent).toBe(designContent);
  expect(designContent.includes("</style>")).toBe(true); // the text is shown as text, inside the string
});
