"use client";

import { cn } from "@/lib/utils";
import { inspectorFieldClassName } from "@/features/inspector/components/inspectorFieldClassName";
import { InspectorNumericValueControl, type NumericOrAuto } from "@/features/inspector/components/InspectorNumericValueControl";
import {
  isSizeLength,
  MAX_SIZE_MAGNITUDE,
  SIZE_KEYWORD_LABELS,
  SIZE_UNITS,
  type AnySizeValue,
  type MaxSizeKeyword,
  type SizeUnit,
  type WidthKeyword,
} from "@/features/editor/types/sizing";

export type SizeKeywordOption = WidthKeyword | MaxSizeKeyword;

interface InspectorSizeValueControlProps<K extends SizeKeywordOption> {
  /** The number field's accessible name; the unit/keyword select is "<ariaLabel> unit". */
  ariaLabel: string;
  /** The authored value; undefined = unset (the CSS initial value). */
  value: AnySizeValue | undefined;
  /** The keywords THIS property accepts (QA-07: width/height, min-* and max-* differ). */
  keywords: readonly K[];
  /** The units this property accepts (default: every size unit). */
  units?: readonly SizeUnit[];
  /** Undefined = reset (an emptied number field). */
  onCommit: (value: SizeLength | { keyword: K } | undefined) => void;
  /** Shown over the empty field while unset (default "Auto"). */
  unsetPlaceholder?: string;
  /** Shown over the empty field when the selection differs (multi-selection Mixed). */
  mixed?: boolean;
  /**
   * BC-17.7.D.1: a multi-selection hint shown over the empty field instead of a value ("Unknown", or an
   * effective value the elements share but author differently, e.g. "160px rendered"). Wins over `mixed`.
   */
  placeholder?: string;
  /** BC-17.7.D.1: why the field shows `placeholder` (the field group's title). */
  title?: string;
  /** The element's rendered px size on this axis: the starting number when switching to px from a keyword or unset. */
  seedPx?: number;
  disabled?: boolean;
}

type SizeLength = { value: number; unit: SizeUnit };

const KEYWORD_PREFIX = "kw:";

/**
 * The starting number when the unit is chosen while no length is set (a
 * keyword or unset): the rendered size for px, otherwise a readable default
 * for the unit. It is a starting value the user then edits, never a
 * conversion of the current size (InspectorUnitSelect's rule: no silent
 * unit conversion).
 */
function startingNumber(unit: SizeUnit, seedPx: number | undefined): number {
  if (unit === "px") return seedPx !== undefined && Number.isFinite(seedPx) ? Math.round(seedPx) : 100;
  if (unit === "%") return 100;
  if (unit === "rem" || unit === "em") return 10;
  return 50;
}

/**
 * BC-17.7.D — a typed size field: a number plus ONE select holding the
 * property's units and keywords. A length keeps its number when the unit
 * changes (no conversion); choosing a keyword stores the keyword; emptying
 * the number resets the field (unset). Every write still goes through the
 * store's per-property validation (QA-07), so this control never decides
 * validity on its own. Live typing, Escape and one-Undo-per-edit come from
 * InspectorNumericValueControl.
 */
export function InspectorSizeValueControl<K extends SizeKeywordOption>({
  ariaLabel,
  value,
  keywords,
  units = SIZE_UNITS,
  onCommit,
  unsetPlaceholder = "Auto",
  mixed = false,
  placeholder: hint,
  title,
  seedPx,
  disabled = false,
}: InspectorSizeValueControlProps<K>) {
  const length = value !== undefined && isSizeLength(value) ? value : undefined;
  const keyword = value !== undefined && !isSizeLength(value) ? keywords.find((option) => option === value.keyword) : undefined;
  const numberValue: NumericOrAuto = length ? length.value : "auto";
  const placeholder = hint !== undefined ? hint : mixed ? "Mixed" : value !== undefined && !isSizeLength(value) ? SIZE_KEYWORD_LABELS[value.keyword] : unsetPlaceholder;
  const selectValue = length ? length.unit : keyword ? `${KEYWORD_PREFIX}${keyword}` : "";

  function commitNumber(next: NumericOrAuto) {
    if (next === "auto") {
      onCommit(undefined);
      return;
    }
    onCommit({ value: next, unit: length?.unit ?? "px" });
  }

  function commitSelect(raw: string) {
    if (raw.startsWith(KEYWORD_PREFIX)) {
      const chosen = keywords.find((option) => `${KEYWORD_PREFIX}${option}` === raw);
      if (chosen !== undefined) onCommit({ keyword: chosen });
      return;
    }
    const unit = units.find((option) => option === raw);
    if (unit === undefined) return;
    onCommit({ value: length ? length.value : startingNumber(unit, seedPx), unit });
  }

  return (
    <div className="flex min-w-0 items-center gap-1" title={title}>
      <InspectorNumericValueControl
        ariaLabel={ariaLabel}
        value={numberValue}
        allowAuto
        keywordPlaceholder={placeholder}
        keywordStepBase={length ? undefined : seedPx !== undefined ? Math.round(seedPx) : 0}
        min={0}
        max={MAX_SIZE_MAGNITUDE}
        disabled={disabled}
        onCommit={commitNumber}
      />
      <select
        aria-label={`${ariaLabel} unit`}
        value={selectValue}
        disabled={disabled}
        onChange={(event) => commitSelect(event.target.value)}
        className={cn(inspectorFieldClassName, "w-16 shrink-0 px-1 text-right text-[11px]")}
      >
        {selectValue === "" && (
          <option value="" disabled>
            {hint !== undefined ? hint : mixed ? "Mixed" : "—"}
          </option>
        )}
        {units.map((unit) => (
          <option key={unit} value={unit}>
            {unit}
          </option>
        ))}
        {keywords.length > 0 && (
          <optgroup label="Keywords">
            {keywords.map((option) => (
              <option key={option} value={`${KEYWORD_PREFIX}${option}`}>
                {SIZE_KEYWORD_LABELS[option]}
              </option>
            ))}
          </optgroup>
        )}
      </select>
    </div>
  );
}
