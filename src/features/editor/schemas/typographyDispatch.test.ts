// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  editorElementNodeSchema,
  typographyFullSchema,
} from "@/features/editor/schemas/editorDocumentSchema";

/*
 * BC-17.7.A.1 (A-QA-07) — the key-dispatched typography schema must accept
 * and reject exactly what the full strict schema does (no weakened
 * validation, no unknown key, no skipped nested check), keep the issue
 * path, and return the object unchanged. Oracle: typographyFullSchema.
 */

const corpus: unknown[] = [
  {},
  { fontSize: { value: 16, unit: "px" }, color: "#111" },
  {
    fontWeight: 700,
    textAlign: "start",
    lineHeight: { value: 1.5, unit: "unitless" },
  },
  { direction: "rtl", writingMode: "vertical-rl" },
  // BC-17.7.B (format 4.4): the widened writing-mode enum, valid and invalid.
  { writingMode: "sideways-lr" },
  { writingMode: "sideways-rl", textShadow: [] },
  { writingMode: "sideways-up" },
  { initialLetter: { lines: 3, sink: 2 } },
  { textWrap: "balance" },
  {
    fontSize: { value: 16, unit: "px" },
    lineClamp: 3,
    textOverflow: "ellipsis",
  },
  {
    textShadow: [
      {
        id: "s1",
        enabled: true,
        offsetX: { value: 1, unit: "px" },
        offsetY: { value: -1, unit: "px" },
        color: "#000",
      },
    ],
  },
  {
    fontFeatureSettings: [{ tag: "liga", value: 0 }],
    fontVariationSettings: [{ axis: "wght", value: 650 }],
  },
  {
    textIndent: { value: -2, unit: "em" },
    wordSpacing: { value: -1, unit: "px" },
  },
  // invalid base fields, with and without extension keys
  { fontSize: { value: 16, unit: "furlong" } },
  { fontSize: { value: 16, unit: "furlong" }, textWrap: "balance" },
  { fontWeight: 650 },
  { initialLetter: { lines: 3, sink: 4 } },
  // invalid extension fields
  { textWrap: "sideways" },
  { lineClamp: 0 },
  {
    fontFeatureSettings: [
      { tag: "liga", value: 0 },
      { tag: "liga", value: 1 },
    ],
  },
  { fontVariationSettings: [{ axis: "wght;}", value: 1 }] },
  { textShadow: [] },
  // unknown keys
  { fontSize: { value: 16, unit: "px" }, fontSmooth: "always" },
  { textWrap: "balance", fontSmooth: "always" },
  { __proto__: { textWrap: "balance" } },
  // non-objects
  "bold",
  42,
  null,
  [],
  [{ color: "#000" }],
];

const nodeWith = (typography: unknown) => ({
  id: "t",
  tag: "p",
  text: "x",
  typography,
});

describe("A-QA-07: dispatched typography validation ≡ the full strict schema", () => {
  corpus.forEach((typography, index) =>
    it(`case ${index}: ${JSON.stringify(typography)}`, () => {
      const reference = typographyFullSchema.safeParse(typography).success;
      expect(
        editorElementNodeSchema.safeParse(nodeWith(typography)).success,
      ).toBe(reference);
    }),
  );

  it("keeps the issue path and message of the nested field", () => {
    const result = editorElementNodeSchema.safeParse(
      nodeWith({
        textShadow: [
          {
            id: "s1",
            enabled: true,
            offsetX: { value: 1, unit: "vh" },
            offsetY: { value: 0, unit: "px" },
            color: "#000",
          },
        ],
      }),
    );
    expect(result.success).toBe(false);
    const paths =
      result.error?.issues.map((issue) => issue.path.join(".")) ?? [];
    expect(
      paths.some((path) => path.startsWith("typography.textShadow.0.offsetX")),
    ).toBe(true);
  });

  it("returns the same values it was given (base-only and extended objects)", () => {
    for (const typography of [corpus[1], corpus[7]]) {
      const parsed = editorElementNodeSchema.parse(nodeWith(typography));
      expect(parsed.typography).toEqual(typography);
    }
  });
});
