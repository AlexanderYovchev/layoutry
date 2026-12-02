import { updateNodesByIds } from "@/features/editor/commands/bulkCommands";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  MAX_FONT_FEATURES,
  MAX_FONT_VARIATIONS,
  type FontFeatureSetting,
  type FontFeatureTag,
  type FontVariantLigatures,
  type FontVariantNumeric,
  type FontVariationSetting,
  type TextEmphasis,
} from "@/features/editor/types/typographyExtensions";
import {
  getTypographySettings,
  withTypographyField,
  type TypographySettings,
} from "@/features/editor/types/typography";
import { isStructurallyEqual } from "@/features/editor/utils/isStructurallyEqual";

/**
 * BC-17.7.B — edits ONE part of a structured typography value on every
 * target, merged into each element's own value (a multi-selection edit of
 * the emphasis colour keeps each element's emphasis shape; toggling one
 * OpenType feature keeps every other feature of each element). The font
 * features and the variable-font axes are separate values (QA-05): a part
 * edit of one never touches the other. A value left empty is removed
 * (unset), never stored empty — the schemas refuse empty objects/lists.
 */
export type TypographyPart =
  | { field: "textEmphasis"; patch: Partial<TextEmphasis> }
  | { field: "fontVariantNumeric"; patch: Partial<FontVariantNumeric> }
  | {
      field: "fontVariantLigatures";
      patch: Partial<Record<LigatureFlag, boolean>>;
    }
  | {
      field: "fontFeatureSettings";
      tag: FontFeatureTag;
      value: number | undefined;
    }
  | { field: "fontVariationSettings"; axis: string; value: number | undefined };

export type LigatureFlag =
  "common" | "discretionary" | "historical" | "contextual";

function withoutUndefined<T extends object>(value: T): T | undefined {
  const next = { ...value };
  for (const key of Object.keys(next))
    if (Reflect.get(next, key) === undefined) Reflect.deleteProperty(next, key);
  return Object.keys(next).length > 0 ? next : undefined;
}

function nextLigatures(
  current: FontVariantLigatures | undefined,
  patch: Partial<Record<LigatureFlag, boolean>>,
): FontVariantLigatures | undefined {
  const flags = current && !("keyword" in current) ? current : {};
  return withoutUndefined({ ...flags, ...patch });
}

function nextFeatures(
  current: FontFeatureSetting[] | undefined,
  tag: FontFeatureTag,
  value: number | undefined,
): FontFeatureSetting[] | undefined {
  const list = (current ?? []).filter((entry) => entry.tag !== tag);
  const index = (current ?? []).findIndex((entry) => entry.tag === tag);
  if (value !== undefined) {
    const entry: FontFeatureSetting = { tag, value };
    if (index >= 0) list.splice(index, 0, entry);
    else if (list.length < MAX_FONT_FEATURES) list.push(entry);
    else return current;
  }
  return list.length > 0 ? list : undefined;
}

function nextVariations(
  current: FontVariationSetting[] | undefined,
  axis: string,
  value: number | undefined,
): FontVariationSetting[] | undefined {
  const list = (current ?? []).filter((entry) => entry.axis !== axis);
  const index = (current ?? []).findIndex((entry) => entry.axis === axis);
  if (value !== undefined) {
    const entry: FontVariationSetting = { axis, value };
    if (index >= 0) list.splice(index, 0, entry);
    else if (list.length < MAX_FONT_VARIATIONS) list.push(entry);
    else return current;
  }
  return list.length > 0 ? list : undefined;
}

function applyPart(
  typography: TypographySettings,
  part: TypographyPart,
): TypographySettings | undefined {
  switch (part.field) {
    case "textEmphasis":
      return withTypographyField(
        typography,
        "textEmphasis",
        withoutUndefined({ ...typography.textEmphasis, ...part.patch }),
      );
    case "fontVariantNumeric":
      return withTypographyField(
        typography,
        "fontVariantNumeric",
        withoutUndefined({ ...typography.fontVariantNumeric, ...part.patch }),
      );
    case "fontVariantLigatures":
      return withTypographyField(
        typography,
        "fontVariantLigatures",
        nextLigatures(typography.fontVariantLigatures, part.patch),
      );
    case "fontFeatureSettings":
      return withTypographyField(
        typography,
        "fontFeatureSettings",
        nextFeatures(typography.fontFeatureSettings, part.tag, part.value),
      );
    case "fontVariationSettings":
      return withTypographyField(
        typography,
        "fontVariationSettings",
        nextVariations(typography.fontVariationSettings, part.axis, part.value),
      );
  }
}

export function setElementsTypographyPart(
  root: EditorElementNode,
  ids: ReadonlySet<string>,
  part: TypographyPart,
): EditorElementNode {
  return updateNodesByIds(root, ids, (node) => {
    const current = getTypographySettings(node);
    const next = applyPart(current, part);
    if (isStructurallyEqual(next ?? {}, current)) return node;
    const updated: EditorElementNode = { ...node };
    if (next === undefined) delete updated.typography;
    else updated.typography = next;
    return updated;
  });
}
