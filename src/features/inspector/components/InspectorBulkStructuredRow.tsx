"use client";

import { useState, type ReactNode } from "react";
import { InspectorPropertyRow } from "@/features/inspector/components/InspectorPropertyRow";

const TEXT_BUTTON =
  "flex h-7 items-center gap-1 rounded-md border border-zinc-200 px-2 text-left text-xs text-fg-primary transition-colors duration-150 hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-800 dark:hover:bg-zinc-800";

interface InspectorBulkStructuredRowProps {
  /** Row label, e.g. "Column tracks". */
  label: string;
  help: string;
  /** Every selected element holds the same authored value: the editor edits it for all directly. */
  shared: boolean;
  /** Identifies the selection; the opened replace editor closes when it changes. */
  selectionKey: string;
  /** What differs, shown while Mixed (e.g. "The grids have different column tracks."). */
  mixedSummary: string;
  /** The explicit action that opens the replace editor (e.g. "Set the same column tracks on every grid…"). */
  replaceLabel: string;
  /** What the first change in the replace editor does to every element. */
  replaceNote: string;
  /** Whether any selected element authors the value (the row's Set state while shared). */
  authored?: boolean;
  /** Reset control for the shared state. */
  reset?: ReactNode;
  /** Shown instead of the editor (e.g. a subgrid axis owns the tracks); nothing is editable. */
  unavailable?: string;
  /** The bare editor (no row): the shared value, or (Mixed, after the explicit action) the seed. */
  children: ReactNode;
}

/**
 * BC-17.7.C.1.1 (C1-QA-02) — a structured layout value (a track list,
 * implicit track sizes, named areas) on a multi-selection. While every
 * element holds the same authored value, the editor edits it for all (a
 * per-field patch: everything else on each element is kept). While the
 * values differ the row says Mixed and edits nothing until the user picks
 * the explicit replace action, which opens the editor seeded with the
 * first selected element's value and states that the first change replaces
 * that value on every element — the primary's record is never copied
 * silently. Each change is one validated, undoable bulk patch.
 */
export function InspectorBulkStructuredRow({ label, help, shared, selectionKey, mixedSummary, replaceLabel, replaceNote, authored = false, reset, unavailable, children }: InspectorBulkStructuredRowProps) {
  const [opened, setOpened] = useState(false);
  // Inspector staleness rule: the open state belongs to one selection; reset it when the selection changes.
  const [seenKey, setSeenKey] = useState(selectionKey);
  if (seenKey !== selectionKey) {
    setSeenKey(selectionKey);
    setOpened(false);
  }

  if (unavailable)
    return (
      <InspectorPropertyRow label={label} variant="stack" state={shared ? "unset" : "mixed"} help={help}>
        <p className="text-[11px] text-fg-secondary">{unavailable}</p>
      </InspectorPropertyRow>
    );
  if (shared)
    return (
      <InspectorPropertyRow label={label} variant="stack" state={authored ? "set" : "unset"} reset={reset} help={help}>
        {children}
      </InspectorPropertyRow>
    );
  return (
    <InspectorPropertyRow label={label} variant="stack" state="mixed" help={help}>
      <div className="flex w-full min-w-0 flex-col gap-1">
        <p className="text-[11px] text-fg-secondary">
          <span className="font-medium text-fg-primary">Mixed.</span> {mixedSummary}
        </p>
        {opened ? (
          <>
            <p role="note" className="text-[11px] text-fg-secondary">
              {replaceNote}
            </p>
            {children}
            <button type="button" onClick={() => setOpened(false)} className={TEXT_BUTTON}>
              Cancel
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setOpened(true)} className={TEXT_BUTTON}>
            {replaceLabel}
          </button>
        )}
      </div>
    </InspectorPropertyRow>
  );
}
