// BC-17.7.B.2.1 (B2-QA-03) — narrow probe: the ::placeholder exclusions that B.2
// justified by single-line (input) behaviour, re-checked on a MULTILINE
// <textarea> placeholder with long words, in Chromium, Firefox and WebKit.
// Pixels against an identical twin; both twins carry the same base rule.
// The same declarations on an <input> placeholder are recorded alongside, so
// a capability that only works in a text area is visible as such.
// Run from the repository root:
//   node docs/reports/BC-17.7.B.2.1-evidence/textarea-placeholder-probe.mjs
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "playwright";

const here = path.dirname(fileURLToPath(new URL(import.meta.url)));
const geist = readFileSync("node_modules/next/dist/next-devtools/server/font/geist-latin.woff2").toString("base64");
const TEXT =
  "office extraordinarily incomprehensibilities aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa bb   spaced   words\nsecond line after a newline and more words to wrap again and again";

const FIELDS = {
  whiteSpace: "white-space: pre",
  whiteSpaceNowrap: "white-space: nowrap",
  textOverflow: "text-overflow: ellipsis; white-space: nowrap; overflow: hidden",
  // What Layoutry can author on a placeholder: white-space + text-overflow (overflow isn't a placeholder group).
  textOverflowAuthorable: "text-overflow: ellipsis; white-space: nowrap",
  // The twin already has nowrap, so only text-overflow differs.
  textOverflowOnly: "text-overflow: ellipsis",
  hyphens: "hyphens: auto; -webkit-hyphens: auto",
  wordBreak: "word-break: break-all",
  overflowWrap: "overflow-wrap: anywhere",
  lineBreak: "line-break: anywhere",
  lineClamp: "display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 1; overflow: hidden",
  verticalAlign: "vertical-align: 10px",
  direction: "direction: rtl",
  unicodeBidi: "unicode-bidi: plaintext",
  writingMode: "writing-mode: vertical-rl",
  textOrientation: "text-orientation: upright; writing-mode: vertical-rl",
};

function page() {
  let css = `@font-face{font-family:G;src:url(data:font/woff2;base64,${geist}) format("woff2");font-weight:100 900}
body{margin:0} .h{display:block;margin:0 0 6px;font:18px/1.4 G, sans-serif;width:180px;border:0;background:#fff;padding:4px}
textarea.h{height:140px;resize:none} input.h{height:36px}`;
  let html = "";
  let n = 0;
  for (const [field, decl] of Object.entries(FIELDS))
    for (const control of ["textarea", "input"]) {
      n += 1;
      css += `.c${n}::placeholder{color:rgb(20,20,20);${field === "textOverflowOnly" ? "white-space:nowrap;" : ""}} .c${n}.on::placeholder{${decl}}`;
      for (const state of ["on", "off"]) {
        const attrs = `class="h c${n} ${state === "on" ? "on" : ""}" data-k="${control}:${field}|${state}" lang="en" placeholder="${TEXT}"`;
        html += control === "textarea" ? `<textarea ${attrs}></textarea>` : `<input ${attrs}>`;
      }
    }
  return `<!doctype html><html lang="en"><head><style>${css}</style></head><body>${html}</body></html>`;
}

const results = { generated: new Date().toISOString(), engines: {} };
for (const engine of [chromium, firefox, webkit]) {
  const browser = await engine.launch();
  const tab = await browser.newPage({ viewport: { width: 400, height: 900 } });
  await tab.setContent(page());
  await tab.evaluate(() => document.fonts.ready);
  const out = {};
  for (const field of Object.keys(FIELDS))
    for (const control of ["textarea", "input"]) {
      const key = `${control}:${field}`;
      const on = await tab.locator(`[data-k="${key}|on"]`).screenshot();
      const off = await tab.locator(`[data-k="${key}|off"]`).screenshot();
      out[key] = { visible: !on.equals(off) };
    }
  results.engines[engine.name()] = out;
  await browser.close();
}
writeFileSync(path.join(here, "textarea-placeholder-results.json"), JSON.stringify(results, null, 1));
for (const field of Object.keys(FIELDS))
  console.log(
    field.padEnd(18),
    ["textarea", "input"].map((control) => `${control} ` + ["chromium", "firefox", "webkit"].map((e) => (results.engines[e][`${control}:${field}`].visible ? "+" : "-")).join("")).join("   "),
  );
