"use client";

import { createContext, useContext } from "react";

/**
 * BC-17.4 — the ids of the fields a property search currently matches
 * (inspectorFieldIndex ids), or null when nobody is searching. A section
 * uses it to reveal matching controls that sit behind a disclosure (a
 * logical field inside "Logical sides") — temporarily: the viewer's
 * remembered disclosure preference is never written by a search.
 */
export const InspectorSearchContext = createContext<ReadonlySet<string> | null>(
  null,
);

export function useInspectorSearchMatches(): ReadonlySet<string> | null {
  return useContext(InspectorSearchContext);
}
