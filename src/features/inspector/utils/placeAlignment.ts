import type { AlignContent, GridItemAlignment, JustifyContent } from "@/features/editor/types/flowLayout";

/*
 * BC-17.7.C.1 (C-QA-06) — the combined "place" controls of the approved
 * authoring contract (BC-17.7.A.1 matrix §2): Place items, Place content and
 * Place self each write BOTH longhands (justify-* and align-*) in one
 * write. Nothing new is stored: the record keeps the two longhand fields,
 * the compiler prints longhands, and the longhand rows, resets, search and
 * the CSS clipboard are unchanged. A place control shows a value only
 * while both longhands agree; otherwise none of its options is active and
 * the longhand rows below say what each one is.
 *
 * Context-aware applicability: justify-items / justify-self do nothing in
 * a Flex container (CSS Box Alignment §6), so Place items and Place self
 * are Grid only; Place content applies to Grid, and to Flex only while
 * the container wraps (align-content needs several lines).
 */

export const PLACE_ITEMS_OPTIONS = ["Default", "Start", "Center", "End", "Stretch"] as const;
const ITEM_VALUE: Readonly<Record<string, GridItemAlignment | undefined>> = { Default: undefined, Start: "start", Center: "center", End: "end", Stretch: "stretch" };
const ITEM_LABEL: Readonly<Record<GridItemAlignment, string>> = { start: "Start", center: "Center", end: "End", stretch: "Stretch" };

/** The two longhands' shared option, or "" when they differ. `undefined` (unset) is "Default". */
export function placeItemsOption(justify: GridItemAlignment | "auto" | undefined, align: GridItemAlignment | "auto" | undefined): string {
  const j = justify === "auto" ? undefined : justify;
  const a = align === "auto" ? undefined : align;
  if (j !== a) return "";
  return j === undefined ? "Default" : ITEM_LABEL[j];
}

/** The value both longhands get for a Place items / Place self option (undefined: remove both). Null for an unknown option. */
export function placeItemsValue(option: string): { value: GridItemAlignment | undefined } | null {
  return Object.hasOwn(ITEM_VALUE, option) ? { value: ITEM_VALUE[option] } : null;
}

/** Place content: the values both justify-content and align-content accept. */
export const GRID_PLACE_CONTENT_OPTIONS = ["Default", "Start", "Center", "End", "Space between", "Space around"] as const;
export const FLEX_PLACE_CONTENT_OPTIONS = ["Start", "Center", "End", "Space between", "Space around"] as const;
type SharedContent = Extract<JustifyContent, AlignContent>;
const CONTENT_VALUE: Readonly<Record<string, SharedContent | undefined>> = {
  Default: undefined,
  Start: "start",
  Center: "center",
  End: "end",
  "Space between": "space-between",
  "Space around": "space-around",
};
const CONTENT_LABEL: Readonly<Record<SharedContent, string>> = {
  start: "Start",
  center: "Center",
  end: "End",
  "space-between": "Space between",
  "space-around": "Space around",
};

function isSharedContent(value: JustifyContent | AlignContent): value is SharedContent {
  return Object.hasOwn(CONTENT_LABEL, value);
}

/** The shared Place content option of two longhands, or "" when they differ or the value isn't one both accept. */
export function placeContentOption(justify: JustifyContent | undefined, align: AlignContent | undefined): string {
  if (justify === undefined && align === undefined) return "Default";
  if (justify === undefined || align === undefined || justify !== align || !isSharedContent(justify)) return "";
  return CONTENT_LABEL[justify];
}

export function placeContentValue(option: string): { value: SharedContent | undefined } | null {
  return Object.hasOwn(CONTENT_VALUE, option) ? { value: CONTENT_VALUE[option] } : null;
}

/** Shared effective keywords (normalized computed values) → the place option they show, or "". */
export function placeOptionOfEffective(justify: string | undefined, align: string | undefined, kind: "items" | "content"): string {
  if (justify === undefined || justify !== align) return "";
  const labels: Readonly<Record<string, string>> = kind === "items" ? ITEM_LABEL : CONTENT_LABEL;
  return labels[justify] ?? "";
}
