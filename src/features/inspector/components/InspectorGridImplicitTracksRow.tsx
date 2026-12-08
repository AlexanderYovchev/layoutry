"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { InspectorGridTrackSizeField } from "@/features/inspector/components/InspectorGridTrackSizeField";
import { InspectorPropertyRow } from "@/features/inspector/components/InspectorPropertyRow";
import { InspectorResetButton } from "@/features/inspector/components/InspectorResetButton";
import { MAX_AUTO_TRACKS, type TrackSize } from "@/features/editor/types/gridTracks";

const TEXT_BUTTON =
  "flex h-7 items-center gap-1 rounded-md border border-zinc-200 px-2 text-left text-xs text-fg-primary transition-colors duration-150 hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-800 dark:hover:bg-zinc-800";
const ICON_BUTTON =
  "flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-zinc-800";

/** `list` with the entry at `from` moved to `to` (indices inside the list). */
function moved(list: readonly TrackSize[], from: number, to: number): TrackSize[] {
  const next = [...list];
  const [entry] = next.splice(from, 1);
  next.splice(to, 0, entry);
  return next;
}

interface InspectorGridImplicitTracksListProps {
  /** "Auto rows" or "Auto columns" (names each size's controls). */
  label: string;
  sizes: readonly TrackSize[] | undefined;
  onChange: (sizes: TrackSize[] | undefined) => void;
}

/** The editable list itself (no row): each size, move up/down, remove, and Add. */
export function InspectorGridImplicitTracksList({ label, sizes, onChange }: InspectorGridImplicitTracksListProps) {
  const list = sizes ?? [];
  const lower = label.toLowerCase();
  return (
    <div className="flex w-full min-w-0 flex-col gap-1">
      {list.map((size, index) => (
        <div key={index} className="flex min-w-0 items-start gap-1">
          <div className="min-w-0 flex-1">
            <InspectorGridTrackSizeField label={`${label} ${index + 1}`} value={size} onChange={(next) => onChange(list.map((current, at) => (at === index ? next : current)))} />
          </div>
          <div className="flex shrink-0 flex-col">
            <button type="button" aria-label={`Move ${lower} ${index + 1} up`} disabled={index === 0} onClick={() => onChange(moved(list, index, index - 1))} className={ICON_BUTTON}>
              <ArrowUp aria-hidden="true" className="size-3.5" />
            </button>
            <button
              type="button"
              aria-label={`Move ${lower} ${index + 1} down`}
              disabled={index === list.length - 1}
              onClick={() => onChange(moved(list, index, index + 1))}
              className={ICON_BUTTON}
            >
              <ArrowDown aria-hidden="true" className="size-3.5" />
            </button>
          </div>
          <button
            type="button"
            aria-label={`Remove ${lower} ${index + 1}`}
            onClick={() => onChange(list.length > 1 ? list.filter((_, at) => at !== index) : undefined)}
            className={ICON_BUTTON}
          >
            <Trash2 aria-hidden="true" className="size-3.5" />
          </button>
        </div>
      ))}
      <button type="button" disabled={list.length >= MAX_AUTO_TRACKS} onClick={() => onChange([...list, { kind: "keyword", keyword: "auto" }])} className={TEXT_BUTTON}>
        <Plus aria-hidden="true" className="size-3" /> Add {lower} size
      </button>
    </div>
  );
}

interface InspectorGridImplicitTracksRowProps {
  /** "Auto rows" or "Auto columns". */
  label: string;
  sizes: readonly TrackSize[] | undefined;
  /** The next sizes (undefined: none — the browser's default auto). */
  onChange: (sizes: TrackSize[] | undefined) => void;
  /** Overrides the default help text (the bulk row explains what it writes). */
  help?: string;
}

/**
 * BC-17.7.C — grid-auto-rows / grid-auto-columns: the sizes of tracks the
 * browser adds outside the explicit grid. Several sizes repeat in order,
 * so their ORDER matters: C.1.1 (C1-QA-03) adds move up/down, so every
 * entry of the up-to-4 list is authorable, editable, reorderable and
 * removable. Every size form is offered (no repeat() here); a minmax()
 * minimum is never fr. Used by the single-container controls and by the
 * bulk Content Layout section.
 */
export function InspectorGridImplicitTracksRow({ label, sizes, onChange, help }: InspectorGridImplicitTracksRowProps) {
  const lower = label.toLowerCase();
  return (
    <InspectorPropertyRow
      label={label}
      variant="stack"
      state={sizes ? "set" : "unset"}
      reset={<InspectorResetButton onReset={() => onChange(undefined)} disabled={!sizes} label={`Reset ${lower}`} />}
      help={help ?? "The size of tracks the browser adds when items are placed outside the explicit grid. Several sizes repeat in order."}
    >
      <InspectorGridImplicitTracksList label={label} sizes={sizes} onChange={onChange} />
    </InspectorPropertyRow>
  );
}
