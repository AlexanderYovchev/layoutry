// Throwaway (BC-17.7.D.1.2): does width affect height through min-height:min-content / a % height in an auto grid row?
const { chromium, firefox, webkit } = require("@playwright/test");
const text = "Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua";
(async () => {
  for (const engine of [chromium, firefox, webkit]) {
    const b = await engine.launch(); const p = await b.newPage();
    await p.setContent(`<div style="width:800px"><p id="m" style="margin:0;font:16px/20px sans-serif;width:400px;height:30px;min-height:min-content">${text}</p></div>
<div style="display:grid;grid-template-rows:auto;width:800px;align-items:start"><p id="g" style="margin:0;font:16px/20px sans-serif;width:400px;height:100%">${text}</p></div>`);
    const r = await p.evaluate(() => { const out = {}; for (const id of ["m", "g"]) { const el = document.getElementById(id); const a = el.getBoundingClientRect().height; el.style.width = "100px"; const b2 = el.getBoundingClientRect().height; el.style.width = "400px"; out[id] = [a, b2]; } return out; });
    console.log(engine.name(), JSON.stringify(r)); await b.close();
  }
})();
