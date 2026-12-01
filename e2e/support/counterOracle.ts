import type { Locator } from "@playwright/test";

/*
 * BC-17.6.1 — the rendered number of native CSS counters, measured without
 * any DOM API (none exposes generated counter text; getComputedStyle
 * returns the counter() EXPRESSION, never its value; the accessibility
 * trees omit counters). Generalizes the BC-17.6 oracle to ::marker.
 *
 * Where the element's own text starts (a Range over its first text node,
 * minus the element's left edge) is exactly the rendered width of its
 * generated prefix (::before, or an inside ::marker). The element is
 * measured; then ONLY its own pseudo-element content is replaced by a
 * LITERAL string (a style override on that element) and it is measured
 * again, in place: same box, same font, same neighbours, and its counter
 * operations untouched (content never changes a counter). The difference
 * is ~0 px only when the browser rendered exactly that literal. (BC-17.6
 * measured an in-flow clone instead; WebKit mismeasures a clone placed
 * next to a display:none sibling — a constant 2.75 px bias — so the
 * reference is now the element itself.) With `roman`, the original's own
 * content is first re-declared with every counter()/counters() style
 * switched to upper-roman (values, scopes and order untouched — the
 * counters are the real ones), so every value differs in width even in
 * fonts whose digits are all equally wide. For ::marker the measurement
 * places the marker inside (list-style-position: inside), so it occupies
 * the line — a measuring aid only: numbering doesn't depend on marker
 * position. The page is restored afterwards. Works on every surface and
 * engine.
 */

export type MeasuredPseudo = "::before" | "::marker";

export async function prefixOffsetDifference(
  target: Locator,
  literal: string,
  options: { roman?: boolean; pseudo?: MeasuredPseudo } = {},
): Promise<number> {
  return target.first().evaluate(
    (element, [prefix, asRoman, pseudo]) => {
      const marker = pseudo === "::marker";
      const rewrite = document.createElement("style");
      element.setAttribute("data-ly-measure", "");
      const placement = marker
        ? "[data-ly-measure]{list-style-position:inside!important}"
        : "";
      let content = "";
      if (asRoman)
        content = `[data-ly-measure]${pseudo}{content:${getComputedStyle(
          element,
          pseudo,
        )
          .content.replace(
            /counters\(\s*([^,\s)]+)\s*,\s*("(?:[^"\\]|\\.)*")\s*(?:,\s*[^)]+)?\)/g,
            "counters($1, $2, upper-roman)",
          )
          .replace(
            /counter\(\s*([^,\s)]+)\s*(?:,\s*[^)]+)?\)/g,
            "counter($1, upper-roman)",
          )}!important}`;
      rewrite.textContent = placement + content;
      document.head.append(rewrite);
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
          range.getBoundingClientRect().left - host.getBoundingClientRect().left
        );
      };
      const original = textStart(element);
      const literalStyle = document.createElement("style");
      literalStyle.textContent = `[data-ly-measure]${pseudo}{content:${JSON.stringify(prefix)}!important}`;
      document.head.append(literalStyle);
      const measured = textStart(element);
      literalStyle.remove();
      rewrite.remove();
      element.removeAttribute("data-ly-measure");
      return Math.abs(original - measured);
    },
    [literal, options.roman ?? false, options.pseudo ?? "::before"] as const,
  );
}

const ROMAN: [number, string][] = [
  [10, "X"],
  [9, "IX"],
  [5, "V"],
  [4, "IV"],
  [1, "I"],
];
export function toRoman(value: number): string {
  let rest = value;
  let out = "";
  for (const [size, letters] of ROMAN)
    while (rest >= size) {
      out += letters;
      rest -= size;
    }
  return out;
}
/** The prefix as the roman rewrite renders it: every number in upper-roman. */
export const romanPrefix = (prefix: string) =>
  prefix.replace(/\d+/g, (digits) => toRoman(Number(digits)));
/** Wrong candidates (roman): the prefix's first number changed by -1, +1, +2 and +7 (already-roman prefixes: fewer/more letters). */
export function wrongCandidates(prefix: string): string[] {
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
}

export interface PrefixCheck {
  /** Literal in its real format ("Step 01") vs the rendering: px. */
  expected: number;
  /** Its roman form under the roman rewrite: px. */
  roman: number;
  /** The best-separated wrong number (roman): px. */
  neighbour: number;
  pass: boolean;
}

/** Pass: the literal and its roman form both land where the real text starts (<= 0.05 px) and a wrong number lands >= 0.5 px away. */
export async function checkPrefix(
  target: Locator,
  prefix: string,
  pseudo: MeasuredPseudo = "::before",
): Promise<PrefixCheck> {
  // One round trip: the same in-place measurements as prefixOffsetDifference, batched
  // (decimal literal; then, under the roman rewrite, its roman form and every wrong candidate).
  const [expected, roman, ...wrong] = await measureBatch(target, pseudo, [
    { roman: false, literals: [prefix] },
    {
      roman: true,
      literals: [romanPrefix(prefix), ...wrongCandidates(prefix)],
    },
  ]);
  const neighbour = Math.max(0, ...wrong);
  const round = (value: number) => Math.round(value * 1000) / 1000;
  return {
    expected: round(expected),
    roman: round(roman),
    neighbour: round(neighbour),
    pass: expected <= 0.05 && roman <= 0.05 && neighbour >= 0.5,
  };
}

/** The differences (px) for each literal of each variant, measured in place in ONE evaluate (see prefixOffsetDifference). */
async function measureBatch(
  target: Locator,
  pseudo: MeasuredPseudo,
  variants: { roman: boolean; literals: string[] }[],
): Promise<number[]> {
  return target.first().evaluate(
    (element, [kind, groups]) => {
      const textStart = () => {
        const text = [...element.childNodes].find(
          (child) =>
            child.nodeType === Node.TEXT_NODE &&
            (child.textContent ?? "").trim() !== "",
        );
        if (!text) return Number.NaN;
        const range = document.createRange();
        range.selectNodeContents(text);
        return (
          range.getBoundingClientRect().left -
          element.getBoundingClientRect().left
        );
      };
      const placement =
        kind === "::marker"
          ? "[data-ly-measure]{list-style-position:inside!important}"
          : "";
      const authored = getComputedStyle(element, kind).content;
      const romanContent = authored
        .replace(
          /counters\(\s*([^,\s)]+)\s*,\s*("(?:[^"\\]|\\.)*")\s*(?:,\s*[^)]+)?\)/g,
          "counters($1, $2, upper-roman)",
        )
        .replace(
          /counter\(\s*([^,\s)]+)\s*(?:,\s*[^)]+)?\)/g,
          "counter($1, upper-roman)",
        );
      element.setAttribute("data-ly-measure", "");
      const rewrite = document.createElement("style");
      const literalStyle = document.createElement("style");
      document.head.append(rewrite, literalStyle);
      const out: number[] = [];
      for (const group of groups) {
        rewrite.textContent =
          placement +
          (group.roman
            ? `[data-ly-measure]${kind}{content:${romanContent}!important}`
            : "");
        literalStyle.textContent = "";
        const original = textStart();
        for (const literal of group.literals) {
          literalStyle.textContent = `[data-ly-measure]${kind}{content:${JSON.stringify(literal)}!important}`;
          out.push(Math.abs(original - textStart()));
        }
      }
      rewrite.remove();
      literalStyle.remove();
      element.removeAttribute("data-ly-measure");
      return out;
    },
    [pseudo, variants] as const,
  );
}

/** For generated text without numbers (text, glyphs): the literal lands exactly, a supplied wrong literal doesn't. */
export async function checkLiteral(
  target: Locator,
  literal: string,
  wrong: string,
  pseudo: MeasuredPseudo = "::before",
): Promise<PrefixCheck> {
  const expected = await prefixOffsetDifference(target, literal, { pseudo });
  const neighbour = await prefixOffsetDifference(target, wrong, { pseudo });
  const round = (value: number) => Math.round(value * 1000) / 1000;
  return {
    expected: round(expected),
    roman: round(expected),
    neighbour: round(neighbour),
    pass: expected <= 0.05 && neighbour >= 0.5,
  };
}
