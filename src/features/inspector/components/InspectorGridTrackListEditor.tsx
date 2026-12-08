"use client";

import { ChevronDown, ChevronUp, Copy, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { trackListCss } from "@/features/canvas/utils/gridTrackCss";
import { inspectorFieldClassName } from "@/features/inspector/components/inspectorFieldClassName";
import { InspectorGridTrackSizeField } from "@/features/inspector/components/InspectorGridTrackSizeField";
import { trackListSchema } from "@/features/editor/schemas/extendedStylingSchemas";
import {
  duplicateTrackEntry,
  FLEXIBLE_TRACK,
  insertTrackEntry,
  moveTrackEntry,
  newTrackEntry,
  removeTrackEntry,
  replaceTrackEntry,
} from "@/features/editor/utils/gridTemplateEditing";
import {
  MAX_REPEAT_COUNT,
  MAX_REPEAT_TRACKS,
  MAX_TRACK_LIST_ENTRIES,
  type TrackList,
  type TrackListEntry,
  type TrackSize,
} from "@/features/editor/types/gridTracks";

const ICON_BUTTON =
  "flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-zinc-400 transition-colors duration-150 hover:bg-zinc-100 hover:text-zinc-600 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500 disabled:pointer-events-none disabled:opacity-30 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-300";
const TEXT_BUTTON =
  "flex h-6 items-center gap-1 rounded-md border border-zinc-200 px-2 text-[11px] text-fg-primary transition-colors duration-150 hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-800 dark:hover:bg-zinc-800";

const REPEAT_COUNTS: readonly string[] = [
  ...Array.from({ length: MAX_REPEAT_COUNT }, (_, index) => String(index + 1)),
  "auto-fill",
  "auto-fit",
];

/** CSS <fixed-size>: a length or min() (BC-17.7.D), or minmax() with one of those on a side. */
function isFixedSize(size: TrackSize): boolean {
  const fixed = (kind: string) => kind === "length" || kind === "min";
  return fixed(size.kind) || (size.kind === "minmax" && (fixed(size.min.kind) || fixed(size.max.kind)));
}

interface InspectorGridTrackListEditorProps {
  /** "Column" or "Row" — names every control ("Column track 2 size", …). */
  axis: "Column" | "Row";
  list: TrackList;
  /** Called only with a list that passed QA-04 validation. */
  onCommit: (list: TrackList) => void;
}

/**
 * BC-17.7.C — the typed track list of one axis (QA-04). Entries are single
 * tracks or repeat() groups (a count of 1–12, or auto-fill / auto-fit);
 * each can be inserted, removed, duplicated and reordered. Every edit
 * builds the complete next list and validates it with the SAME schema a
 * saved file must satisfy; an invalid list is never written — the editor
 * shows why and keeps the stored list (the store validates again).
 * Rendered with a key per node and axis, so its error never leaks to
 * another selection.
 */
/** BC-17.7.D: a track whose minimum is min(…, 100%) (or 100% itself): it never exceeds the container. */
function capsAtContainer(size: TrackSize): boolean {
  const capped = (breadth: { kind: string; lengths?: readonly { value: number; unit: string }[]; length?: { value: number; unit: string } }) =>
    (breadth.kind === "min" && (breadth.lengths ?? []).some((entry) => entry.unit === "%" && entry.value <= 100)) ||
    (breadth.kind === "length" && breadth.length?.unit === "%" && breadth.length.value <= 100);
  if (size.kind === "minmax") return capped(size.min);
  return capped(size);
}

export function InspectorGridTrackListEditor({ axis, list, onCommit }: InspectorGridTrackListEditorProps) {
  const [error, setError] = useState<string | null>(null);

  function commit(next: TrackList) {
    const result = trackListSchema.safeParse(next);
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? "That track list isn't valid.");
      return;
    }
    setError(null);
    onCommit(next);
  }

  const replace = (index: number, entry: TrackListEntry) => commit(replaceTrackEntry(list, index, entry));
  const autoRepeat = list.find((entry): entry is Extract<TrackListEntry, { kind: "repeat" }> => entry.kind === "repeat" && typeof entry.count !== "number");
  const hasAutoRepeat = autoRepeat !== undefined;

  return (
    <div className="flex min-w-0 flex-col gap-1.5" role="group" aria-label={`${axis} tracks`}>
      <ol className="flex min-w-0 flex-col gap-1.5">
        {list.map((entry, index) => {
          const name = `${axis} ${entry.kind === "repeat" ? "repeat" : "track"} ${index + 1}`;
          return (
            <li key={entry.id} className="flex min-w-0 flex-col gap-1 rounded-md border border-zinc-200 p-1.5 dark:border-zinc-800">
              <div className="flex min-w-0 items-center gap-1">
                <select
                  aria-label={`${name} type`}
                  value={entry.kind}
                  onChange={(event) => {
                    if (event.target.value === "repeat" && entry.kind === "track")
                      replace(index, { id: entry.id, kind: "repeat", count: 2, tracks: [entry.size] });
                    if (event.target.value === "track" && entry.kind === "repeat")
                      replace(index, { id: entry.id, kind: "track", size: entry.tracks[0] ?? FLEXIBLE_TRACK });
                  }}
                  className={cn(inspectorFieldClassName, "min-w-0 flex-1 px-1 text-[11px]")}
                >
                  <option value="track">Track</option>
                  <option value="repeat">Repeat</option>
                </select>
                <button type="button" aria-label={`Move ${name} up`} disabled={index === 0} onClick={() => commit(moveTrackEntry(list, index, index - 1))} className={ICON_BUTTON}>
                  <ChevronUp aria-hidden="true" className="size-3.5" />
                </button>
                <button type="button" aria-label={`Move ${name} down`} disabled={index === list.length - 1} onClick={() => commit(moveTrackEntry(list, index, index + 1))} className={ICON_BUTTON}>
                  <ChevronDown aria-hidden="true" className="size-3.5" />
                </button>
                <button type="button" aria-label={`Duplicate ${name}`} disabled={list.length >= MAX_TRACK_LIST_ENTRIES} onClick={() => commit(duplicateTrackEntry(list, index))} className={ICON_BUTTON}>
                  <Copy aria-hidden="true" className="size-3.5" />
                </button>
                <button type="button" aria-label={`Remove ${name}`} disabled={list.length <= 1} onClick={() => commit(removeTrackEntry(list, index))} className={ICON_BUTTON}>
                  <Trash2 aria-hidden="true" className="size-3.5" />
                </button>
              </div>
              {entry.kind === "track" ? (
                <InspectorGridTrackSizeField label={name} value={entry.size} fixedOnly={hasAutoRepeat} onChange={(size) => replace(index, { ...entry, size })} />
              ) : (
                <div className="flex min-w-0 flex-col gap-1">
                  <label className="flex min-w-0 items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                    Count
                    <select
                      aria-label={`${name} count`}
                      value={String(entry.count)}
                      onChange={(event) => {
                        const value = event.target.value;
                        const count = value === "auto-fill" || value === "auto-fit" ? value : Number(value);
                        replace(index, { ...entry, count });
                      }}
                      className={cn(inspectorFieldClassName, "w-24 px-1 text-[11px]")}
                    >
                      {REPEAT_COUNTS.map((count) => (
                        <option key={count} value={count}>
                          {count === "auto-fill" ? "Auto-fill" : count === "auto-fit" ? "Auto-fit" : count}
                        </option>
                      ))}
                    </select>
                  </label>
                  {entry.tracks.map((size, at) => (
                    <div key={at} className="flex min-w-0 items-start gap-1 border-l border-zinc-200 pl-1.5 dark:border-zinc-800">
                      <div className="min-w-0 flex-1">
                        <InspectorGridTrackSizeField
                          label={`${name}, track ${at + 1}`}
                          value={size}
                          // BC-17.7.C.1 (C-QA-03): with an auto-fill/auto-fit repeat anywhere in the list, EVERY track must be a fixed size (CSS <auto-track-list>), not only the repeated ones.
                          fixedOnly={hasAutoRepeat || typeof entry.count !== "number"}
                          onChange={(next) => replace(index, { ...entry, tracks: entry.tracks.map((current, i) => (i === at ? next : current)) })}
                        />
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove track ${at + 1} from ${name}`}
                        disabled={entry.tracks.length <= 1}
                        onClick={() => replace(index, { ...entry, tracks: entry.tracks.filter((_, i) => i !== at) })}
                        className={ICON_BUTTON}
                      >
                        <Trash2 aria-hidden="true" className="size-3.5" />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    disabled={entry.tracks.length >= MAX_REPEAT_TRACKS}
                    onClick={() =>
                      replace(index, {
                        ...entry,
                        tracks: [...entry.tracks, typeof entry.count === "number" && !hasAutoRepeat ? FLEXIBLE_TRACK : { kind: "length", length: { value: 100, unit: "px" } }],
                      })
                    }
                    className={TEXT_BUTTON}
                  >
                    <Plus aria-hidden="true" className="size-3" /> Add track to {name}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <button
        type="button"
        disabled={list.length >= MAX_TRACK_LIST_ENTRIES}
        onClick={() => commit(insertTrackEntry(list, list.length, newTrackEntry(hasAutoRepeat ? { kind: "length", length: { value: 100, unit: "px" } } : FLEXIBLE_TRACK)))}
        className={TEXT_BUTTON}
      >
        <Plus aria-hidden="true" className="size-3" /> Add {axis.toLowerCase()} track
      </button>
      {error && (
        <p role="alert" className="px-0.5 text-[11px] text-red-600 dark:text-red-400">
          Not applied: {error}.
        </p>
      )}
      {/* BC-17.7.C.1 (C-QA-04): an auto-repeat always keeps one repetition, so its fixed minimum can be wider than a narrow container.
          BC-17.7.D: a min(…, 100%) minimum is capped at the container, so the tracks never overflow (a child's own content still can). */}
      {autoRepeat && (
        <p className="px-0.5 text-[11px] text-fg-secondary">
          {autoRepeat.tracks.every(capsAtContainer) ? (
            <>
              Each {trackListCss([autoRepeat])} track is capped at the container&apos;s width, so in a narrow container the grid keeps one container-wide track instead of
              overflowing. (Content wider than its track can still overflow the track.)
            </>
          ) : (
            <>
              The browser always keeps at least one {trackListCss([autoRepeat])} track{autoRepeat.tracks.length > 1 ? " group" : ""}: in a container narrower than its minimum (plus the
              other tracks and gaps), the grid overflows the container. For narrow containers, lower the minimum, or use Smaller of (min) with 100% so the track never exceeds the
              container.
            </>
          )}
        </p>
      )}
      {hasAutoRepeat && !list.every((entry) => (entry.kind === "track" ? isFixedSize(entry.size) : entry.tracks.every(isFixedSize))) && (
        <p className="px-0.5 text-[11px] text-fg-secondary">With auto-fill or auto-fit, every track needs a fixed size.</p>
      )}
      <code className="block truncate px-0.5 text-[10px] text-fg-secondary" title={trackListCss(list)}>
        {trackListCss(list)}
      </code>
    </div>
  );
}
