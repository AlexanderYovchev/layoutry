import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  checkLiteral,
  checkPrefix,
  type MeasuredPseudo,
  type PrefixCheck,
} from "./support/counterOracle";
import { gotoApp } from "./support/gotoApp";
import { importDocument } from "./support/parityFixtures";
import type { EditorElementNode } from "../src/features/editor/types/document";
import type {
  PseudoContent,
  StyleRule,
} from "../src/features/editor/types/styleRules";

/*
 * BC-17.6.1 — the outstanding pseudo-element and counter evidence, in real
 * Chromium, Firefox and WebKit, on Design, Preview and a standalone Export
 * of the APP's current document (the Export dialog's Single HTML file):
 * QA-01 generated ::marker content (text, glyph, counter, nested counters,
 *   a Hover marker, reset to the native marker), authored in the Inspector;
 * QA-02 native renumbering after real structural commands (Structure panel
 *   Alt+Arrow moves, duplicate, delete, copy/paste, Undo/Redo), nested
 *   scopes, an independent sequence, runtime visibility;
 * QA-03 a live ::before gradient drag (target isolation, commit, Undo/Redo,
 *   Escape, pointer cancel, a Hover gesture, Disabled precedence, CSSOM
 *   mutation counts);
 * QA-04 drop-cap containment (geometry, Hover-only floats, mode
 *   transitions, resets, inactive rules, layout side effects, directions);
 * QA-05 the Backdrop notice and the native backdrop in Preview/Export.
 * Rendered numbers are read with the counter oracle (support/counterOracle)
 * — never from a counter() expression. Evidence JSON goes to
 * $LAYOUTRY_EVIDENCE_DIR (default test-results/bc17-6-1); screenshots with
 * LAYOUTRY_SCREENSHOTS=1 (Chromium) to docs/reports/BC-17.6.1-screenshots/.
 */

const SHOTS = path.join("docs", "reports", "BC-17.6.1-screenshots");
const EVIDENCE =
  process.env.LAYOUTRY_EVIDENCE_DIR ?? path.join("test-results", "bc17-6-1");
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
const ref = (id: string) => ({ kind: "document" as const, id });
const counterPart = (
  id: string,
  style: "decimal" | "decimal-leading-zero" | "upper-roman" = "decimal",
) => ({
  kind: "counter" as const,
  counter: ref(id),
  style: { kind: "predefined" as const, style },
});
const text = (value: string) => ({ kind: "text" as const, text: value });
const parts = (
  ...items: PseudoContent extends infer C
    ? C extends { kind: "parts"; parts: infer P }
      ? P
      : never
    : never
): PseudoContent => ({
  kind: "parts",
  parts: items,
});

const node = (page: Page, id: string) =>
  page.locator(`${SURFACE} [data-node-id="${id}"]`).first();
const inspector = (page: Page) =>
  page.locator("[data-inspector-palette]").first();
const byText = (scope: string, tags: string, value: string) =>
  `${scope} :is(${tags}):text-is("${value}")`;
const pseudoStyle = (target: Locator, pseudo: string, property: string) =>
  target
    .first()
    .evaluate(
      (element, [p, name]) =>
        getComputedStyle(element, p).getPropertyValue(name),
      [pseudo, property] as const,
    );
const tree = (page: Page) => page.getByRole("tree", { name: "Page structure" });
const row = (page: Page, name: string) =>
  tree(page)
    .getByRole("treeitem", { name: new RegExp(`^(Collapse |Expand )?${name}`) })
    .first();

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
  clip?: Locator,
) {
  if (!process.env.LAYOUTRY_SCREENSHOTS || browserName !== "chromium") return;
  mkdirSync(SHOTS, { recursive: true });
  if (clip)
    await clip.first().screenshot({ path: path.join(SHOTS, `${name}.png`) });
  else await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}
async function select(page: Page, id: string) {
  await node(page, id).click({ force: true, position: { x: 3, y: 3 } });
  await expect(inspector(page).getByLabel("Styling target")).toBeVisible();
}
async function openCategory(page: Page, category: string) {
  const toggle = inspector(page)
    .locator(`[data-inspector-category="${category}"] [aria-expanded]`)
    .first();
  if ((await toggle.getAttribute("aria-expanded")) !== "true")
    await toggle.click();
}
/** The app's CURRENT document, exported by the real Export dialog (Single HTML file), opened standalone in a new page. */
async function exportedCopy(page: Page): Promise<Page> {
  await page.getByRole("button", { name: "Export Code" }).click();
  const dialog = page.getByRole("dialog", { name: "Export Code" });
  await dialog.getByRole("radio", { name: /Single HTML file/ }).check();
  const code = dialog.getByTestId("export-code");
  await expect(code).toBeVisible();
  const html = (await code.textContent()) ?? "";
  await page.keyboard.press("Escape");
  expect(html).toContain("<style");
  expect(html).not.toMatch(
    /data-node-id|data-document-surface|data-ly-force|data-ly-measure/,
  );
  const out = await page.context().newPage();
  await out.setViewportSize({ width: 1600, height: 1000 });
  await out.setContent(html);
  return out;
}
async function enterPreview(page: Page) {
  await page.getByRole("button", { name: "Enter Preview" }).click();
  await expect(
    page.getByRole("button", { name: "Exit Preview" }),
  ).toBeVisible();
}
async function exitPreview(page: Page) {
  await page.getByRole("button", { name: "Exit Preview" }).click();
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await gotoApp(page);
});

// ---------------------------------------------------------------------------
// QA-01 — generated ::marker content
// ---------------------------------------------------------------------------

const markerFixture: EditorElementNode = {
  id: "page-root",
  tag: "page",
  styleAssets: {
    counters: [
      { id: "counter-steps", name: "Steps" },
      { id: "counter-outline", name: "Outline" },
    ],
  },
  children: [
    {
      id: "mk",
      tag: "ul",
      displayName: "Marker list",
      counters: { reset: [{ counter: ref("counter-steps") }] },
      children: [
        {
          id: "mk-text",
          tag: "li",
          text: "Text marker",
          styleRules: [rule("mt", "marker", {}, {}, parts(text("Note: ")))],
        },
        {
          id: "mk-glyph",
          tag: "li",
          text: "Glyph marker",
          styleRules: [
            rule(
              "mg",
              "marker",
              {},
              { typography: { color: "#16a34a" } },
              parts({ kind: "glyph", glyph: "check" }, text(" ")),
            ),
          ],
        },
        {
          id: "mk-step1",
          tag: "li",
          text: "First step",
          counters: { increment: [{ counter: ref("counter-steps") }] },
          styleRules: [
            rule(
              "ms1",
              "marker",
              {},
              {},
              parts(
                text("Step "),
                counterPart("counter-steps", "decimal-leading-zero"),
                text(" "),
              ),
            ),
          ],
        },
        {
          id: "mk-step2",
          tag: "li",
          text: "Second step",
          counters: { increment: [{ counter: ref("counter-steps") }] },
          styleRules: [
            rule(
              "ms2",
              "marker",
              {},
              {},
              parts(
                text("Chapter "),
                counterPart("counter-steps", "upper-roman"),
                text(") "),
              ),
            ),
          ],
        },
        {
          id: "mk-state",
          tag: "li",
          text: "State marker",
          styleRules: [
            rule("mst", "marker", {}, {}, parts(text("- "))),
            rule(
              "msh",
              "marker",
              { self: ["hover"] },
              {},
              parts({ kind: "glyph", glyph: "star" }, text(" ")),
            ),
          ],
        },
        { id: "mk-plain", tag: "li", text: "Native marker" },
        { id: "mk-auth", tag: "li", text: "Authored marker" },
      ],
    },
    {
      id: "nest",
      tag: "section",
      displayName: "Outline",
      counters: { reset: [{ counter: ref("counter-outline") }] },
      children: [
        {
          id: "n-a",
          tag: "h4",
          text: "Part A",
          counters: { increment: [{ counter: ref("counter-outline") }] },
        },
        {
          id: "n-b",
          tag: "h4",
          text: "Part B",
          counters: { increment: [{ counter: ref("counter-outline") }] },
        },
        {
          id: "n-sub",
          tag: "div",
          counters: { reset: [{ counter: ref("counter-outline") }] },
          children: [
            {
              id: "n-c",
              tag: "p",
              text: "Section one",
              counters: { increment: [{ counter: ref("counter-outline") }] },
            },
            {
              id: "n-d",
              tag: "p",
              text: "Section two",
              counters: { increment: [{ counter: ref("counter-outline") }] },
            },
            {
              id: "n-ul",
              tag: "ul",
              counters: { reset: [{ counter: ref("counter-outline") }] },
              children: ["Item one", "Item two", "Item three"].map(
                (label, index) => ({
                  id: `n-li${index + 1}`,
                  tag: "li",
                  text: label,
                  counters: {
                    increment: [{ counter: ref("counter-outline") }],
                  },
                  styleRules: [
                    rule(
                      `n-m${index + 1}`,
                      "marker",
                      {},
                      {},
                      parts(
                        {
                          kind: "counters",
                          counter: ref("counter-outline"),
                          separator: ".",
                          style: { kind: "predefined", style: "decimal" },
                        },
                        text(". "),
                      ),
                    ),
                  ],
                }),
              ),
            },
          ],
        },
      ],
    },
  ],
};

/** Every marker check on one surface (scope = the surface root or the exported body). */
async function markerChecks(
  page: Page,
  scope: string,
): Promise<Record<string, PrefixCheck>> {
  const li = (label: string) => page.locator(byText(scope, "li", label));
  const marker: MeasuredPseudo = "::marker";
  return {
    text: await checkLiteral(li("Text marker"), "Note: ", "Nope: ", marker),
    glyph: await checkLiteral(li("Glyph marker"), "✓ ", "✓✓ ", marker),
    step1: await checkPrefix(li("First step"), "Step 01 ", marker),
    step2: await checkPrefix(li("Second step"), "Chapter II) ", marker),
    nested: await checkPrefix(li("Item three"), "2.2.3. ", marker),
    nestedFirst: await checkPrefix(li("Item one"), "2.2.1. ", marker),
  };
}
const allPass = (record: Record<string, PrefixCheck>) =>
  Object.values(record).every((entry) => entry.pass);

test("QA-01 ::marker content: authored in the Inspector, text/glyph/counter/nested render natively, Hover marker, reset to the native marker; Design = Preview = Export", async ({
  page,
  browserName,
}) => {
  await importDocument(page, markerFixture, "n-li3");
  const nativeOffset = async (id: string) =>
    node(page, id).evaluate((element) => {
      const style = document.createElement("style");
      style.textContent =
        "[data-ly-native]{list-style-position:inside!important}";
      document.head.append(style);
      element.setAttribute("data-ly-native", "");
      const textNode = [...element.childNodes].find(
        (child) => child.nodeType === Node.TEXT_NODE,
      );
      const range = document.createRange();
      if (textNode) range.selectNodeContents(textNode);
      const value =
        range.getBoundingClientRect().left -
        element.getBoundingClientRect().left;
      element.removeAttribute("data-ly-native");
      style.remove();
      return value;
    });
  // O15 (BC-17.6.1): WebKit computes ::marker content but doesn't RENDER it — the native marker stays
  // (plain-page probe: identical offsets with and without content). Its graceful fallback is asserted there.
  const rendersMarkerContent =
    Math.abs(
      (await nativeOffset("mk-text")) - (await nativeOffset("mk-plain")),
    ) > 0.5;
  if (!rendersMarkerContent) {
    expect(
      browserName,
      "only WebKit is known not to render ::marker content",
    ).toBe("webkit");
    const fallback: Record<string, number> = {};
    for (const id of [
      "mk-text",
      "mk-glyph",
      "mk-step1",
      "mk-step2",
      "mk-state",
      "mk-plain",
    ])
      fallback[id] = await nativeOffset(id);
    const computedContent = await pseudoStyle(
      node(page, "mk-step1"),
      "::marker",
      "content",
    );
    const glyphColor = await pseudoStyle(
      node(page, "mk-glyph"),
      "::marker",
      "color",
    );
    await enterPreview(page);
    const previewOffsets = await page
      .locator(byText(SURFACE, "li", "Text marker"))
      .evaluate((element) => element.getBoundingClientRect().height);
    await exitPreview(page);
    evidence(browserName, "marker", {
      rendersMarkerContent,
      fallback,
      computedContent,
      glyphColor,
      previewTextMarkerHeight: previewOffsets,
    });
    for (const value of Object.values(fallback))
      expect(Math.abs(value - fallback["mk-plain"])).toBeLessThanOrEqual(0.05);
    expect(computedContent).toContain("counter(");
    expect(glyphColor).toBe("rgb(22, 163, 74)");
    return;
  }
  // Inspector authoring on a fresh list item: Marker target, parts, a glyph.
  await select(page, "mk-auth");
  await inspector(page)
    .getByLabel("Styling target")
    .selectOption({ label: "Marker (::marker)" });
  await expect(
    inspector(page)
      .getByRole("status")
      .filter({ hasText: "Editing Marker (::marker)" }),
  ).toBeVisible();
  await openCategory(page, "counters");
  // Marker offers generated content but no counter operations (O15: they take effect in no engine).
  await expect(
    inspector(page).getByRole("button", { name: /Add increment/ }),
  ).toHaveCount(0);
  const content = inspector(page).getByRole("combobox", {
    name: "Generated content",
    exact: true,
  });
  await content.scrollIntoViewIfNeeded();
  await content.selectOption({ label: "Text, symbols and counters" });
  await inspector(page)
    .getByLabel("Part 1 type")
    .selectOption({ label: "Symbol" });
  await inspector(page).getByRole("radio", { name: "Arrow right" }).click();
  await expect
    .poll(async () =>
      (await pseudoStyle(node(page, "mk-auth"), "::marker", "content")).replace(
        /" "/g,
        "",
      ),
    )
    .toBe('"→"');
  // Marker exposes no box controls (no Background / Border categories for it).
  await expect(
    inspector(page).locator('[data-inspector-category="fill"]'),
  ).toHaveCount(0);
  await shot(page, browserName, "01-marker-target-generated-content-controls");
  const authored = await checkLiteral(
    node(page, "mk-auth"),
    "→",
    "→→",
    "::marker",
  );
  await shot(page, browserName, "02-custom-glyph-marker", node(page, "mk"));
  await shot(
    page,
    browserName,
    "03-numbered-marker-document-counter",
    node(page, "mk"),
  );
  await shot(page, browserName, "04-nested-counter-marker", node(page, "nest"));

  const design = await markerChecks(page, SURFACE);
  // Hover marker: forced in Design (state selector), real in Preview.
  await select(page, "mk-state");
  await inspector(page)
    .getByLabel("Styling target")
    .selectOption({ label: "Marker (::marker)" });
  await inspector(page)
    .getByLabel("Styling state")
    .selectOption({ label: "Hover" });
  await page.mouse.move(2, 2);
  const designHover = await checkLiteral(
    node(page, "mk-state"),
    "★ ",
    "- ",
    "::marker",
  );
  await inspector(page)
    .getByLabel("Styling state")
    .selectOption({ label: "Default" });
  const designRest = await checkLiteral(
    node(page, "mk-state"),
    "- ",
    "★ ",
    "::marker",
  );

  await enterPreview(page);
  const preview = await markerChecks(page, SURFACE);
  const previewRest = await checkLiteral(
    page.locator(byText(SURFACE, "li", "State marker")),
    "- ",
    "★ ",
    "::marker",
  );
  await page.locator(byText(SURFACE, "li", "State marker")).hover();
  const previewHover = await checkLiteral(
    page.locator(byText(SURFACE, "li", "State marker")),
    "★ ",
    "- ",
    "::marker",
  );
  await page.mouse.move(2, 2);
  await exitPreview(page);

  const exported = await exportedCopy(page);
  const exportChecks = await markerChecks(exported, "body");
  await exported.locator(byText("body", "li", "State marker")).hover();
  const exportHover = await checkLiteral(
    exported.locator(byText("body", "li", "State marker")),
    "★ ",
    "- ",
    "::marker",
  );
  await exported.close();

  // Reset to the native marker: Generated content → None.
  await select(page, "mk-text");
  await inspector(page)
    .getByLabel("Styling target")
    .selectOption({ label: "Marker (::marker)" });
  await openCategory(page, "counters");
  await inspector(page)
    .getByRole("combobox", { name: "Generated content", exact: true })
    .selectOption({ label: "None (not set)" });
  await expect
    .poll(() => pseudoStyle(node(page, "mk-text"), "::marker", "content"))
    .toBe("normal");
  const resetOffset = await nativeOffset("mk-text");
  const plainOffset = await nativeOffset("mk-plain");
  const glyphColor = await pseudoStyle(
    node(page, "mk-glyph"),
    "::marker",
    "color",
  );

  evidence(browserName, "marker", {
    authored,
    design,
    designHover,
    designRest,
    preview,
    previewRest,
    previewHover,
    exportChecks,
    exportHover,
    resetOffset,
    plainOffset,
    glyphColor,
  });
  expect(authored.pass, JSON.stringify(authored)).toBe(true);
  for (const [surface, record] of Object.entries({
    design,
    preview,
    exportChecks,
  }))
    expect(allPass(record), `${surface}: ${JSON.stringify(record)}`).toBe(true);
  for (const check of [
    designHover,
    designRest,
    previewRest,
    previewHover,
    exportHover,
  ])
    expect(check.pass, JSON.stringify(check)).toBe(true);
  expect(Math.abs(resetOffset - plainOffset)).toBeLessThanOrEqual(0.05);
  expect(resetOffset).toBeGreaterThan(2);
  expect(glyphColor).toBe("rgb(22, 163, 74)");
});

// ---------------------------------------------------------------------------
// QA-02 — native renumbering after real structural commands
// ---------------------------------------------------------------------------

const leading = (
  id: string,
  label: string,
  counter: string,
): EditorElementNode => ({
  id,
  tag: "h3",
  text: label,
  displayName: label,
  counters: { increment: [{ counter: ref(counter) }] },
  styleRules: [
    rule(
      `${id}-b`,
      "before",
      {},
      {},
      parts(counterPart(counter, "decimal-leading-zero"), text(" ")),
    ),
  ],
});
const structureFixture: EditorElementNode = {
  id: "page-root",
  tag: "page",
  styleAssets: {
    counters: [
      { id: "counter-steps", name: "Steps" },
      { id: "counter-other", name: "Other" },
      { id: "counter-chapters", name: "Chapters" },
      { id: "counter-sections", name: "Sections" },
    ],
  },
  children: [
    {
      id: "wrap-a",
      tag: "div",
      displayName: "Wrap A",
      children: [
        {
          id: "seq",
          tag: "section",
          displayName: "Steps A",
          counters: { reset: [{ counter: ref("counter-steps") }] },
          children: [
            leading("i1", "Introduction", "counter-steps"),
            leading("i2", "Installation", "counter-steps"),
            leading("i3", "Configuration", "counter-steps"),
          ],
        },
        {
          id: "seq2",
          tag: "section",
          displayName: "Steps B",
          counters: { reset: [{ counter: ref("counter-steps") }] },
          children: [
            leading("j1", "Deploy", "counter-steps"),
            leading("j2", "Verify", "counter-steps"),
          ],
        },
      ],
    },
    {
      id: "wrap-b",
      tag: "div",
      displayName: "Wrap B",
      children: [
        {
          id: "other",
          tag: "section",
          displayName: "Other list",
          counters: { reset: [{ counter: ref("counter-other") }] },
          children: ["Alpha", "Beta"].map((label, index) => ({
            id: `o${index + 1}`,
            tag: "h4",
            text: label,
            displayName: label,
            counters: { increment: [{ counter: ref("counter-other") }] },
            styleRules: [
              rule(
                `o${index + 1}-b`,
                "before",
                {},
                {},
                parts(text("A-"), counterPart("counter-other"), text(" ")),
              ),
            ],
          })),
        },
      ],
    },
    {
      id: "docs",
      tag: "section",
      displayName: "Docs",
      counters: { reset: [{ counter: ref("counter-chapters") }] },
      children: [
        [
          "ch1",
          "Chapter one",
          "Overview",
          [
            ["s11", "Getting started"],
            ["s12", "Workspace"],
          ],
        ],
        [
          "ch2",
          "Chapter two",
          "Components",
          [
            ["s21", "Buttons"],
            ["s22", "Cards"],
          ],
        ],
      ].map(([id, name, title, subs]) => ({
        id: String(id),
        tag: "div",
        displayName: String(name),
        counters: {
          increment: [{ counter: ref("counter-chapters") }],
          reset: [{ counter: ref("counter-sections") }],
        },
        children: [
          {
            id: `${id}-h`,
            tag: "h3",
            text: String(title),
            displayName: String(title),
            styleRules: [
              rule(
                `${id}-hb`,
                "before",
                {},
                {},
                parts(counterPart("counter-chapters"), text(" ")),
              ),
            ],
          },
          ...(subs as string[][]).map(([subId, label]) => ({
            id: subId,
            tag: "h4",
            text: label,
            displayName: label,
            counters: { increment: [{ counter: ref("counter-sections") }] },
            styleRules: [
              rule(
                `${subId}-b`,
                "before",
                {},
                {},
                parts(
                  counterPart("counter-chapters"),
                  text("."),
                  counterPart("counter-sections"),
                  text(" "),
                ),
              ),
            ],
          })),
        ],
      })),
    },
  ],
};

/** [text, prefix] for every numbered heading of the page, in document order. */
type Expected = [string, string][];
const INITIAL: Expected = [
  ["Introduction", "01 "],
  ["Installation", "02 "],
  ["Configuration", "03 "],
  ["Deploy", "01 "],
  ["Verify", "02 "],
  ["Alpha", "A-1 "],
  ["Beta", "A-2 "],
  ["Overview", "1 "],
  ["Getting started", "1.1 "],
  ["Workspace", "1.2 "],
  ["Components", "2 "],
  ["Buttons", "2.1 "],
  ["Cards", "2.2 "],
];

/** Order and rendered numbers of every numbered heading (h3/h4) under `scope`. */
async function numbering(
  page: Page,
  scope: string,
  expected: Expected,
  step = "",
) {
  const headings = page.locator(`${scope} :is(h3, h4)`);
  const order = async () =>
    (await headings.allTextContents()).map((value) => value.trim());
  await expect
    .poll(order, { message: `${step}: heading order` })
    .toEqual(expected.map(([label]) => label));
  const results: { label: string; prefix: string; check: PrefixCheck }[] = [];
  for (let index = 0; index < expected.length; index += 1)
    results.push({
      label: expected[index][0],
      prefix: expected[index][1],
      check: await checkPrefix(headings.nth(index), expected[index][1]),
    });
  return results;
}
const failures = (results: Awaited<ReturnType<typeof numbering>>) =>
  results.filter((entry) => !entry.check.pass);
async function structural(
  page: Page,
  label: string,
  expected: Expected,
  log: Record<string, unknown>,
) {
  const results = await numbering(page, SURFACE, expected, label);
  log[label] = results.map(
    ({ label: name, prefix, check }) =>
      `${prefix}${name}: ${check.expected}/${check.roman}/${check.neighbour}${check.pass ? "" : " FAIL"}`,
  );
  expect(
    failures(results),
    `${label}: ${JSON.stringify(failures(results))}`,
  ).toEqual([]);
}
/** Expands every collapsed Structure row (deeper levels start collapsed). */
async function expandAll(page: Page) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const expander = tree(page)
      .getByRole("button", { name: /^Expand / })
      .first();
    if ((await expander.count()) === 0) return;
    await expander.click();
  }
}
const move = async (page: Page, name: string, ...keys: string[]) => {
  await expandAll(page);
  await row(page, name).click();
  for (const key of keys) {
    await page.keyboard.press(key);
    await page.waitForTimeout(60);
  }
};
const replace = (expected: Expected, changes: Expected) => {
  const map = new Map(changes);
  return expected.map(([label, prefix]): [string, string] => [
    label,
    map.get(label) ?? prefix,
  ]);
};

test("QA-02 native renumbering after real structural commands: reorder, Undo/Redo, duplicate, delete, paste, scope moves, nested reparenting; independent sequence; Preview and Export parity", async ({
  page,
  browserName,
}) => {
  test.setTimeout(240_000);
  await importDocument(page, structureFixture, "s22");
  await page.getByRole("tab", { name: "Structure" }).click();
  const log: Record<string, unknown> = {};
  await structural(page, "initial", INITIAL, log);
  await shot(
    page,
    browserName,
    "05-numbered-sequence-before-reordering",
    node(page, "wrap-a"),
  );

  // Reorder: Configuration to the top (two Alt+ArrowUp moves).
  await move(page, "Configuration", "Alt+ArrowUp", "Alt+ArrowUp");
  const reordered: Expected = [
    ["Configuration", "01 "],
    ["Introduction", "02 "],
    ["Installation", "03 "],
    ...INITIAL.slice(3),
  ];
  await structural(page, "reordered", reordered, log);
  await shot(
    page,
    browserName,
    "06-numbered-sequence-after-reordering",
    node(page, "wrap-a"),
  );

  // Undo both moves, then Redo both.
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+z");
  await structural(page, "undo", INITIAL, log);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await structural(page, "redo", reordered, log);

  // Duplicate Introduction (Ctrl+D), then delete the copy.
  await expandAll(page);
  await row(page, "Introduction").click();
  await page.keyboard.press("ControlOrMeta+d");
  const duplicated: Expected = [
    ["Configuration", "01 "],
    ["Introduction", "02 "],
    ["Introduction", "03 "],
    ["Installation", "04 "],
    ...INITIAL.slice(3),
  ];
  await structural(page, "duplicated", duplicated, log);
  await page.keyboard.press("Delete");
  await structural(page, "deletedCopy", reordered, log);

  // Insert a numbered element: copy Installation, paste after Configuration.
  await expandAll(page);
  await row(page, "Installation").click();
  await page.keyboard.press("ControlOrMeta+c");
  await row(page, "Configuration").click();
  await page.keyboard.press("ControlOrMeta+v");
  // Where the paste puts the copy is the paste command's own placement rule; it must land in the
  // Steps A scope (4 headings before Deploy), and every number follows from its actual position.
  const headingTexts = async () =>
    (await page.locator(`${SURFACE} :is(h3, h4)`).allTextContents()).map(
      (value) => value.trim(),
    );
  await expect.poll(async () => (await headingTexts()).length).toBe(14);
  const afterPaste = await headingTexts();
  log.pastePlacement = afterPaste.slice(0, 5);
  expect(afterPaste.indexOf("Deploy"), JSON.stringify(afterPaste)).toBe(4);
  const inserted: Expected = [
    ...afterPaste
      .slice(0, 4)
      .map((label, index): [string, string] => [label, `0${index + 1} `]),
    ...INITIAL.slice(3),
  ];
  await structural(page, "inserted", inserted, log);
  await page.keyboard.press("ControlOrMeta+z");
  await structural(page, "insertUndone", reordered, log);

  // Into another counter scope: Installation from Steps A into Steps B (out, past Steps B, into it as last).
  await move(
    page,
    "Installation",
    "Alt+ArrowLeft",
    "Alt+ArrowDown",
    "Alt+ArrowRight",
  );
  const intoOther: Expected = [
    ["Configuration", "01 "],
    ["Introduction", "02 "],
    ["Deploy", "01 "],
    ["Verify", "02 "],
    ["Installation", "03 "],
    ...INITIAL.slice(5),
  ];
  await structural(page, "intoOtherScope", intoOther, log);
  // Outside its scope: out of Steps B (still a following sibling: continues), then out of Wrap A (no Steps counter: a new one).
  await move(page, "Installation", "Alt+ArrowLeft");
  // Native scope (probed in all three engines): a following sibling of the resetting section continues its counter.
  await structural(
    page,
    "afterScopeSibling",
    replace(intoOther, [["Installation", "03 "]]),
    log,
  );
  await move(page, "Installation", "Alt+ArrowLeft");
  await structural(
    page,
    "outsideScope",
    replace(intoOther, [["Installation", "01 "]]),
    log,
  );
  for (let step = 0; step < 5; step += 1)
    await page.keyboard.press("ControlOrMeta+z");
  await structural(page, "scopeMovesUndone", reordered, log);

  // Nested: Workspace up within Chapter one.
  await move(page, "Workspace", "Alt+ArrowUp");
  const docsStart = reordered.slice(0, 7);
  const nestedUp: Expected = [
    ...docsStart,
    ["Overview", "1 "],
    ["Workspace", "1.1 "],
    ["Getting started", "1.2 "],
    ["Components", "2 "],
    ["Buttons", "2.1 "],
    ["Cards", "2.2 "],
  ];
  await structural(page, "subsectionUp", nestedUp, log);
  // Workspace into Chapter two (out, past Chapter two, into it as last).
  await move(
    page,
    "Workspace",
    "Alt+ArrowLeft",
    "Alt+ArrowDown",
    "Alt+ArrowRight",
  );
  const reparented: Expected = [
    ...docsStart,
    ["Overview", "1 "],
    ["Getting started", "1.1 "],
    ["Components", "2 "],
    ["Buttons", "2.1 "],
    ["Cards", "2.2 "],
    ["Workspace", "2.3 "],
  ];
  await structural(page, "subsectionToOtherSection", reparented, log);
  await shot(
    page,
    browserName,
    "07-nested-counter-sequence-after-reparenting",
    node(page, "docs"),
  );
  // A whole section reordered.
  await move(page, "Chapter two", "Alt+ArrowUp");
  const sectionUp: Expected = [
    ...docsStart,
    ["Components", "1 "],
    ["Buttons", "1.1 "],
    ["Cards", "1.2 "],
    ["Workspace", "1.3 "],
    ["Overview", "2 "],
    ["Getting started", "2.1 "],
  ];
  await structural(page, "sectionReordered", sectionUp, log);
  // Delete a subsection, duplicate another.
  await expandAll(page);
  await row(page, "Buttons").click();
  await page.keyboard.press("Delete");
  const subDeleted: Expected = [
    ...docsStart,
    ["Components", "1 "],
    ["Cards", "1.1 "],
    ["Workspace", "1.2 "],
    ["Overview", "2 "],
    ["Getting started", "2.1 "],
  ];
  await structural(page, "subsectionDeleted", subDeleted, log);
  await expandAll(page);
  await row(page, "Cards").click();
  await page.keyboard.press("ControlOrMeta+d");
  const subDuplicated: Expected = [
    ...docsStart,
    ["Components", "1 "],
    ["Cards", "1.1 "],
    ["Cards", "1.2 "],
    ["Workspace", "1.3 "],
    ["Overview", "2 "],
    ["Getting started", "2.1 "],
  ];
  await structural(page, "subsectionDuplicated", subDuplicated, log);
  // A whole counter-containing block (Wrap A with its Steps scopes) moved below Wrap B: its numbers don't change.
  await move(page, "Wrap A", "Alt+ArrowDown");
  const blockMoved: Expected = [
    ["Alpha", "A-1 "],
    ["Beta", "A-2 "],
    ...docsStart.slice(0, 5),
    ...subDuplicated.slice(7),
  ];
  await structural(page, "counterBlockMoved", blockMoved, log);

  // Preview and the standalone Export of the final state.
  await enterPreview(page);
  const preview = await numbering(page, SURFACE, blockMoved);
  await exitPreview(page);
  const exported = await exportedCopy(page);
  const exportResults = await numbering(exported, "body", blockMoved);
  await exported.close();
  // Undo every structural step back to the start, then Redo them all.
  for (let step = 0; step < 6; step += 1)
    await page.keyboard.press("ControlOrMeta+z");
  await structural(page, "allUndone", reordered, log);
  for (let step = 0; step < 6; step += 1)
    await page.keyboard.press("ControlOrMeta+Shift+z");
  await structural(page, "allRedone", blockMoved, log);
  evidence(browserName, "structural", {
    ...log,
    preview: preview.map((entry) => entry.check),
    exported: exportResults.map((entry) => entry.check),
  });
  expect(failures(preview), JSON.stringify(failures(preview))).toEqual([]);
  expect(
    failures(exportResults),
    JSON.stringify(failures(exportResults)),
  ).toEqual([]);
});

const visibilityFixture: EditorElementNode = {
  id: "page-root",
  tag: "page",
  styleAssets: { counters: [{ id: "counter-vis", name: "Visible" }] },
  children: [
    {
      id: "vis",
      tag: "section",
      counters: { reset: [{ counter: ref("counter-vis") }] },
      children: [
        ...[
          ["v1", "One", {}],
          ["v2", "Two", { display: { visibility: "hidden" as const } }],
          ["v3", "Three", {}],
          ["v4", "Four", { display: { display: "none" as const } }],
          ["v5", "Five", { initialPreviewVisibility: "hidden" as const }],
          ["v6", "Six", {}],
        ].map(([id, label, extra]) => ({
          id: String(id),
          tag: "h4",
          text: String(label),
          counters: { increment: [{ counter: ref("counter-vis") }] },
          // " · " (not ". "): WebKit shapes counter text and the following string as separate runs, so a
          // V-period kerning pair would make a literal "IV." narrower than the rendered "IV" + "." (a measuring artifact).
          styleRules: [
            rule(
              `${id}-b`,
              "before",
              {},
              {},
              parts(counterPart("counter-vis"), text(" · ")),
            ),
          ],
          ...(extra as Partial<EditorElementNode>),
        })),
        {
          id: "vis-btn",
          tag: "button",
          text: "Toggle five",
          interactions: [
            {
              id: "toggle-five",
              trigger: "click",
              action: "toggle",
              targetId: "v5",
            },
          ],
        },
      ],
    },
  ],
};

test("QA-02 runtime visibility: visibility:hidden still counts, display:none doesn't, an element hidden at runtime in Preview/Export doesn't (natively), Design shows it", async ({
  page,
  browserName,
}) => {
  await importDocument(page, visibilityFixture, "v6");
  const check = async (
    target: Page,
    scope: string,
    expected: Record<string, string>,
  ) => {
    const out: Record<string, PrefixCheck> = {};
    for (const [label, prefix] of Object.entries(expected))
      out[label] = await checkPrefix(
        target.locator(byText(scope, "h4", label)),
        prefix,
      );
    return out;
  };
  const design = await check(page, SURFACE, {
    One: "1 · ",
    Two: "2 · ",
    Three: "3 · ",
    Five: "4 · ",
    Six: "5 · ",
  });
  await enterPreview(page);
  const previewHidden = await check(page, SURFACE, {
    One: "1 · ",
    Two: "2 · ",
    Three: "3 · ",
    Six: "4 · ",
  });
  await expect(page.locator(byText(SURFACE, "h4", "Five"))).toBeHidden();
  await page.getByRole("button", { name: "Toggle five" }).click();
  await expect(page.locator(byText(SURFACE, "h4", "Five"))).toBeVisible();
  const previewShown = await check(page, SURFACE, {
    Five: "4 · ",
    Six: "5 · ",
  });
  await exitPreview(page);
  const exported = await exportedCopy(page);
  await expect(exported.locator(byText("body", "h4", "Five"))).toBeHidden();
  const exportHidden = await check(exported, "body", {
    One: "1 · ",
    Two: "2 · ",
    Three: "3 · ",
    Six: "4 · ",
  });
  await exported.getByRole("button", { name: "Toggle five" }).click();
  await expect(exported.locator(byText("body", "h4", "Five"))).toBeVisible();
  const exportShown = await check(exported, "body", {
    Five: "4 · ",
    Six: "5 · ",
  });
  await exported.close();
  evidence(browserName, "runtime-visibility", {
    design,
    previewHidden,
    previewShown,
    exportHidden,
    exportShown,
  });
  for (const [label, record] of Object.entries({
    design,
    previewHidden,
    previewShown,
    exportHidden,
    exportShown,
  }))
    expect(allPass(record), `${label}: ${JSON.stringify(record)}`).toBe(true);
});

// ---------------------------------------------------------------------------
// QA-03 — live ::before gradient gesture
// ---------------------------------------------------------------------------

const gradient = (from: string, to: string) => ({
  sourceType: "gradient" as const,
  gradient: {
    type: "linear" as const,
    angle: 90,
    stops: [
      { id: "s1", color: from, position: 0 },
      { id: "s2", color: to, position: 100 },
    ],
  },
});
const box = {
  spacing: { padding: { top: 10, right: 14, bottom: 10, left: 14 } },
  display: { display: "inline-block" as const },
};
const liveFixture: EditorElementNode = {
  id: "page-root",
  tag: "page",
  children: [
    {
      id: "lv",
      tag: "button",
      text: "Live",
      background: { color: "#ffffff" },
      styleRules: [
        rule(
          "lv-b",
          "before",
          {},
          { ...box, background: gradient("#ff0000", "#0000ff") },
          { kind: "empty" },
        ),
        rule(
          "lv-bh",
          "before",
          { self: ["hover"] },
          { background: gradient("#00ff00", "#ffff00") },
        ),
        rule(
          "lv-a",
          "after",
          {},
          { ...box, background: { color: "#00aa00" } },
          { kind: "empty" },
        ),
        rule(
          "lv-h",
          "element",
          { self: ["hover"] },
          { background: { color: "#eeeeee" } },
        ),
      ],
    },
    {
      id: "lv2",
      tag: "button",
      text: "Disabled",
      disabled: true,
      styleRules: [
        rule(
          "lv2-b",
          "before",
          {},
          { ...box, background: gradient("#ff0000", "#0000ff") },
          { kind: "empty" },
        ),
        rule(
          "lv2-bh",
          "before",
          { self: ["hover"] },
          { background: gradient("#00ff00", "#ffff00") },
        ),
        rule(
          "lv2-bd",
          "before",
          { self: ["disabled"] },
          { background: gradient("#808080", "#808080") },
        ),
      ],
    },
  ],
};

async function dragStop(
  page: Page,
  id: string,
  steps: number,
  release: "commit" | "escape" | "pointercancel",
  midShot?: () => Promise<void>,
) {
  const stop = inspector(page).locator('[aria-label^="Gradient stop:"]').last();
  await expect(stop).toBeVisible();
  await stop.scrollIntoViewIfNeeded();
  const rect = await stop.boundingBox();
  if (!rect) throw new Error("no stop");
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  const samples: {
    before: string;
    beforeColor: string;
    after: string;
    element: string;
    inline: string;
    override: string | null;
  }[] = [];
  for (let n = 1; n <= steps; n += 1) {
    await page.mouse.move(x - n * 12, y);
    await page.evaluate(
      () =>
        new Promise((resolve) => requestAnimationFrame(() => resolve(null))),
    );
    samples.push(
      await node(page, id).evaluate((element) => ({
        before: getComputedStyle(element, "::before").backgroundImage,
        beforeColor: getComputedStyle(element, "::before").backgroundColor,
        after: getComputedStyle(element, "::after").backgroundColor,
        element: getComputedStyle(element).backgroundColor,
        inline: element instanceof HTMLElement ? element.style.cssText : "",
        override: element.getAttribute("data-ly-gesture-override"),
      })),
    );
    if (n === Math.ceil(steps / 2)) await midShot?.();
  }
  if (release === "escape") await page.keyboard.press("Escape");
  if (release === "pointercancel")
    await stop.dispatchEvent("pointercancel", {
      pointerId: 1,
      isPrimary: true,
      bubbles: true,
    });
  await page.mouse.up();
  return samples;
}

test("QA-03 live ::before gradient: only ::before Default changes live (no inline styling, ::after/element untouched), one Undo entry, Undo/Redo exact, Escape and pointer cancel exact, Hover gesture isolated, Disabled stays on top", async ({
  page,
  browserName,
}) => {
  await importDocument(page, liveFixture, "lv2");
  const before = (id = "lv") =>
    pseudoStyle(node(page, id), "::before", "background-image");
  await select(page, "lv");
  await inspector(page)
    .getByLabel("Styling target")
    .selectOption({ label: "Before (::before)" });
  await page.mouse.move(2, 2);
  await openCategory(page, "fill");
  const initial = await before();
  const afterColor = await pseudoStyle(
    node(page, "lv"),
    "::after",
    "background-color",
  );
  const elementColor = await pseudoStyle(
    node(page, "lv"),
    "",
    "background-color",
  );
  expect(initial).toContain("rgb(255, 0, 0)");
  const sheetRules = await page.evaluate(() => {
    const sheet = document.querySelector<HTMLStyleElement>(
      "style[data-ly-document-styles]",
    )?.sheet;
    const counter = { mutations: 0 };
    Object.assign(window, { __lyMutations: counter });
    const insert = CSSStyleSheet.prototype.insertRule;
    const remove = CSSStyleSheet.prototype.deleteRule;
    CSSStyleSheet.prototype.insertRule = function (
      this: CSSStyleSheet,
      value: string,
      index?: number,
    ) {
      if (this === sheet) counter.mutations += 1;
      return insert.call(this, value, index);
    };
    CSSStyleSheet.prototype.deleteRule = function (
      this: CSSStyleSheet,
      index: number,
    ) {
      if (this === sheet) counter.mutations += 1;
      return remove.call(this, index);
    };
    return sheet?.cssRules.length ?? 0;
  });
  const during = await dragStop(page, "lv", 8, "commit", () =>
    shot(page, browserName, "08-pseudo-element-live-edit-mid-drag"),
  );
  const mutations = await page.evaluate(() =>
    Number(Reflect.get(Reflect.get(window, "__lyMutations"), "mutations")),
  );
  const committed = await before();
  expect(new Set(during.map((sample) => sample.before)).size).toBeGreaterThan(
    1,
  );
  expect(
    during.every((sample) => sample.before.includes("rgb(255, 0, 0)")),
  ).toBe(true);
  expect(
    during.every(
      (sample) =>
        sample.inline === "" &&
        sample.after === afterColor &&
        sample.element === elementColor,
    ),
  ).toBe(true);
  expect(committed).toBe(during.at(-1)?.before);
  await expect(node(page, "lv")).not.toHaveAttribute(
    "data-ly-gesture-override",
  );
  expect(mutations).toBeGreaterThan(0);
  expect(mutations / 9).toBeLessThan(Math.max(12, sheetRules / 10));

  // Undo / Redo (one entry each).
  await page.mouse.move(2, 2);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => before()).toBe(initial);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(() => before()).toBe(committed);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => before()).toBe(initial);
  // Escape mid-drag: exact; Redo branch kept.
  const escaped = await dragStop(page, "lv", 5, "escape");
  expect(escaped.some((sample) => sample.before !== initial)).toBe(true);
  await expect.poll(() => before()).toBe(initial);
  // Pointer cancel mid-drag: exact.
  const cancelled = await dragStop(page, "lv", 4, "pointercancel");
  expect(cancelled.some((sample) => sample.before !== initial)).toBe(true);
  await expect.poll(() => before()).toBe(initial);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(() => before()).toBe(committed);

  // Hover gesture on ::before: the Hover rule changes live (forced), Default stays as committed.
  await inspector(page)
    .getByLabel("Styling state")
    .selectOption({ label: "Hover" });
  await page.mouse.move(2, 2);
  const hoverBefore = await before();
  expect(hoverBefore).toContain("rgb(0, 255, 0)");
  const hoverDuring = await dragStop(page, "lv", 5, "commit");
  expect(
    hoverDuring.every(
      (sample) =>
        sample.before.includes("rgb(0, 255, 0)") && sample.inline === "",
    ),
  ).toBe(true);
  const hoverCommitted = await before();
  await inspector(page)
    .getByLabel("Styling state")
    .selectOption({ label: "Default" });
  await expect.poll(() => before()).toBe(committed);

  // Disabled precedence: dragging the ::before Hover gradient of a disabled button never paints over Disabled (gray).
  await select(page, "lv2");
  await inspector(page)
    .getByLabel("Styling target")
    .selectOption({ label: "Before (::before)" });
  await inspector(page)
    .getByLabel("Styling state")
    .selectOption({ label: "Hover" });
  await page.mouse.move(2, 2);
  await openCategory(page, "fill");
  const disabledDuring = await dragStop(page, "lv2", 5, "commit");
  // Per-property cascade: Disabled (rank 14) sets its own background-image, so the live Hover gradient never shows.
  expect(
    disabledDuring.every(
      (sample) =>
        sample.before.includes("rgb(128, 128, 128)") &&
        !sample.before.includes("rgb(0, 255, 0)"),
    ),
    JSON.stringify(disabledDuring.map((sample) => sample.before)),
  ).toBe(true);

  evidence(browserName, "live-before-gradient", {
    initial,
    during: during.map((sample) => sample.before),
    committed,
    afterColor,
    elementColor,
    escaped: escaped.map((sample) => sample.before),
    cancelled: cancelled.map((sample) => sample.before),
    hoverBefore,
    hoverCommitted,
    disabledDuring: disabledDuring.map(({ before: image, beforeColor }) => ({
      image,
      beforeColor,
    })),
    sheet: {
      rulesInSheet: sheetRules,
      cssomMutationsDuring8MovesAndCommit: mutations,
      pointerUpdates: 8,
      affectedNodes: 1,
    },
  });
});

// ---------------------------------------------------------------------------
// QA-04 — drop-cap containment
// ---------------------------------------------------------------------------

const capRule = (
  id: string,
  float: "left" | "right" | "inline-start" | "inline-end",
  condition: StyleRule["condition"] = {},
) =>
  rule(id, "first-letter", condition, {
    display: { float },
    typography: {
      fontSize: px(72),
      lineHeight: { value: 1, unit: "unitless" },
    },
    spacing: { margin: { right: 6, left: 6 } },
  });
const LONG =
  "Drop caps belong to the first letter of a paragraph. This paragraph is long enough to wrap across several lines, so the floated letter sits beside the first lines and the rest of the text flows below it.";
const capFixture: EditorElementNode = {
  id: "page-root",
  tag: "page",
  children: [
    {
      id: "caps",
      tag: "section",
      children: [
        {
          id: "dc-short",
          tag: "p",
          text: "Short.",
          styleRules: [capRule("r-short", "inline-start")],
        },
        {
          id: "dc-long",
          tag: "p",
          text: LONG,
          styleRules: [capRule("r-long", "inline-start")],
        },
        {
          id: "w-narrow",
          tag: "div",
          sizeConstraints: { maxWidth: 140 },
          children: [
            {
              id: "dc-narrow",
              tag: "p",
              text: "Narrow paragraph text.",
              styleRules: [capRule("r-narrow", "left")],
            },
          ],
        },
        {
          id: "w-wide",
          tag: "div",
          sizeConstraints: { maxWidth: 900 },
          children: [
            {
              id: "dc-wide",
              tag: "p",
              text: "Wide.",
              styleRules: [capRule("r-wide", "right")],
            },
          ],
        },
        {
          id: "m-before",
          tag: "p",
          text: "Before margins",
          spacing: { margin: { bottom: 20 } },
        },
        {
          id: "dc-margins",
          tag: "p",
          text: "Margins.",
          spacing: { margin: { top: 24, bottom: 24 } },
          styleRules: [capRule("r-margins", "inline-end")],
        },
        { id: "m-after", tag: "p", text: "After margins" },
        {
          id: "w-flex",
          tag: "div",
          flowLayout: { display: "flex" },
          children: [
            {
              id: "dc-flex",
              tag: "p",
              text: "Flex item.",
              styleRules: [capRule("r-flex", "inline-start")],
            },
            { id: "flex-sib", tag: "p", text: "Sibling" },
          ],
        },
        {
          id: "w-grid",
          tag: "div",
          flowLayout: { display: "grid" },
          children: [
            {
              id: "dc-grid",
              tag: "p",
              text: "Grid item.",
              styleRules: [capRule("r-grid", "inline-start")],
            },
          ],
        },
        {
          id: "w-free",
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
              id: "dc-free",
              tag: "p",
              text: "Free child.",
              freeLayout: { x: 30, y: 20, width: 300, height: 160 },
              styleRules: [capRule("r-free", "inline-start")],
            },
          ],
        },
        {
          id: "dc-authored",
          tag: "p",
          text: "Authored inline-block.",
          display: { display: "inline-block" },
          styleRules: [capRule("r-authored", "inline-start")],
        },
        {
          id: "dc-hover",
          tag: "p",
          text: "Hover cap.",
          styleRules: [capRule("r-hover", "inline-start", { self: ["hover"] })],
        },
        {
          id: "dc-rtl-s",
          tag: "p",
          text: "Right to left start.",
          dir: "rtl",
          styleRules: [capRule("r-rtl-s", "inline-start")],
        },
        {
          id: "dc-rtl-e",
          tag: "p",
          text: "Right to left end.",
          dir: "rtl",
          styleRules: [capRule("r-rtl-e", "inline-end")],
        },
      ],
    },
  ],
};
const CONTAINED = [
  "dc-short",
  "dc-long",
  "dc-narrow",
  "dc-wide",
  "dc-margins",
  "dc-flex",
  "dc-grid",
  "dc-free",
  "dc-rtl-s",
  "dc-rtl-e",
];
const SIDES: Record<string, "left" | "right"> = {
  "dc-short": "left",
  "dc-wide": "right",
  "dc-margins": "right",
  "dc-rtl-s": "right",
  "dc-rtl-e": "left",
};

/** Geometry of one paragraph: display, height, the height of an uncontained clone (plain block wrapper), the side the letter takes. */
async function capGeometry(target: Locator) {
  return target.first().evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const wrapper = document.createElement("div");
    wrapper.style.cssText = `display:block;width:${rect.width}px`;
    const clone = element.cloneNode(true) as HTMLElement;
    clone.removeAttribute("data-node-id");
    clone.style.setProperty("display", "block", "important");
    wrapper.append(clone);
    document.body.append(wrapper);
    const uncontained = clone.getBoundingClientRect().height;
    wrapper.remove();
    const textNode = [...element.childNodes].find(
      (child) => child.nodeType === Node.TEXT_NODE,
    );
    const range = document.createRange();
    if (textNode && (textNode.textContent ?? "").length > 1) {
      range.setStart(textNode, 1);
      range.setEnd(textNode, (textNode.textContent ?? "").length);
    }
    const first = range.getClientRects()[0];
    return {
      display: getComputedStyle(element).display,
      height: rect.height,
      uncontained,
      leftGap: first ? first.left - rect.left : 0,
      rightGap: first ? rect.right - first.right : 0,
    };
  });
}
async function capChecks(page: Page, scope: string) {
  const out: Record<string, Awaited<ReturnType<typeof capGeometry>>> = {};
  for (const label of [
    "Short.",
    LONG,
    "Narrow paragraph text.",
    "Wide.",
    "Margins.",
    "Flex item.",
    "Grid item.",
    "Free child.",
    "Authored inline-block.",
    "Hover cap.",
    "Right to left start.",
    "Right to left end.",
  ])
    out[label.slice(0, 24)] = await capGeometry(
      page.locator(byText(scope, "p", label)),
    );
  return out;
}
const idText: Record<string, string> = {
  "dc-short": "Short.",
  "dc-long": LONG.slice(0, 24),
  "dc-narrow": "Narrow paragraph text.".slice(0, 24),
  "dc-wide": "Wide.",
  "dc-margins": "Margins.",
  "dc-flex": "Flex item.",
  "dc-grid": "Grid item.",
  "dc-free": "Free child.",
  "dc-rtl-s": "Right to left start.",
  "dc-rtl-e": "Right to left end.",
};
function assertContained(
  label: string,
  geometry: Record<string, Awaited<ReturnType<typeof capGeometry>>>,
) {
  for (const id of CONTAINED) {
    const entry = geometry[idText[id]];
    expect(entry.display, `${label} ${id}`).toBe("flow-root");
    // A short paragraph (its text shorter than the letter) grows to contain the float; a long one is already taller.
    if (entry.uncontained < 60)
      expect(
        entry.height,
        `${label} ${id} ${JSON.stringify(entry)}`,
      ).toBeGreaterThan(entry.uncontained + 10);
    else
      expect(
        entry.height,
        `${label} ${id} ${JSON.stringify(entry)}`,
      ).toBeGreaterThanOrEqual(entry.uncontained - 0.5);
    const side = SIDES[id];
    if (side === "left")
      expect(entry.leftGap, `${label} ${id} side`).toBeGreaterThan(20);
    if (side === "right")
      expect(entry.rightGap, `${label} ${id} side`).toBeGreaterThan(20);
  }
  // The authored inline-block is never replaced by flow-root (the fixture's section lays its children out as a flex
  // column, which natively blockifies an inline-block item to "block").
  expect(["inline-block", "block"], `${label} authored display kept`).toContain(
    geometry["Authored inline-block."].display,
  );
  expect(
    geometry["Hover cap."].display,
    `${label} hover-only cap at rest`,
  ).toBe("block");
}

test("QA-04 drop-cap containment: contained in every layout and direction on all surfaces, Hover-only floats contain only on hover, mode transitions/resets/inactive leave no containment, layout side effects", async ({
  page,
  browserName,
}) => {
  test.setTimeout(180_000);
  await importDocument(page, capFixture, "dc-rtl-e");
  const designGeometry = await capChecks(page, SURFACE);
  assertContained("design", designGeometry);

  // Side effects (Design): sibling margin collapse unchanged, Free position stable, Flex/Grid item width unchanged.
  const sideEffects = await page.evaluate((surface) => {
    const el = (id: string) =>
      document.querySelector<HTMLElement>(`${surface} [data-node-id="${id}"]`);
    const measure = () => ({
      gapBefore:
        (el("dc-margins")?.getBoundingClientRect().top ?? 0) -
        (el("m-before")?.getBoundingClientRect().bottom ?? 0),
      gapAfter:
        (el("m-after")?.getBoundingClientRect().top ?? 0) -
        (el("dc-margins")?.getBoundingClientRect().bottom ?? 0),
      free: {
        left: el("dc-free")?.getBoundingClientRect().left,
        top: el("dc-free")?.getBoundingClientRect().top,
      },
      flexWidth: el("dc-flex")?.getBoundingClientRect().width,
      gridWidth: el("dc-grid")?.getBoundingClientRect().width,
      siblingTop: el("flex-sib")?.getBoundingClientRect().top,
    });
    const contained = measure();
    for (const id of ["dc-margins", "dc-free", "dc-flex", "dc-grid"])
      el(id)?.style.setProperty("display", "block", "important");
    const uncontained = measure();
    for (const id of ["dc-margins", "dc-free", "dc-flex", "dc-grid"])
      el(id)?.style.removeProperty("display");
    return { contained, uncontained };
  }, SURFACE);
  expect(sideEffects.contained.gapBefore).toBeCloseTo(
    sideEffects.uncontained.gapBefore,
    1,
  );
  expect(sideEffects.contained.free).toEqual(sideEffects.uncontained.free);
  expect(sideEffects.contained.flexWidth).toBeCloseTo(
    sideEffects.uncontained.flexWidth ?? 0,
    1,
  );
  expect(sideEffects.contained.gridWidth).toBeCloseTo(
    sideEffects.uncontained.gridWidth ?? 0,
    1,
  );

  // Hover-only float: Design forced state.
  await select(page, "dc-hover");
  await inspector(page)
    .getByLabel("Styling target")
    .selectOption({ label: "First Letter (::first-letter)" });
  await inspector(page)
    .getByLabel("Styling state")
    .selectOption({ label: "Hover" });
  await page.mouse.move(2, 2);
  const designHover = await capGeometry(node(page, "dc-hover"));
  await shot(
    page,
    browserName,
    "09-state-conditioned-floated-drop-cap",
    node(page, "dc-hover"),
  );
  await inspector(page)
    .getByLabel("Styling state")
    .selectOption({ label: "Default" });
  const designHoverRest = await capGeometry(node(page, "dc-hover"));
  expect(designHover.display).toBe("flow-root");
  expect(designHover.height).toBeGreaterThan(designHover.uncontained + 10);
  expect(designHoverRest.display).toBe("block");

  // Preview: real hover; Export: real hover.
  await enterPreview(page);
  const previewGeometry = await capChecks(page, SURFACE);
  assertContained("preview", previewGeometry);
  await page.locator(byText(SURFACE, "p", "Hover cap.")).hover();
  const previewHover = await capGeometry(
    page.locator(byText(SURFACE, "p", "Hover cap.")),
  );
  await page.mouse.move(2, 2);
  const previewHoverRest = await capGeometry(
    page.locator(byText(SURFACE, "p", "Hover cap.")),
  );
  await exitPreview(page);
  expect(previewHover.display).toBe("flow-root");
  expect(previewHoverRest.display).toBe("block");
  const exported = await exportedCopy(page);
  const exportGeometry = await capChecks(exported, "body");
  assertContained("export", exportGeometry);
  await exported.locator(byText("body", "p", "Hover cap.")).hover();
  const exportHover = await capGeometry(
    exported.locator(byText("body", "p", "Hover cap.")),
  );
  await exported.close();
  expect(exportHover.display).toBe("flow-root");

  // Mode transitions and resets (Inspector, Design) on the short paragraph.
  const display = () => pseudoStyle(node(page, "dc-short"), "", "display");
  await select(page, "dc-short");
  await inspector(page)
    .getByLabel("Styling target")
    .selectOption({ label: "First Letter (::first-letter)" });
  await openCategory(page, "typography");
  const mode = (label: string) =>
    inspector(page)
      .getByRole("button", { name: label, exact: true })
      .first()
      .click();
  const transitions: Record<string, string> = {};
  await mode("Inline");
  transitions.inline = await display();
  await mode("Initial letter");
  transitions.initialLetter = await display();
  await mode("Floated");
  transitions.floatAgain = await display();
  await inspector(page).getByRole("button", { name: "Reset drop cap" }).click();
  transitions.resetDropCap = await display();
  await shot(
    page,
    browserName,
    "10-drop-cap-after-reset",
    node(page, "dc-short"),
  );
  await page.keyboard.press("ControlOrMeta+z");
  transitions.undoReset = await display();
  await page.keyboard.press("ControlOrMeta+Shift+z");
  transitions.redoReset = await display();
  await page.keyboard.press("ControlOrMeta+z");
  await inspector(page)
    .getByRole("button", { name: /^Reset First Letter.* styling$/ })
    .click();
  transitions.resetTarget = await display();
  await page.keyboard.press("ControlOrMeta+z");
  transitions.undoTargetReset = await display();
  // Inactive: the paragraph becomes inline (no first letter for an inline box): no containment; Undo: back.
  await inspector(page)
    .getByLabel("Styling target")
    .selectOption({ label: "Element" });
  await openCategory(page, "layout");
  await inspector(page)
    .getByRole("button", { name: "Inline", exact: true })
    .first()
    .click();
  transitions.inactive = await display();
  await page.keyboard.press("ControlOrMeta+z");
  transitions.activeAgain = await display();
  expect(transitions).toEqual({
    inline: "block",
    initialLetter: "block",
    floatAgain: "flow-root",
    resetDropCap: "block",
    undoReset: "flow-root",
    redoReset: "block",
    resetTarget: "block",
    undoTargetReset: "flow-root",
    inactive: "block", // authored inline, blockified by the flex-column section; no flow-root
    activeAgain: "flow-root",
  });
  evidence(browserName, "drop-cap", {
    designGeometry,
    previewGeometry,
    exportGeometry,
    sideEffects,
    designHover,
    designHoverRest,
    previewHover,
    previewHoverRest,
    exportHover,
    transitions,
  });
});

// ---------------------------------------------------------------------------
// QA-05 — Backdrop notice; native backdrop in Preview and Export
// ---------------------------------------------------------------------------

const backdropFixture: EditorElementNode = {
  id: "page-root",
  tag: "page",
  children: [
    { id: "before-dlg", tag: "p", text: "Page text" },
    {
      id: "dlg",
      tag: "dialog",
      children: [{ id: "dlg-text", tag: "p", text: "Dialog body" }],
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
};

test("QA-05 Backdrop: authorable with the notice (only for Backdrop, readable when narrow); Design stays inline and interactive; native backdrop in Preview and Export, gone when closed", async ({
  page,
  browserName,
}) => {
  await importDocument(page, backdropFixture, "dlg-text");
  await select(page, "dlg");
  const notice = inspector(page).getByRole("note", {
    name: "Backdrop visibility",
  });
  await expect(notice).toHaveCount(0);
  await inspector(page)
    .getByLabel("Styling target")
    .selectOption({ label: "Backdrop (::backdrop)" });
  await expect(notice).toBeVisible();
  await expect(notice).toHaveText(
    /visible in Preview and Export when the dialog is opened as a modal\. Dialogs remain inline while editing in Design\./,
  );
  await shot(page, browserName, "11-backdrop-inspector-notice");
  // Design: inline, not modal, the page stays interactive (another element selectable).
  const designModal = await node(page, "dlg").evaluate((element) =>
    element.matches(":modal"),
  );
  expect(designModal).toBe(false);
  await select(page, "before-dlg");
  await expect(notice).toHaveCount(0);
  await select(page, "dlg");
  await inspector(page)
    .getByLabel("Styling target")
    .selectOption({ label: "Backdrop (::backdrop)" });
  // Narrow Inspector: the notice wraps inside the panel.
  const handle = page.getByRole("separator", {
    name: "Resize Inspector Panel",
  });
  const handleBox = await handle.boundingBox();
  if (!handleBox) throw new Error("no resize handle");
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + 300);
  await page.mouse.down();
  await page.mouse.move(1599, handleBox.y + 300, { steps: 10 });
  await page.mouse.up();
  const noticeBox = await notice.boundingBox();
  const panelBox = await inspector(page).boundingBox();
  expect(
    noticeBox &&
      panelBox &&
      noticeBox.x + noticeBox.width <= panelBox.x + panelBox.width + 1,
  ).toBe(true);
  const overflow = await inspector(page).evaluate((element) => {
    const scroller = element.querySelector(".overflow-y-auto") ?? element;
    return scroller.scrollWidth - scroller.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(1);

  await enterPreview(page);
  await expect
    .poll(() =>
      page
        .locator(`${SURFACE} dialog`)
        .first()
        .evaluate(
          (element) =>
            (element as HTMLDialogElement).open && element.matches(":modal"),
        ),
    )
    .toBe(true);
  const previewBackdrop = await pseudoStyle(
    page.locator(`${SURFACE} dialog`),
    "::backdrop",
    "background-color",
  );
  await shot(page, browserName, "12-native-styled-backdrop-in-preview");
  await page.keyboard.press("Escape");
  await expect
    .poll(() =>
      page
        .locator(`${SURFACE} dialog`)
        .first()
        .evaluate((element) => element.matches(":modal")),
    )
    .toBe(false);
  await exitPreview(page);
  const exported = await exportedCopy(page);
  const dialog = exported.locator("dialog").first();
  await dialog.evaluate((element) => {
    const modal = element as HTMLDialogElement;
    if (modal.open) modal.close();
    modal.showModal();
  });
  const exportBackdrop = await pseudoStyle(
    dialog,
    "::backdrop",
    "background-color",
  );
  await dialog.evaluate((element) => (element as HTMLDialogElement).close());
  const exportClosed = await dialog.evaluate((element) => ({
    open: (element as HTMLDialogElement).open,
    modal: element.matches(":modal"),
  }));
  await exported.close();
  evidence(browserName, "backdrop", {
    designModal,
    previewBackdrop,
    exportBackdrop,
    exportClosed,
  });
  expect(previewBackdrop).toBe("rgba(124, 58, 237, 0.5)");
  expect(exportBackdrop).toBe("rgba(124, 58, 237, 0.5)");
  expect(exportClosed).toEqual({ open: false, modal: false });
});

// ---------------------------------------------------------------------------
// QA-08B presentation — structured content Mixed; narrow Marker controls
// ---------------------------------------------------------------------------

test("QA-08B Mixed structured content in the Inspector; narrow Marker controls fit", async ({
  page,
  browserName,
}) => {
  await importDocument(page, markerFixture, "n-li3");
  await node(page, "mk-step1").click({ force: true, position: { x: 3, y: 3 } });
  await node(page, "mk-step2").click({
    force: true,
    position: { x: 3, y: 3 },
    modifiers: ["Shift"],
  });
  await inspector(page)
    .getByLabel("Styling target")
    .selectOption({ label: "Marker (::marker)" });
  await openCategory(page, "counters");
  const content = inspector(page).getByRole("combobox", {
    name: "Generated content",
    exact: true,
  });
  await expect(content).toHaveValue("mixed");
  await expect(inspector(page).getByText(/different content/)).toBeVisible();
  await content.scrollIntoViewIfNeeded();
  await shot(page, browserName, "13-structured-content-mixed");
  // Narrow: one list item's Marker content controls at the panel's minimum width.
  await node(page, "mk-glyph").click({ force: true, position: { x: 3, y: 3 } });
  await inspector(page)
    .getByLabel("Styling target")
    .selectOption({ label: "Marker (::marker)" });
  const handle = page.getByRole("separator", {
    name: "Resize Inspector Panel",
  });
  const handleBox = await handle.boundingBox();
  if (!handleBox) throw new Error("no resize handle");
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + 300);
  await page.mouse.down();
  await page.mouse.move(1599, handleBox.y + 300, { steps: 10 });
  await page.mouse.up();
  await openCategory(page, "counters");
  await inspector(page)
    .getByRole("radiogroup", { name: "Part 1 symbol" })
    .scrollIntoViewIfNeeded();
  const overflow = await inspector(page).evaluate((element) => {
    const scroller = element.querySelector(".overflow-y-auto") ?? element;
    return scroller.scrollWidth - scroller.clientWidth;
  });
  await shot(page, browserName, "14-narrow-inspector-marker-content");
  expect(overflow).toBeLessThanOrEqual(1);
});
