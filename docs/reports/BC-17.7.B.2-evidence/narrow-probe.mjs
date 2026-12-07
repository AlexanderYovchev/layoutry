// BC-17.7.B.2 — narrow follow-up probes for the B.1.1 matrix's inconclusive or
// context-dependent cells (pixels against an identical twin; both twins carry
// the same base pseudo rule). Run from the repository root:
//   node docs/reports/BC-17.7.B.2-evidence/narrow-probe.mjs
// Writes narrow-probe-results.json next to this file.
//  A. ::placeholder font fields with the variable test font on the input (the
//     B.1.1 input used the UA font, so variation settings had nothing to vary).
//  B. ::marker text-shadow / emphasis / direction / orientation / font fields
//     for each marker kind: disc outside, decimal outside, string inside.
//  D. ::first-line font features / numeric with fractions at the start of the line;
//     ::marker kerning with a kerning pair in the marker text (B.1.1 text had neither).
//  C. ::before line clamp with generated text: inline (default), block box,
//     and a block box whose clamp is removed by a later display: inline.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "playwright";

const here = path.dirname(fileURLToPath(new URL(import.meta.url)));
const geist = readFileSync(
  "node_modules/next/dist/next-devtools/server/font/geist-latin.woff2",
).toString("base64");
const TEXT =
  "office fluffy AVAV To 1/2 extraordinarily long generated text that wraps onto several lines in a narrow box";

const PLACEHOLDER = {
  fontVariationSettings: 'font-variation-settings: "wght" 900',
  fontFeatureSettings: 'font-feature-settings: "frac" 1',
  fontVariantNumeric: "font-variant-numeric: diagonal-fractions",
  fontVariantCaps: "font-variant-caps: small-caps",
  fontStretch: "font-stretch: 75%",
};
const MARKER_FIELDS = {
  textShadow: "text-shadow: 3px 3px 0 rgb(255,0,0)",
  textEmphasis: "text-emphasis-style: filled circle; -webkit-text-emphasis-style: filled circle",
  direction: "direction: rtl",
  fontVariantCaps: "font-variant-caps: small-caps",
  fontVariationSettings: 'font-variation-settings: "wght" 900',
};
const MARKERS = {
  "disc outside": "list-style: disc outside",
  "decimal outside": "list-style: decimal outside",
  "string inside": 'list-style: inside; list-style-type: "Ab cd 1/2 "',
};

function page() {
  let css = `@font-face{font-family:G;src:url(data:font/woff2;base64,${geist}) format("woff2");font-weight:100 900}
body{margin:0;font:20px/1.4 G, sans-serif} .h{margin:0 0 6px;padding:4px 4px 4px 40px;width:190px;color:#000;background:#fff}
input.h{font:20px G, sans-serif;width:200px;height:40px;border:0}`;
  let html = "";
  let n = 0;
  const pair = (key, on, base, markup) => {
    n += 1;
    css += `.c${n}${base.sel}{${base.decl}} .c${n}.on${base.sel}{${on}}`;
    for (const state of ["on", "off"]) html += markup(`h c${n} ${state === "on" ? "on" : ""}`, `${key}|${state}`);
  };
  for (const [field, decl] of Object.entries(PLACEHOLDER))
    pair(`placeholder:${field}`, decl, { sel: "::placeholder", decl: "color:rgb(20,20,20)" }, (cls, k) => `<input class="${cls}" data-k="${k}" placeholder="${TEXT}">`);
  for (const [kind, listStyle] of Object.entries(MARKERS))
    for (const [field, decl] of Object.entries(MARKER_FIELDS))
      pair(`marker:${kind}:${field}`, decl, { sel: "::marker", decl: "color:rgb(20,20,20)" }, (cls, k) => `<ul style="margin:0;padding:0"><li class="${cls}" data-k="${k}" style='${listStyle}'>${TEXT}</li></ul>`);
  // D: first-line features/numeric, marker kerning.
  for (const [field, decl] of Object.entries({ fontFeatureSettings: 'font-feature-settings: "frac" 1', fontVariantNumeric: "font-variant-numeric: diagonal-fractions" }))
    pair(`first-line:${field}`, decl, { sel: "::first-line", decl: "color:rgb(20,20,20)" }, (cls, k) => `<p class="${cls}" data-k="${k}">1/2 3/4 5/8 1/2 3/4 5/8 1/2 3/4 5/8 1/2 3/4</p>`);
  pair("marker:kerning", "font-kerning: none", { sel: "::marker", decl: "color:rgb(20,20,20);font-family:'Times New Roman', serif" }, (cls, k) => `<ul style="margin:0;padding:0"><li class="${cls}" data-k="${k}" style='list-style-position:inside;list-style-type:"AVAVAV To Wa "'>x</li></ul>`);
  // C: generated-box clamp.
  const clampCases = {
    "inline (default)": "",
    "block box": "display:block;",
    "block box, later inline wins": "display:block;",
  };
  for (const [label, display] of Object.entries(clampCases)) {
    n += 1;
    css += `.c${n}::before{content:${JSON.stringify(TEXT)};${display}} .c${n}.on::before{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}`;
    if (label.includes("later")) css += `.c${n}.on.x::before{display:inline}`;
    for (const state of ["on", "off"])
      html += `<p class="h c${n} ${state === "on" ? "on" : ""} ${label.includes("later") ? "x" : ""}" data-k="before-clamp:${label}|${state}" style="width:190px"></p>`;
  }
  return `<!doctype html><html lang="en"><head><style>${css}</style></head><body>${html}</body></html>`;
}

const results = { generated: new Date().toISOString(), engines: {} };
for (const engine of [chromium, firefox, webkit]) {
  const browser = await engine.launch();
  const tab = await browser.newPage({ viewport: { width: 400, height: 900 } });
  await tab.setContent(page());
  await tab.evaluate(() => document.fonts.ready);
  const keys = await tab.evaluate(() => [...new Set([...document.querySelectorAll("[data-k]")].map((e) => e.dataset.k.split("|")[0]))]);
  const out = {};
  for (const key of keys) {
    const on = await tab.locator(`[data-k="${key}|on"]`).screenshot();
    const off = await tab.locator(`[data-k="${key}|off"]`).screenshot();
    const extra = key.startsWith("before-clamp")
      ? await tab.locator(`[data-k="${key}|on"]`).evaluate((e) => ({ height: Math.round(e.getBoundingClientRect().height), clamp: getComputedStyle(e, "::before").getPropertyValue("-webkit-line-clamp") }))
      : undefined;
    out[key] = { visible: !on.equals(off), ...(extra ? { on: extra } : {}) };
  }
  results.engines[engine.name()] = out;
  await browser.close();
}
writeFileSync(path.join(here, "narrow-probe-results.json"), JSON.stringify(results, null, 1));
for (const key of Object.keys(results.engines.chromium))
  console.log(key.padEnd(44), ["chromium", "firefox", "webkit"].map((e) => (results.engines[e][key].visible ? "+" : "-")).join(" "), JSON.stringify(results.engines.chromium[key].on ?? ""));
