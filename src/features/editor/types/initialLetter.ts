/** BC-17.6: the ::first-letter initial-letter drop cap (CSS Inline 3). */
export interface InitialLetterValue {
  /** The number of lines the letter spans: an integer in [INITIAL_LETTER_MIN, INITIAL_LETTER_MAX]. */
  lines: number;
  /** How many lines it sinks: an integer in [1, lines]; absent = lines. */
  sink?: number;
}

export const INITIAL_LETTER_MIN = 2;
export const INITIAL_LETTER_MAX = 10;

export function isValidInitialLetter(value: InitialLetterValue): boolean {
  const { lines, sink } = value;
  if (
    !Number.isInteger(lines) ||
    lines < INITIAL_LETTER_MIN ||
    lines > INITIAL_LETTER_MAX
  )
    return false;
  return (
    sink === undefined || (Number.isInteger(sink) && sink >= 1 && sink <= lines)
  );
}
