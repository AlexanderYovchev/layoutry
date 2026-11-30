import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { EditorElementNode } from "../../src/features/editor/types/document";
import type { StyleRule } from "../../src/features/editor/types/styleRules";
import { gotoApp } from "../support/gotoApp";
import { importDocument } from "../support/parityFixtures";

/*
 * BC-17.5.2 — state selection with the Component scope in a production
 * build: 1,000 elements in 250 nested Card pairs (outer card > body >
 * inner card > button, 3 rules per button). Choosing "Component hover —
 * Card (nearest)" / Default (change event → next painted frame), with the
 * forced attribute verified on the NEAREST card each time. Opt-in
 * (LAYOUTRY_PERF=1); results to $LAYOUTRY_PERF_OUT/<label>.json.
 */

test.skip(!process.env.LAYOUTRY_PERF, "opt-in performance measurement (LAYOUTRY_PERF=1)");

const rule = (id: string, condition: StyleRule["condition"], color: string): StyleRule => ({ id, target: "element", condition, groups: { background: { color } } });

function documentWithCards(): EditorElementNode {
  const children: EditorElementNode[] = [];
  for (let index = 0; index < 250; index += 1) {
    const button: EditorElementNode = {
      id: `b-${index}`,
      tag: "button",
      text: `Button ${index}`,
      styleRules: [
        rule(`b-${index}-c`, { ancestor: { scope: { kind: "component" }, atom: "hover" } }, "#1d4ed8"),
        rule(`b-${index}-h`, { self: ["hover"] }, "#2563eb"),
        rule(`b-${index}-f`, { self: ["focus-visible"] }, "#1e40af"),
      ],
    };
    children.push({ id: `out-${index}`, tag: "div", component: "card", children: [{ id: `body-${index}`, tag: "div", children: [{ id: `in-${index}`, tag: "div", component: "card", children: [button] }] }] });
  }
  return { id: "page-root", tag: "page", children: [{ id: "wrap", tag: "section", children }] };
}

const stats = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  return { samples: values.length, median: Math.round(at(0.5) * 10) / 10, p95: Math.round(at(0.95) * 10) / 10 };
};

test("Component-scope state selection at 1,000 elements in nested cards", async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await gotoApp(page);
  await importDocument(page, documentWithCards(), "b-249");
  const target = page.locator('[data-document-surface] [data-node-id="b-100"]');
  await target.click();
  const select = page.locator("[data-inspector-palette]").getByLabel("Styling state");
  await select.waitFor();
  const latencies: number[] = [];
  for (let run = 0; run < 30; run += 1) {
    const label = run % 2 === 0 ? "Component hover — Card (nearest)" : "Default";
    const value = await select.evaluate((element, wanted) => [...(element as HTMLSelectElement).options].find((option) => option.textContent === wanted)?.value ?? "", label);
    expect(value === "" && label !== "Default").toBe(false);
    const ms = await select.evaluate(
      (element, next) =>
        new Promise<number>((resolve) => {
          const start = performance.now();
          const selectElement = element as HTMLSelectElement;
          selectElement.value = next;
          selectElement.dispatchEvent(new Event("change", { bubbles: true }));
          requestAnimationFrame(() => setTimeout(() => resolve(performance.now() - start), 0));
        }),
      value,
    );
    latencies.push(ms);
    const inner = page.locator('[data-document-surface] [data-node-id="in-100"]');
    if (run % 2 === 0) await expect(inner).toHaveAttribute("data-ly-force", "hover");
    else await expect(inner).not.toHaveAttribute("data-ly-force");
    await expect(page.locator('[data-document-surface] [data-node-id="out-100"]')).not.toHaveAttribute("data-ly-force");
  }
  const out = process.env.LAYOUTRY_PERF_OUT ?? path.join("test-results", "bc17-5-2-perf");
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, `${process.env.LAYOUTRY_PERF_LABEL ?? "run"}.json`), JSON.stringify({ componentStateSelection: stats(latencies) }, null, 2));
});
