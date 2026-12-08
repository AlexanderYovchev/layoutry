import { MAX_GRID_LINE } from "@/features/editor/types/gridTracks";

/**
 * A typed grid line number as the Inspector writes it: a non-zero integer
 * within ±MAX_GRID_LINE (line 0 doesn't exist; it becomes 1). Shared by the
 * single-element Grid item section and the bulk Grid item rows (C.1.1), so
 * both write the same value for the same input.
 */
export function gridLine(value: number): number {
  const line = Math.max(-MAX_GRID_LINE, Math.min(MAX_GRID_LINE, Math.round(value)));
  return line === 0 ? 1 : line;
}
