"use client";

import { Minus, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { inspectorFieldClassName } from "@/features/inspector/components/inspectorFieldClassName";
import { gridAreasSchema } from "@/features/editor/schemas/extendedStylingSchemas";
import {
  addAreaColumn,
  addAreaRow,
  emptyAreaMatrix,
  gridAreaNames,
  removeAreaColumn,
  removeAreaRow,
  removeGridArea,
  renameGridArea,
  setAreaCell,
} from "@/features/editor/utils/gridTemplateEditing";
import { EMPTY_AREA_CELL, MAX_AREA_COLUMNS, MAX_AREA_ROWS, type GridAreas } from "@/features/editor/types/gridTracks";

const TEXT_BUTTON =
  "flex h-6 items-center gap-1 rounded-md border border-zinc-200 px-2 text-[11px] text-fg-primary transition-colors duration-150 hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-800 dark:hover:bg-zinc-800";
const ICON_BUTTON =
  "flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-zinc-400 transition-colors duration-150 hover:bg-zinc-100 hover:text-zinc-600 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500 disabled:pointer-events-none disabled:opacity-30 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-300";

/** A cell's stored text from what was typed: blank means empty ("."). Names are case-folded; validation decides the rest. */
function cellValue(typed: string): string {
  const trimmed = typed.trim().toLowerCase();
  return trimmed === "" ? EMPTY_AREA_CELL : trimmed;
}

interface InspectorGridAreasEditorProps {
  /** The stored areas (undefined = none). */
  areas: GridAreas | undefined;
  /** Shape used when areas are first created (the explicit grid's size when known). */
  initialRows: number;
  initialColumns: number;
  /** Called with a valid matrix, or undefined to remove the areas. */
  onCommit: (areas: GridAreas | undefined) => void;
}

/**
 * BC-17.7.C — named grid areas as an editable matrix (QA-04). Cells are
 * typed in place (blank = empty "."); named areas can be renamed or
 * removed; rows and columns can be added or removed. The matrix edits a
 * local DRAFT: it is written only when the whole matrix is valid (every
 * row the same length, names that are valid identifiers and not CSS
 * keywords, each name one filled rectangle), so a partial or
 * non-rectangular template is never stored. An invalid draft shows why
 * and can be fixed or discarded. Rendered with a key per node.
 */
export function InspectorGridAreasEditor({ areas, initialRows, initialColumns, onCommit }: InspectorGridAreasEditorProps) {
  const [draft, setDraft] = useState<GridAreas | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ from: string; to: string } | null>(null);
  const matrix = draft ?? areas;

  function propose(next: GridAreas) {
    const result = gridAreasSchema.safeParse(next);
    if (!result.success) {
      setDraft(next);
      setError(result.error.issues[0]?.message ?? "These areas aren't valid.");
      return;
    }
    setDraft(null);
    setError(null);
    onCommit(next);
  }

  function discard() {
    setDraft(null);
    setError(null);
  }

  if (!matrix) {
    return (
      <button
        type="button"
        onClick={() => propose(emptyAreaMatrix(Math.min(MAX_AREA_ROWS, Math.max(1, initialRows)), Math.min(MAX_AREA_COLUMNS, Math.max(1, initialColumns))))}
        className={TEXT_BUTTON}
      >
        <Plus aria-hidden="true" className="size-3" /> Create named areas
      </button>
    );
  }

  const rows = matrix.length;
  const columns = matrix[0]?.length ?? 0;
  const names = gridAreaNames(matrix);

  return (
    <div className="flex min-w-0 flex-col gap-1.5" role="group" aria-label="Grid areas">
      <div className="max-w-full overflow-x-auto">
        <table className="border-separate border-spacing-0.5">
          <tbody>
            {matrix.map((cells, row) => (
              <tr key={row}>
                {cells.map((cell, column) => (
                  <td key={column}>
                    <input
                      aria-label={`Area cell row ${row + 1}, column ${column + 1}`}
                      defaultValue={cell === EMPTY_AREA_CELL ? "" : cell}
                      key={`${cell}-${rows}x${columns}`}
                      placeholder="."
                      onBlur={(event) => {
                        const value = cellValue(event.currentTarget.value);
                        if (value !== cell) propose(setAreaCell(matrix, row, column, value));
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") event.currentTarget.blur();
                        if (event.key === "Escape") {
                          event.currentTarget.value = cell === EMPTY_AREA_CELL ? "" : cell;
                          event.currentTarget.blur();
                        }
                      }}
                      className={cn(inspectorFieldClassName, "h-6 w-14 px-1 text-center text-[11px]")}
                    />
                  </td>
                ))}
                <td>
                  <button type="button" aria-label={`Remove area row ${row + 1}`} disabled={rows <= 1} onClick={() => propose(removeAreaRow(matrix, row))} className={ICON_BUTTON}>
                    <Minus aria-hidden="true" className="size-3" />
                  </button>
                </td>
              </tr>
            ))}
            <tr>
              {Array.from({ length: columns }, (_, column) => (
                <td key={column} className="text-center">
                  <button type="button" aria-label={`Remove area column ${column + 1}`} disabled={columns <= 1} onClick={() => propose(removeAreaColumn(matrix, column))} className={cn(ICON_BUTTON, "mx-auto")}>
                    <Minus aria-hidden="true" className="size-3" />
                  </button>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-1">
        <button type="button" disabled={rows >= MAX_AREA_ROWS} onClick={() => propose(addAreaRow(matrix))} className={TEXT_BUTTON}>
          <Plus aria-hidden="true" className="size-3" /> Area row
        </button>
        <button type="button" disabled={columns >= MAX_AREA_COLUMNS} onClick={() => propose(addAreaColumn(matrix))} className={TEXT_BUTTON}>
          <Plus aria-hidden="true" className="size-3" /> Area column
        </button>
        <button
          type="button"
          onClick={() => {
            discard();
            onCommit(undefined);
          }}
          className={TEXT_BUTTON}
        >
          Remove all areas
        </button>
      </div>
      {names.length > 0 && (
        <ul className="flex flex-col gap-1" aria-label="Named areas">
          {names.map((name) => (
            <li key={name} className="flex min-w-0 items-center gap-1 text-[11px]">
              {renaming?.from === name ? (
                <input
                  autoFocus
                  aria-label={`New name for area ${name}`}
                  value={renaming.to}
                  onChange={(event) => setRenaming({ from: name, to: event.target.value })}
                  onBlur={() => {
                    const to = cellValue(renaming.to);
                    setRenaming(null);
                    if (to !== name && to !== EMPTY_AREA_CELL) propose(renameGridArea(matrix, name, to));
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                    if (event.key === "Escape") setRenaming(null);
                  }}
                  className={cn(inspectorFieldClassName, "h-6 min-w-0 flex-1 px-1 text-[11px]")}
                />
              ) : (
                <button type="button" aria-label={`Rename area ${name}`} onClick={() => setRenaming({ from: name, to: name })} className="min-w-0 flex-1 truncate rounded-md px-1 text-left font-mono hover:bg-zinc-100 dark:hover:bg-zinc-800">
                  {name}
                </button>
              )}
              <button type="button" aria-label={`Remove area ${name}`} onClick={() => propose(removeGridArea(matrix, name))} className={ICON_BUTTON}>
                <Trash2 aria-hidden="true" className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <div role="alert" className="flex flex-col gap-1 px-0.5 text-[11px] text-red-600 dark:text-red-400">
          <span>Not applied: {error}. The saved areas are unchanged.</span>
          <button type="button" onClick={discard} className={TEXT_BUTTON}>
            Discard changes
          </button>
        </div>
      )}
    </div>
  );
}
