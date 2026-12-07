// BC-17.7.B.1.1 (B1-QA-04) — the permanent pseudo-element capability probe.
// Every newly activated (Stage B) typography field on every pseudo-element
// target, in Chromium, Firefox and WebKit (Playwright), compared by PIXELS
// against an identical twin without the declaration. Syntax acceptance
// (CSS.supports) is recorded separately and never counted as support.
// Run from the repository root:
//   node docs/reports/BC-17.7.B.1.1-evidence/pseudo-capability-probe.mjs
// Writes pseudo-capability-results.json next to this file.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "playwright";

const here = path.dirname(fileURLToPath(new URL(import.meta.url)));
const geist = readFileSync(
  "node_modules/next/dist/next-devtools/server/font/geist-latin.woff2",
).toString("base64");

// field → [declaration on the target, extra declaration on BOTH twins' host (or "")]
const FIELDS = {
  textTransform: ["text-transform: uppercase", ""],
  wordSpacing: ["word-spacing: 24px", ""],
  textIndent: ["text-indent: 40px", ""],
  whiteSpace: ["white-space: pre", ""],
  textWrap: ["text-wrap: balance", ""],
  textOverflow: ["text-overflow: ellipsis", ""],
  hyphens: ["hyphens: auto; -webkit-hyphens: auto", ""],
  wordBreak: ["word-break: break-all", ""],
  overflowWrap: ["overflow-wrap: anywhere", ""],
  lineBreak: ["line-break: anywhere", ""],
  verticalAlign: ["vertical-align: 10px", ""],
  lineClamp: ["display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 1; overflow: hidden", ""],
  textDecorationStyle: ["text-decoration-line: underline; text-decoration-style: wavy", "PAIR:text-decoration-line: underline"],
  textDecorationColor: ["text-decoration-line: underline; text-decoration-color: rgb(255,0,0)", "PAIR:text-decoration-line: underline"],
  textDecorationThickness: ["text-decoration-line: underline; text-decoration-thickness: 5px", "PAIR:text-decoration-line: underline"],
  textUnderlineOffset: ["text-decoration-line: underline; text-underline-offset: 8px", "PAIR:text-decoration-line: underline"],
  textUnderlinePosition: ["text-decoration-line: underline; text-decoration-thickness: 2px; text-underline-position: under", "PAIR:text-decoration-line: underline; text-decoration-thickness: 2px"],
  textEmphasis: ["text-emphasis-style: filled circle; -webkit-text-emphasis-style: filled circle", ""],
  textShadow: ["text-shadow: 3px 3px 0 rgb(255,0,0)", ""],
  fontVariantCaps: ["font-variant-caps: small-caps", ""],
  fontVariantNumeric: ["font-variant-numeric: diagonal-fractions", ""],
  fontVariantLigatures: ["font-variant-ligatures: none", "font-family: Calibri, sans-serif"],
  fontKerning: ["font-kerning: none", "font-family: 'Times New Roman', serif"],
  fontStretch: ["font-stretch: 75%", "font-family: Bahnschrift, sans-serif"],
  fontOpticalSizing: ["font-optical-sizing: none", "font-family: Sitka, 'Sitka Text', serif"],
  fontFeatureSettings: ['font-feature-settings: "frac" 1', ""],
  fontVariationSettings: ['font-variation-settings: "wght" 900', ""],
  direction: ["direction: rtl", ""],
  unicodeBidi: ["unicode-bidi: plaintext", ""],
  writingMode: ["writing-mode: vertical-rl", ""],
  textOrientation: ["text-orientation: upright", "writing-mode: vertical-rl"],
};
const TEXT =
  "office fluffy AVAV To 1/2 extraordinarily incomprehensibilities aaaaaaaaaaaaaaaaaaaaaaaaaa bb cc dd ee ff gg";

// target → how the host element is written and the pseudo selector
const TARGETS = {
  before: { pseudo: "::before", generated: true },
  after: { pseudo: "::after", generated: true },
  "before (display: block)": { pseudo: "::before", generated: true, block: true },
  "first-line": { pseudo: "::first-line" },
  "first-letter": { pseudo: "::first-letter" },
  placeholder: { pseudo: "::placeholder", input: true },
  marker: { pseudo: "::marker", list: true },
  selection: { pseudo: "::selection", select: true },
};

function page() {
  let css = `@font-face{font-family:G;src:url(data:font/woff2;base64,${geist}) format("woff2");font-weight:100 900}
body{margin:0;font:20px/1.4 G, sans-serif} .h{margin:0 0 6px;padding:4px;width:170px;color:#000;background:#fff;display:block}
input.h{width:170px;height:60px;border:0} li.h{display:list-item;list-style-position:inside;list-style-type:"Ab cd 1/2 fl "}`;
  let html = "";
  let index = 0;
  for (const [target, spec] of Object.entries(TARGETS))
    for (const [field, [decl, extra]] of Object.entries(FIELDS)) {
      index += 1;
      const pair = extra.startsWith("PAIR:");
      const host = pair ? "" : extra;
      const base = pair ? extra.slice(5) : "";
      const cls = `t${index}`;
      css += `.${cls}{${host}}`;
      if (spec.generated)
        css += `.${cls}${spec.pseudo}{content:${JSON.stringify(TEXT)};${spec.block ? "display:block;" : ""}${base}}`;
      // Both twins carry the SAME base rule for the target, so only the probed declaration differs
      // (a ::first-letter box, a custom ::selection highlight or ::placeholder colour exist in both).
      else css += `.${cls}${spec.pseudo}{color:rgb(20,20,20);${spec.select ? "background:rgb(180,200,255);" : ""}${base}}`;
      css += `.${cls}.on${spec.pseudo}{${decl}}`;
      for (const state of ["on", "off"]) {
        const attrs = `class="h ${cls} ${state === "on" ? "on" : ""}" data-k="${target}|${field}|${state}" lang="en"`;
        if (spec.input) html += `<input ${attrs} placeholder="${TEXT}">`;
        else if (spec.list) html += `<ul style="margin:0;padding:0"><li ${attrs}>${TEXT}</li></ul>`;
        else if (spec.generated) html += `<p ${attrs}></p>`;
        else html += `<p ${attrs}>${TEXT}</p>`;
      }
    }
  return `<!doctype html><html lang="en"><head><style>${css}</style></head><body>${html}</body></html>`;
}

const results = { generated: new Date().toISOString(), fields: Object.keys(FIELDS), targets: Object.keys(TARGETS), engines: {} };
for (const engine of [chromium, firefox, webkit]) {
  const browser = await engine.launch();
  const tab = await browser.newPage({ viewport: { width: 400, height: 900 } });
  await tab.setContent(page());
  await tab.evaluate(() => document.fonts.ready);
  const out = {};
  for (const [target, spec] of Object.entries(TARGETS))
    for (const field of Object.keys(FIELDS)) {
      const shot = async (state) => {
        const locator = tab.locator(`[data-k="${target}|${field}|${state}"]`);
        if (spec.select)
          await locator.evaluate((element) => {
            const range = document.createRange();
            range.selectNodeContents(element);
            const selection = window.getSelection();
            selection?.removeAllRanges();
            selection?.addRange(range);
          });
        const image = await locator.screenshot();
        if (spec.select) await tab.evaluate(() => window.getSelection()?.removeAllRanges());
        return image;
      };
      const visible = !(await shot("on")).equals(await shot("off"));
      const property = FIELDS[field][0].split(";").pop().split(":")[0].trim();
      const value = FIELDS[field][0].split(";").pop().split(":").slice(1).join(":").trim();
      const supports = await tab.evaluate(([p, v]) => CSS.supports(p, v), [property, value]);
      (out[target] ??= {})[field] = { visible, supports };
    }
  results.engines[engine.name()] = out;
  await browser.close();
}
writeFileSync(path.join(here, "pseudo-capability-results.json"), JSON.stringify(results, null, 1));
for (const target of Object.keys(TARGETS)) {
  console.log(`== ${target}`);
  for (const field of Object.keys(FIELDS))
    console.log(
      field.padEnd(24),
      ["chromium", "firefox", "webkit"].map((engine) => (results.engines[engine][target][field].visible ? "+" : "-")).join(" "),
    );
}
