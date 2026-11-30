"use client";

import { createContext, useContext } from "react";

/**
 * BC-17.4 — what an InspectorSection needs to know about the category or
 * property group it renders in. Outside any (the legacy demo content, and
 * isolated section tests), a section is a top-level h3 section as before.
 */
export interface InspectorCategoryContextValue {
  /** Sections inside a category or group are subsections: h4 headers. */
  nested: true;
  /**
   * A subsection whose label equals the category's own label is the
   * category's only content ("Spacing" in Spacing): it renders without a
   * second header, its actions in a small row, its CSS menu on the
   * category header (the same group).
   */
  mergedLabel?: string;
}

export const InspectorCategoryContext =
  createContext<InspectorCategoryContextValue | null>(null);

export function useInspectorCategoryContext(): InspectorCategoryContextValue | null {
  return useContext(InspectorCategoryContext);
}
