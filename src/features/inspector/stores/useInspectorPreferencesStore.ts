"use client";

import { z } from "zod";
import { create } from "zustand";
import type { LogicalSection } from "@/features/editor/commands/logicalConversionCommands";
import {
  INSPECTOR_CATEGORIES,
  type InspectorCategoryId,
} from "@/features/inspector/types/inspectorCategories";

/**
 * BC-17.4 — per-viewer Inspector preferences: which styling categories are
 * expanded, and which "Logical sides" disclosures are open (P-2). Viewer
 * UI state only, exactly like the Snap preference and the panel widths:
 * never in the document, never in history, never exported, never marks
 * the project modified. Stored in localStorage with every access guarded
 * (private browsing or blocked storage simply means "not remembered"; in
 * the desktop app this is the app:// origin's storage, so it survives
 * restarts). A stored value that doesn't parse is ignored as a whole.
 *
 * Search-driven expansion is NOT stored here: InspectorStylingFrame
 * reveals matches on top of these preferences while a query is typed, and
 * clearing the query shows them unchanged.
 */

export const INSPECTOR_PREFERENCES_KEY = "layoutry.inspector.preferences";

const CATEGORY_IDS = [
  "layout",
  "size",
  "spacing",
  "typography",
  "fill",
  "borders",
  "effects",
  "shape",
  "transform",
  "motion",
  "counters",
  "advanced",
] as const satisfies readonly InspectorCategoryId[];

const preferencesSchema = z.object({
  version: z.literal(1),
  expanded: z.partialRecord(z.enum(CATEGORY_IDS), z.boolean()),
  logical: z.partialRecord(z.enum(["spacing", "size", "borders", "insets"]), z.boolean()),
});

type StoredPreferences = z.infer<typeof preferencesSchema>;

interface InspectorPreferencesState {
  expanded: Partial<Record<InspectorCategoryId, boolean>>;
  logical: Partial<Record<LogicalSection, boolean>>;
  hydrated: boolean;
  setCategoryExpanded: (id: InspectorCategoryId, expanded: boolean) => void;
  setLogicalOpen: (section: LogicalSection, open: boolean) => void;
  /** Applies the stored preferences once, after mount (the server render and the first client render use the defaults, so hydration matches). */
  hydrate: () => void;
}

export function readInspectorPreferences(): StoredPreferences | null {
  try {
    const raw = window.localStorage.getItem(INSPECTOR_PREFERENCES_KEY);
    if (raw === null) return null;
    const parsed = preferencesSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function writeInspectorPreferences(
  state: Pick<InspectorPreferencesState, "expanded" | "logical">,
): void {
  try {
    const value: StoredPreferences = {
      version: 1,
      expanded: state.expanded,
      logical: state.logical,
    };
    window.localStorage.setItem(
      INSPECTOR_PREFERENCES_KEY,
      JSON.stringify(value),
    );
  } catch {
    // Storage unavailable: the choice just isn't remembered.
  }
}

export const useInspectorPreferencesStore = create<InspectorPreferencesState>(
  (set, get) => ({
    expanded: {},
    logical: {},
    hydrated: false,
    setCategoryExpanded: (id, expanded) => {
      set((state) => ({ expanded: { ...state.expanded, [id]: expanded } }));
      writeInspectorPreferences(get());
    },
    setLogicalOpen: (section, open) => {
      set((state) => ({ logical: { ...state.logical, [section]: open } }));
      writeInspectorPreferences(get());
    },
    hydrate: () => {
      if (get().hydrated) return;
      const stored = readInspectorPreferences();
      set(
        stored
          ? {
              expanded: stored.expanded,
              logical: stored.logical,
              hydrated: true,
            }
          : { hydrated: true },
      );
    },
  }),
);

/** Whether a category is expanded for this viewer (their choice, else the category's default). */
export function isCategoryExpanded(
  expanded: Partial<Record<InspectorCategoryId, boolean>>,
  id: InspectorCategoryId,
): boolean {
  return (
    expanded[id] ??
    INSPECTOR_CATEGORIES.find((category) => category.id === id)
      ?.defaultExpanded ??
    true
  );
}
