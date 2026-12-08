import { EMPTY_AREA_CELL, type GridAreas, type TrackList, type TrackListEntry, type TrackSize } from "@/features/editor/types/gridTracks";
import type { GridContainerSettings, GridTrackPreset } from "@/features/editor/types/flowLayout";

/*
 * BC-17.7.C — pure editing operations on a Grid container's typed tracks
 * and named areas. Each returns a NEW value (inputs are never mutated);
 * the Inspector validates the result (QA-04) and writes it with ONE store
 * call, so every edit — including a preset — is atomic and one Undo step.
 */

/** A short id, unique within its own track list (ids never print and never affect comparison). */
export function generateTrackEntryId(): string {
  const suffix =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `track-${suffix}`;
}

/** The track the legacy presets print: minmax(0, 1fr) (content can shrink below its min-content, so it never escapes). */
export const FLEXIBLE_TRACK: TrackSize = {
  kind: "minmax",
  min: { kind: "length", length: { value: 0, unit: "px" } },
  max: { kind: "fr", fr: 1 },
};

/** A new single track, as "Add track" inserts it. */
export function newTrackEntry(size: TrackSize = FLEXIBLE_TRACK): TrackListEntry {
  return { id: generateTrackEntryId(), kind: "track", size };
}

/** The preset count as an equivalent typed list, `repeat(n, minmax(0, 1fr))` — what "Customize tracks" starts from, so nothing moves. */
export function presetAsTrackList(count: GridTrackPreset): TrackList {
  return [{ id: generateTrackEntryId(), kind: "repeat", count, tracks: [FLEXIBLE_TRACK] }];
}

export function insertTrackEntry(list: TrackList, index: number, entry: TrackListEntry): TrackList {
  const at = Math.max(0, Math.min(index, list.length));
  return [...list.slice(0, at), entry, ...list.slice(at)];
}

export function replaceTrackEntry(list: TrackList, index: number, entry: TrackListEntry): TrackList {
  return list.map((current, at) => (at === index ? entry : current));
}

export function removeTrackEntry(list: TrackList, index: number): TrackList {
  return list.filter((_, at) => at !== index);
}

/** A copy right after the original, with a fresh id. */
export function duplicateTrackEntry(list: TrackList, index: number): TrackList {
  const entry = list[index];
  if (!entry) return list;
  return insertTrackEntry(list, index + 1, { ...entry, id: generateTrackEntryId() });
}

export function moveTrackEntry(list: TrackList, from: number, to: number): TrackList {
  if (from === to || from < 0 || from >= list.length || to < 0 || to >= list.length) return list;
  const next = [...list];
  const [entry] = next.splice(from, 1);
  next.splice(to, 0, entry);
  return next;
}

// --- Areas -----------------------------------------------------------------

/** Every area name, in first-appearance order (row by row). */
export function gridAreaNames(areas: GridAreas | undefined): string[] {
  const names: string[] = [];
  for (const row of areas ?? []) for (const cell of row) if (cell !== EMPTY_AREA_CELL && !names.includes(cell)) names.push(cell);
  return names;
}

export function emptyAreaMatrix(rows: number, columns: number): GridAreas {
  return Array.from({ length: rows }, () => Array.from({ length: columns }, () => EMPTY_AREA_CELL));
}

export function setAreaCell(areas: GridAreas, row: number, column: number, name: string): GridAreas {
  return areas.map((cells, r) => (r === row ? cells.map((cell, c) => (c === column ? name : cell)) : cells));
}

export function renameGridArea(areas: GridAreas, from: string, to: string): GridAreas {
  return areas.map((cells) => cells.map((cell) => (cell === from ? to : cell)));
}

/** Empties every cell of the area (the matrix keeps its shape). */
export function removeGridArea(areas: GridAreas, name: string): GridAreas {
  return renameGridArea(areas, name, EMPTY_AREA_CELL);
}

export function addAreaRow(areas: GridAreas): GridAreas {
  const width = areas[0]?.length ?? 1;
  return [...areas, Array.from({ length: width }, () => EMPTY_AREA_CELL)];
}

export function addAreaColumn(areas: GridAreas): GridAreas {
  return areas.map((cells) => [...cells, EMPTY_AREA_CELL]);
}

export function removeAreaRow(areas: GridAreas, row: number): GridAreas {
  return areas.filter((_, r) => r !== row);
}

export function removeAreaColumn(areas: GridAreas, column: number): GridAreas {
  return areas.map((cells) => cells.filter((_, c) => c !== column));
}

// --- Presets -----------------------------------------------------------------

export type GridLayoutPresetId = "equal-2" | "equal-3" | "equal-4" | "sidebar" | "holy-grail" | "auto-fill-cards";

export const GRID_LAYOUT_PRESETS: readonly { id: GridLayoutPresetId; label: string; description: string }[] = [
  { id: "equal-2", label: "2 equal columns", description: "repeat(2, minmax(0, 1fr))" },
  { id: "equal-3", label: "3 equal columns", description: "repeat(3, minmax(0, 1fr))" },
  { id: "equal-4", label: "4 equal columns", description: "repeat(4, minmax(0, 1fr))" },
  { id: "sidebar", label: "Sidebar", description: "240px sidebar + flexible content" },
  { id: "holy-grail", label: "Holy grail", description: "header, navigation, main, aside and footer areas" },
  // BC-17.7.D (OD-C1-1 Option B, format 4.5): min(160px, 100%) — at least 160px per card, but never wider than the
  // container, so a container narrower than 160px gets one container-wide track instead of overflowing.
  // Applying the preset writes this form; existing tracks are never converted.
  { id: "auto-fill-cards", label: "Responsive cards", description: "repeat(auto-fill, minmax(min(160px, 100%), 1fr)) — 160px per card, one container-wide card when narrower" },
];

const length = (value: number): TrackSize => ({ kind: "length", length: { value, unit: "px" } });
const track = (size: TrackSize): TrackListEntry => newTrackEntry(size);

/**
 * A preset replaces the container's TRACK STRUCTURE — the column/row
 * templates, the named areas and any subgrid axis — and keeps everything
 * else (gaps, alignment, auto-flow, implicit tracks). It is one explicit
 * write: one Undo step restores the previous structure exactly.
 */
export function applyGridPreset(grid: GridContainerSettings, preset: GridLayoutPresetId): GridContainerSettings {
  const next: GridContainerSettings = { ...grid };
  delete next.template;
  delete next.areas;
  delete next.subgrid;
  switch (preset) {
    case "equal-2":
      return { ...next, columns: 2 };
    case "equal-3":
      return { ...next, columns: 3 };
    case "equal-4":
      return { ...next, columns: 4 };
    case "sidebar":
      return { ...next, template: { columns: [track(length(240)), track(FLEXIBLE_TRACK)] } };
    case "holy-grail":
      return {
        ...next,
        template: {
          columns: [track(length(200)), track(FLEXIBLE_TRACK), track(length(200))],
          rows: [track({ kind: "keyword", keyword: "auto" }), track(FLEXIBLE_TRACK), track({ kind: "keyword", keyword: "auto" })],
        },
        areas: [
          ["header", "header", "header"],
          ["nav", "main", "aside"],
          ["footer", "footer", "footer"],
        ],
      };
    case "auto-fill-cards":
      return {
        ...next,
        template: {
          columns: [
            {
              id: generateTrackEntryId(),
              kind: "repeat",
              count: "auto-fill",
              tracks: [
                {
                  kind: "minmax",
                  min: { kind: "min", lengths: [{ value: 160, unit: "px" }, { value: 100, unit: "%" }] },
                  max: { kind: "fr", fr: 1 },
                },
              ],
            },
          ],
        },
      };
  }
}
