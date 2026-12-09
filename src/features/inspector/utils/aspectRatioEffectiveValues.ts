import { resolveAspectRatioStyle } from "@/features/canvas/utils/resolveAspectRatioStyle";
import { ASPECT_RATIO_PRESETS, type AspectRatioPresetKey } from "@/features/editor/types/aspectRatio";
import type { EditorElementNode } from "@/features/editor/types/document";
import { UNMEASURABLE_ROW, type MeasuredStyles } from "@/features/inspector/utils/effectiveCss";
import { foldEffectiveValues, IDENTITY_MARK } from "@/features/inspector/utils/layoutEffectiveValues";
import type { SharedValue } from "@/features/inspector/types/sharedValue";

/**
 * BC-17.7.D.1.1 (D1-QA-02) — effective multi-selection comparison of the CSS
 * `aspect-ratio` property (never the editor's resize-lock preference,
 * aspectRatioLocked). Read from the one shared Layout/Size measurement
 * (computed `aspect-ratio`); an unrendered element uses what its compiled CSS
 * prints (nothing else in the document writes aspect-ratio).
 *
 * - Equivalent ratios are Shared: 16 / 9 equals 32 / 18 (compared as w÷h).
 * - Auto and an unset value compute identically ("auto") and are Shared.
 * - "auto" on a box whose used ratio is its own natural ratio (an inline SVG)
 *   and the "auto R" form (natural ratio when there is one) are comparable only
 *   by identity — never Shared between different elements.
 * - Unreadable → Unknown.
 */

/** Tags whose rendered (measured) box is a replaced element with a possible natural ratio. Media are framed (the frame is measured). */
const NATURAL_RATIO_TAGS: ReadonlySet<string> = new Set(["svg"]);

const RATIO_PRECISION = 1e6;

function collapse(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

/** A positive ratio's comparable key, or undefined when `text` isn't "W / H" or "W". */
function ratioKey(text: string): string | undefined {
  const match = /^([0-9]*\.?[0-9]+(?:e[+-]?[0-9]+)?)(?: ?\/ ?([0-9]*\.?[0-9]+(?:e[+-]?[0-9]+)?))?$/.exec(text);
  if (!match) return undefined;
  const width = Number(match[1]);
  const height = match[2] === undefined ? 1 : Number(match[2]);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return undefined;
  return `ratio:${Math.round((width / height) * RATIO_PRECISION) / RATIO_PRECISION}`;
}

/** One element's effective aspect-ratio as a comparable value (IDENTITY_MARK-tagged when comparable only to itself), undefined when unreadable. */
export function effectiveAspectRatio(node: EditorElementNode, measured: MeasuredStyles | null): string | undefined {
  const row = measured?.get(node.id);
  if (row === UNMEASURABLE_ROW) return undefined;
  let raw: string | undefined;
  if (!measured || !row) {
    const printed = resolveAspectRatioStyle(node).aspectRatio;
    raw = printed === undefined ? "auto" : String(printed);
  } else {
    raw = row["aspect-ratio"];
  }
  if (raw === undefined || raw.trim() === "") return undefined;
  const text = collapse(raw);
  if (text === "auto") return NATURAL_RATIO_TAGS.has(node.tag) ? `auto${IDENTITY_MARK}${node.id}` : "auto";
  const key = ratioKey(text);
  if (key) return key;
  // "auto W / H", "W / H auto" or anything not recognized: comparable only by identity.
  return `${text}${IDENTITY_MARK}${node.id}`;
}

/** Every element's effective aspect-ratio folded into Shared / Mixed / Unknown (with the reason). A Shared value is "auto" or "ratio:<w÷h>". */
export function sharedAspectRatio(nodes: readonly EditorElementNode[], measured: MeasuredStyles | null): SharedValue<string> {
  return foldEffectiveValues(nodes.map((node) => effectiveAspectRatio(node, measured)));
}

/** The preset a Shared effective value matches ("custom" for any other ratio). */
export function effectiveAspectRatioPreset(value: string): AspectRatioPresetKey {
  if (value === "auto") return "auto";
  for (const preset of ASPECT_RATIO_PRESETS) {
    if (preset.value?.mode !== "ratio") continue;
    if (ratioKey(`${preset.value.width} / ${preset.value.height}`) === value) return preset.key;
  }
  return "custom";
}
