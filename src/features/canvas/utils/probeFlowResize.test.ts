import { afterEach, describe, expect, it, vi } from "vitest";
import { probeFlowResizeAxis, verifyFlowResizeCommit } from "@/features/canvas/utils/probeFlowResize";

/*
 * BC-17.7.D.1.1 (D1-QA-03) — the probe on stand-in geometry (jsdom has no
 * layout: the border box is a model of the inline style the probe writes).
 * - The verified range reaches the gesture's real reach (finite bounds).
 * - A flex item is verified under its real grow/shrink ("layout-controlled").
 * - The release check measures the one committed value and restores the
 *   inline style exactly.
 */

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

/** % width of a 400px reference (4px per 1%) that saturates at `cap`; px as written; a growing flex item fills 500px. */
function element(options: { cap?: number; flexParent?: boolean; grow?: string; style?: string } = {}) {
  const parent = document.createElement("div");
  if (options.flexParent) parent.style.display = "flex";
  const el = document.createElement("div");
  if (options.style !== undefined) el.setAttribute("style", options.style);
  if (options.grow !== undefined) el.style.flexGrow = options.grow;
  parent.appendChild(el);
  document.body.appendChild(parent);
  const width = () => {
    if (options.flexParent && el.style.flexGrow !== "" && el.style.flexGrow !== "0") return 500;
    const value = el.style.width;
    if (value.endsWith("%")) return Math.min(parseFloat(value) * 4, options.cap ?? Infinity);
    if (value.endsWith("px")) return parseFloat(value);
    return 200;
  };
  vi.spyOn(el, "getBoundingClientRect").mockImplementation(() => {
    const w = width();
    return { left: 0, top: 0, width: w, height: 50, right: w, bottom: 50, x: 0, y: 0, toJSON: () => ({}) };
  });
  return el;
}

describe("probeFlowResizeAxis (D1-QA-03)", () => {
  it("verifies the reachable range: a response that saturates inside the reach is refused as nonlinear", () => {
    // start 200px; the old headroom range ended at 600px, the saturation is at 700px, the reach is 900px.
    const withoutReach = probeFlowResizeAxis(element({ cap: 700 }), "width", "width", "%");
    expect(withoutReach.unit).toEqual({ k: 4, c: 0 });
    const withReach = probeFlowResizeAxis(element({ cap: 700 }), "width", "width", "%", 900);
    expect(withReach.unit).toBeNull();
    expect(withReach.unitIssue).toBe("nonlinear");
  });

  it("a linear response over the whole reach is kept", () => {
    expect(probeFlowResizeAxis(element(), "width", "width", "%", 900).unit).toEqual({ k: 4, c: 0 });
  });

  it("a growing flex item's relative size is layout-controlled; its px scale keeps the legacy value with a note flag", () => {
    const relative = probeFlowResizeAxis(element({ flexParent: true, grow: "1" }), "width", "width", "%", 900);
    expect(relative.unit).toBeNull();
    expect(relative.unitIssue).toBe("layout-controlled");
    const px = probeFlowResizeAxis(element({ flexParent: true, grow: "1" }), "width", "width", "px", 900);
    expect(px.px).toEqual({ k: 1, c: 0 });
    expect(px.pxLayoutControlled).toBe(true);
  });

  it("a flex item that doesn't grow is verified normally", () => {
    const probe = probeFlowResizeAxis(element({ flexParent: true, grow: "0" }), "width", "width", "%", 900);
    expect(probe.unit).toEqual({ k: 4, c: 0 });
    expect(probe.pxLayoutControlled).toBeUndefined();
  });

  it("restores the inline style exactly (or no style attribute)", () => {
    const styled = element({ style: "color: red; width: 50%;" });
    const before = styled.style.cssText;
    probeFlowResizeAxis(styled, "width", "width", "%", 900);
    expect(styled.style.cssText).toBe(before);
    const bare = element();
    probeFlowResizeAxis(bare, "width", "width", "%", 900);
    expect(bare.hasAttribute("style")).toBe(false);
  });
});

describe("verifyFlowResizeCommit (D1-QA-03)", () => {
  it("passes a committed value that renders the target and fails one that doesn't; the style is restored", () => {
    const el = element({ cap: 700, style: "width: 50%;" });
    expect(verifyFlowResizeCommit(el, [{ axis: "width", field: "width", css: "100%", unit: "%", target: 400 }])).toEqual([]);
    const failing = { axis: "width" as const, field: "width" as const, css: "200%", unit: "%" as const, target: 800 };
    expect(verifyFlowResizeCommit(el, [failing])).toEqual([failing]);
    expect(el.style.cssText).toBe("width: 50%;");
  });
});
