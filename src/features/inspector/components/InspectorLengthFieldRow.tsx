"use client";

import { useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { inspectorFieldClassName } from "@/features/inspector/components/inspectorFieldClassName";
import { InspectorPropertyStateDot } from "@/features/inspector/components/InspectorPropertyStateDot";
import { InspectorUnitSelect } from "@/features/inspector/components/InspectorUnitSelect";
import { useInspectorEditSession } from "@/features/inspector/hooks/useInspectorEditSession";
import type { PropertyState } from "@/features/inspector/types/propertyState";
import { resetScopeProps } from "@/features/inspector/utils/inspectorResetScope";
import type { SizeLength, SizeUnit } from "@/features/editor/types/sizing";

interface InspectorLengthFieldRowProps {
  /** The number field's accessible name (the unit select is "<label> unit"). */
  label: string;
  /** Visible text, when it differs from the accessible name (defaults to label). */
  displayLabel?: string;
  /** The unit select's accessible name (defaults to "<label> unit"). */
  unitLabel?: string;
  value: SizeLength;
  onCommit: (value: SizeLength) => void;
  units: readonly SizeUnit[];
  /** Inclusive bounds; a draft outside them is clamped on commit and never applied live. */
  min?: number;
  max?: number;
  live?: boolean;
  state?: PropertyState;
  reset?: ReactNode;
  disabled?: boolean;
}

function formatDraft(value: number): string {
  return String(value);
}

function parseFiniteNumber(draft: string): { value: number } | null {
  if (draft.trim() === "") return null;
  const parsed = Number(draft);
  return Number.isFinite(parsed) ? { value: parsed } : null;
}

function clamp(value: number, min: number | undefined, max: number | undefined): number {
  return Math.min(max ?? Infinity, Math.max(min ?? -Infinity, value));
}

/**
 * BC-17.7.C — a typed length row (number + unit), the counterpart of
 * InspectorNumberFieldRow for values stored as { value, unit } (gaps, flex
 * basis, grid track lengths). It shares the same draft/commit lifecycle
 * (live drafts, Enter/blur commits, Escape reverts). Changing the unit
 * keeps the number (an honest "unit changed" edit, as InspectorUnitSelect
 * documents) and commits at once.
 */
export function InspectorLengthFieldRow({
  label,
  displayLabel,
  unitLabel,
  value,
  onCommit,
  units,
  min = 0,
  max,
  live = true,
  state,
  reset,
  disabled = false,
}: InspectorLengthFieldRowProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const session = useInspectorEditSession<number>({
    inputRef,
    value: value.value,
    format: formatDraft,
    parseLive: (draft) => {
      const parsed = parseFiniteNumber(draft);
      return parsed && clamp(parsed.value, min, max) === parsed.value ? parsed : null;
    },
    parseFinal: (draft) => {
      const parsed = parseFiniteNumber(draft);
      return parsed ? { value: clamp(parsed.value, min, max) } : null;
    },
    onCommit: (next) => onCommit({ value: next, unit: value.unit }),
    live,
  });

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") session.commitAndRelease(event.currentTarget);
    else if (event.key === "Escape") {
      event.preventDefault();
      session.cancelAndRelease(event.currentTarget);
    }
  }

  return (
    <div {...resetScopeProps} className="flex items-center justify-between gap-2 text-xs">
      <div className="flex min-w-0 items-center gap-1">
        <label htmlFor={inputId} className="truncate text-zinc-500 dark:text-zinc-400" title={displayLabel ?? label}>
          {displayLabel ?? label}
        </label>
        {state && <InspectorPropertyStateDot state={state} />}
      </div>
      <div className="flex min-w-0 items-center gap-1">
        <input
          ref={inputRef}
          id={inputId}
          aria-label={displayLabel !== undefined && displayLabel !== label ? label : undefined}
          type="number"
          disabled={disabled}
          value={session.draft}
          onChange={session.handleChange}
          onInput={session.handleInput}
          onBlur={session.handleBlur}
          onKeyDown={handleKeyDown}
          className={cn(inspectorFieldClassName, "w-16 min-w-0 px-2 text-right")}
        />
        <InspectorUnitSelect<SizeUnit>
          unit={value.unit}
          allowedUnits={units}
          disabled={disabled}
          label={unitLabel ?? `${label} unit`}
          onChange={(unit) => onCommit({ value: value.value, unit })}
        />
        {reset}
      </div>
    </div>
  );
}
