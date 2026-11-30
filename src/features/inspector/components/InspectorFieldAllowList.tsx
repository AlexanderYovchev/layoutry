"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { StyleRuleGroupKey } from "@/features/editor/types/styleRules";

/**
 * BC-17.6 — the per-field allow-lists of the edited pseudo-element target
 * (Report 1 §10.3, from the registry: e.g. ::placeholder takes only font,
 * colour, letter spacing and decoration from Typography). A section asks
 * whether a field is allowed and simply doesn't render the others, so the
 * Inspector never offers a control the store would refuse. Element styling
 * provides nothing (every field allowed).
 */
export type InspectorFieldAllowList = Partial<
  Record<StyleRuleGroupKey, readonly string[]>
>;

const FieldAllowListContext = createContext<InspectorFieldAllowList | null>(
  null,
);

export function InspectorFieldAllowListProvider({
  fields,
  children,
}: {
  fields: InspectorFieldAllowList | undefined;
  children: ReactNode;
}) {
  return (
    <FieldAllowListContext.Provider value={fields ?? null}>
      {children}
    </FieldAllowListContext.Provider>
  );
}

/** Whether a field of `group` may be shown for the edited target. */
export function useFieldAllowed(
  group: StyleRuleGroupKey,
): (field: string) => boolean {
  const fields = useContext(FieldAllowListContext)?.[group];
  return (field) => fields === undefined || fields.includes(field);
}
