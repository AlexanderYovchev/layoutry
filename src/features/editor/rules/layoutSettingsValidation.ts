import {
  flexChildSchema,
  flexContainerSettingsSchema,
  gridChildSchema,
  gridContainerSettingsSchema,
} from "@/features/editor/schemas/editorDocumentSchema";

/*
 * BC-17.7.C (QA-04) — the store's gate for Flexbox/Grid writes. Every
 * container or item record is validated with the same schema a saved file
 * must satisfy (track grammar and limits, fr only as a maximum, the
 * auto-repeat rules, rectangular areas, one placement owner per edge,
 * subgrid vs template) BEFORE anything is written: an invalid write is
 * refused whole with a notice — no partial mutation, no history entry —
 * so an invalid value can never reach serialization or a saved file.
 */

export type LayoutSettingsKind =
  | "flexContainer"
  | "gridContainer"
  | "flexChild"
  | "gridChild";

const SCHEMAS = {
  flexContainer: flexContainerSettingsSchema,
  gridContainer: gridContainerSettingsSchema,
  flexChild: flexChildSchema,
  gridChild: gridChildSchema,
} as const;

const LABELS: Record<LayoutSettingsKind, string> = {
  flexContainer: "Flex layout",
  gridContainer: "Grid layout",
  flexChild: "Flex item",
  gridChild: "Grid item",
};

/** null when `value` may be written (undefined = remove the record); otherwise the notice to show. */
export function layoutSettingsRefusal(
  kind: LayoutSettingsKind,
  value: unknown,
): string | null {
  if (value === undefined) return null;
  const result = SCHEMAS[kind].safeParse(value);
  if (result.success) return null;
  const issue = result.error.issues[0];
  const detail = issue ? `: ${issue.message}` : "";
  return `That ${LABELS[kind]} setting isn't valid${detail}. Nothing changed.`;
}

/** The section keys of setElementsSettings that carry one of these records. */
export function isLayoutSettingsKind(key: string): key is LayoutSettingsKind {
  return Object.hasOwn(SCHEMAS, key);
}
