import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import type { EditorElementNode } from "../../src/features/editor/types/document";
import { gotoApp } from "../support/gotoApp";
import { importDocument } from "../support/parityFixtures";

/*
 * BC-17.4 — Inspector performance, before/after the unified Inspector
 * frame. Opt-in (LAYOUTRY_PERF=1), Chromium, production build. Results go
 * to $LAYOUTRY_PERF_OUT (default test-results/bc17-4-perf)/<label>.json. Not part of the default suite.
 *
 * Fixture: a Flow container with 999 Flow children (paragraphs, buttons
 * and boxes with typography, background, border, radius, spacing and
 * some shadows), so the Inspector shows its full section set and the
 * document is ~1,000 elements.
 *
 * Every latency is measured in the page: from the triggering event
 * (capture phase, before any handler) to a task queued after the next
 * animation frame, i.e. the event's handlers, React's commit, style,
 * layout and the paint scheduling of that frame.
 */

test.skip(
  !process.env.LAYOUTRY_PERF,
  "opt-in performance measurement (LAYOUTRY_PERF=1)",
);

const LABEL = process.env.LAYOUTRY_PERF_LABEL ?? "run";
// Outside test-results/, which Playwright empties at the start of every run.
const OUT =
  process.env.LAYOUTRY_PERF_OUT ?? path.join("test-results", "bc17-4-perf");
const SURFACE = "[data-document-surface]";

function flowPerfDocument(): EditorElementNode {
  const children: EditorElementNode[] = [];
  for (let index = 0; index < 999; index += 1) {
    const kind = index % 3;
    children.push({
      id: `n-${index}`,
      tag: kind === 0 ? "p" : kind === 1 ? "button" : "div",
      ...(kind === 2 ? {} : { text: `Item ${index}` }),
      typography:
        kind === 2
          ? undefined
          : { fontSize: { value: 12, unit: "px" }, color: "#1f2937" },
      background: { color: index % 2 === 0 ? "#e0f2fe" : "#fef3c7" },
      border: {
        top: {
          width: { value: 1, unit: "px" },
          style: "solid",
          color: "#94a3b8",
        },
      },
      borderRadius: { topLeft: { value: 4, unit: "px" } },
      spacing: { margin: { bottom: 2 }, padding: { left: 4 } },
      ...(index % 5 === 0
        ? {
            boxShadow: [
              {
                id: `s-${index}`,
                enabled: true,
                inset: false,
                offsetY: { value: 1, unit: "px" },
                blur: { value: 2, unit: "px" },
                color: "#00000033",
              },
            ],
          }
        : {}),
    });
  }
  return {
    id: "page-root",
    tag: "page",
    children: [{ id: "flow", tag: "section", children }],
  };
}

const stats = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  return {
    samples: values.length,
    median: Math.round(at(0.5) * 10) / 10,
    p95: Math.round(at(0.95) * 10) / 10,
    max: Math.round((sorted.at(-1) ?? 0) * 10) / 10,
  };
};

/** Installs the event → next-frame latency recorder (pointerdown and keydown, capture phase). */
async function installLatency(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as {
      __lat: number[];
      __latOn: boolean;
      __latFrames: number;
    };
    w.__lat = [];
    w.__latOn = false;
    w.__latFrames = 1;
    const record = (event: Event) => {
      if (!w.__latOn) return;
      // Modifier presses (Shift for multi-selection, Control for Undo) aren't actions.
      if (
        event instanceof KeyboardEvent &&
        ["Shift", "Control", "Alt", "Meta"].includes(event.key)
      )
        return;
      const start = performance.now();
      const done = () =>
        setTimeout(() => w.__lat.push(performance.now() - start), 0);
      // A window-level shortcut (Undo/Redo) updates the store outside React's
      // event system, so React renders in a later task: wait one more frame.
      requestAnimationFrame(() =>
        w.__latFrames === 2 ? requestAnimationFrame(done) : done(),
      );
    };
    window.addEventListener("pointerdown", record, { capture: true });
    window.addEventListener("keydown", record, { capture: true });
  });
}
async function measure(
  page: Page,
  run: () => Promise<void>,
  frames: 1 | 2 = 1,
): Promise<number[]> {
  await page.evaluate((count) => {
    const w = window as unknown as {
      __lat: number[];
      __latOn: boolean;
      __latFrames: number;
    };
    w.__lat = [];
    w.__latOn = true;
    w.__latFrames = count;
  }, frames);
  await run();
  await page.waitForTimeout(150);
  return page.evaluate(() => {
    const w = window as unknown as { __lat: number[]; __latOn: boolean };
    w.__latOn = false;
    return w.__lat;
  });
}

const node = (page: Page, id: string) =>
  page.locator(`${SURFACE} [data-node-id="${id}"]`).first();

async function clickNode(
  page: Page,
  id: string,
  modifiers?: ("Shift" | "Control")[],
) {
  await node(page, id).click({ modifiers, timeout: 10_000 });
  await page.waitForTimeout(60);
}

/** The header button of a category (after BC-17.4) or of the section with the same purpose (before). */
async function toggleHeader(page: Page, names: string[]) {
  for (const name of names) {
    const header = page
      .locator("[data-inspector-palette]")
      .getByRole("button", { name, exact: true })
      .and(page.locator("[aria-expanded]"));
    if ((await header.count()) > 0) return { name, header: header.first() };
  }
  throw new Error(`no header among ${names.join(", ")}`);
}

test("1,000-element Inspector measurements", async ({ browser }) => {
  test.setTimeout(600_000);
  const result: Record<string, unknown> = { label: LABEL };
  const page = await (
    await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  ).newPage();
  await gotoApp(page);
  await importDocument(page, flowPerfDocument(), "n-998");
  result.userAgent = await page.evaluate(() => navigator.userAgent);
  await installLatency(page);

  // Initial Inspector rendering: nothing selected → one element selected.
  const initial: number[] = [];
  for (let run = 0; run < 15; run += 1) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(80);
    initial.push(
      ...(await measure(page, () => clickNode(page, `n-${(run % 3) + 30}`))),
    );
  }
  result.initialInspectorRender = stats(initial);

  // Single-element selection changes (p ↔ button ↔ div).
  const single = await measure(page, async () => {
    for (let run = 0; run < 30; run += 1)
      await clickNode(page, `n-${(run % 6) + 60}`);
  });
  result.singleSelectionChange = stats(single);

  // Multi-selection changes: add elements one by one with Shift.
  const multi: number[] = [];
  for (let run = 0; run < 6; run += 1) {
    await clickNode(page, "n-90");
    multi.push(
      ...(await measure(page, async () => {
        for (const id of ["n-93", "n-96", "n-99", "n-102"])
          await clickNode(page, id, ["Shift"]);
      })),
    );
  }
  result.multiSelectionChange = stats(multi);

  // Category (or, before, section) expansion: collapse + expand.
  await clickNode(page, "n-120");
  const { name: toggled, header } = await toggleHeader(page, [
    "Effects",
    "Box Shadow",
  ]);
  const expansion = await measure(page, async () => {
    for (let run = 0; run < 20; run += 1) {
      await header.click();
      await page.waitForTimeout(60);
    }
  });
  result.categoryExpansion = { header: toggled, ...stats(expansion) };

  // Property search (after BC-17.4 only): type a query, clear it.
  const search = page.getByRole("searchbox", { name: "Search properties" });
  if ((await search.count()) > 0) {
    await search.click();
    const typing = await measure(page, async () => {
      for (let run = 0; run < 6; run += 1) {
        await page.keyboard.type("radius", { delay: 30 });
        for (let index = 0; index < 6; index += 1)
          await page.keyboard.press("Backspace");
      }
    });
    result.propertySearchKeystroke = stats(typing);
    await page.keyboard.press("Escape");
  } else {
    result.propertySearchKeystroke = "not available (no search before BC-17.4)";
  }

  // Single-property update: Arrow Up in Font size (one committed step per key).
  await clickNode(page, "n-120");
  const fontSize = page.getByLabel("Font size", { exact: true });
  await expect(fontSize).toBeVisible();
  await fontSize.click();
  // 31 steps: the session ends one step up, so it commits one real history entry.
  const update = await measure(page, async () => {
    for (let run = 0; run < 31; run += 1) {
      await page.keyboard.press(run % 2 === 0 ? "ArrowUp" : "ArrowDown");
      await page.waitForTimeout(40);
    }
  });
  result.singlePropertyUpdate = stats(update);
  await page.keyboard.press("Enter");

  // Inspector update latency: Undo/Redo with the Inspector showing the edited element.
  await clickNode(page, "n-120");
  const sizes = new Set<string>();
  const undoRedo = await measure(
    page,
    async () => {
      for (let run = 0; run < 20; run += 1) {
        await page.keyboard.press(
          run % 2 === 0 ? "Control+z" : "Control+Shift+z",
        );
        await page.waitForTimeout(60);
        sizes.add(
          await node(page, "n-120").evaluate(
            (element) => getComputedStyle(element).fontSize,
          ),
        );
      }
    },
    2,
  );
  // Two distinct sizes prove every press really undid / redid the edit.
  result.inspectorUpdateUndoRedo = {
    ...stats(undoRedo),
    fontSizesSeen: [...sizes],
  };

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(
    path.join(OUT, `${LABEL}.json`),
    JSON.stringify(result, null, 2),
  );
});
