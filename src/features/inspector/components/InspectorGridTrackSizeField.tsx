"use client";

import { cn } from "@/lib/utils";
import { inspectorFieldClassName } from "@/features/inspector/components/inspectorFieldClassName";
import { InspectorNumericValueControl } from "@/features/inspector/components/InspectorNumericValueControl";
import { InspectorUnitSelect } from "@/features/inspector/components/InspectorUnitSelect";
import { MAX_FR, type InflexibleBreadth, type TrackSize } from "@/features/editor/types/gridTracks";
import { MAX_SIZE_MAGNITUDE, SIZE_UNITS, type SizeLength, type SizeUnit } from "@/features/editor/types/sizing";

/*
 * BC-17.7.C — one typed grid track size (QA-04 grammar). The kind menu
 * offers exactly the forms the model allows in this position:
 * - a track: a length, fr, auto / min-content / max-content, minmax() or
 *   fit-content();
 * - in a list with an auto-fill/auto-fit repeat (`fixedOnly`): a length,
 *   or minmax() with a fixed side — the CSS <auto-track-list> rule. A
 *   minmax() keeps a length on at least one side: while one side isn't a
 *   length, the other offers only Length (BC-17.7.C.1, C-QA-03). A stored
 *   size outside these forms stays listed (shown, flagged by the editor's
 *   alert) so the menu never misrepresents it;
 * - an implicit (auto rows/columns) track: every form (no repeat there).
 * minmax()'s minimum is never fr (fr is only a maximum).
 * BC-17.7.D (format 4.5): "Smaller of (min)" — min(a, b) of two lengths, a
 * fixed breadth, so it is offered wherever a length is (including the
 * fixed side of an auto-repeated minmax).
 */

type TrackKind = "length" | "min" | "fr" | "auto" | "min-content" | "max-content" | "minmax" | "fit-content";
type BreadthKind = "length" | "min" | "auto" | "min-content" | "max-content" | "fr";

const TRACK_KIND_LABELS: Record<TrackKind, string> = {
  length: "Length",
  min: "Smaller of (min)",
  fr: "Flexible (fr)",
  auto: "Auto",
  "min-content": "Min-content",
  "max-content": "Max-content",
  minmax: "Min–max",
  "fit-content": "Fit content",
};
const BREADTH_KIND_LABELS: Record<BreadthKind, string> = {
  length: "Length",
  min: "Smaller of (min)",
  auto: "Auto",
  "min-content": "Min-content",
  "max-content": "Max-content",
  fr: "fr",
};

const DEFAULT_LENGTH: SizeLength = { value: 100, unit: "px" };
/** BC-17.7.D: min(<length>, 100%) — a track that never exceeds its container (the Auto-fill cards form). */
const FULL: SizeLength = { value: 100, unit: "%" };

/** A fixed breadth (a length or min(), CSS <fixed-breadth>). */
function isFixedBreadth(breadth: { kind: string }): boolean {
  return breadth.kind === "length" || breadth.kind === "min";
}

function trackKindOf(size: TrackSize): TrackKind {
  return size.kind === "keyword" ? size.keyword : size.kind;
}

function breadthKindOf(breadth: InflexibleBreadth | { kind: "fr"; fr: number }): BreadthKind {
  return breadth.kind === "keyword" ? breadth.keyword : breadth.kind;
}

/** The size a kind switch produces, keeping the current length/fr where it carries over. */
function sizeOfKind(kind: TrackKind, current: TrackSize): TrackSize {
  const currentLength = current.kind === "length" ? current.length : current.kind === "fit-content" ? current.limit : DEFAULT_LENGTH;
  switch (kind) {
    case "length":
      return { kind: "length", length: currentLength };
    case "min":
      return { kind: "min", lengths: [currentLength, FULL] };
    case "fr":
      return { kind: "fr", fr: current.kind === "fr" ? current.fr : 1 };
    case "auto":
    case "min-content":
    case "max-content":
      return { kind: "keyword", keyword: kind };
    case "minmax":
      return { kind: "minmax", min: { kind: "length", length: currentLength }, max: { kind: "fr", fr: 1 } };
    case "fit-content":
      return { kind: "fit-content", limit: currentLength };
  }
}

function breadthOfKind<K extends BreadthKind>(kind: K, current: InflexibleBreadth | { kind: "fr"; fr: number }) {
  const currentLength = current.kind === "length" ? current.length : DEFAULT_LENGTH;
  if (kind === "length") return { kind: "length" as const, length: currentLength };
  if (kind === "min") return { kind: "min" as const, lengths: [currentLength, FULL] satisfies [SizeLength, SizeLength] };
  if (kind === "fr") return { kind: "fr" as const, fr: current.kind === "fr" ? current.fr : 1 };
  return null;
}

function KindSelect<K extends string>({
  label,
  value,
  options,
  labels,
  onChange,
}: {
  label: string;
  value: K;
  options: readonly K[];
  labels: Record<K, string>;
  onChange: (kind: K) => void;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => {
        const next = options.find((option) => option === event.target.value);
        if (next !== undefined) onChange(next);
      }}
      className={cn(inspectorFieldClassName, "min-w-0 flex-1 px-1 text-[11px]")}
    >
      {options.map((option) => (
        <option key={option} value={option}>
          {labels[option]}
        </option>
      ))}
    </select>
  );
}

function LengthInput({ label, value, onChange }: { label: string; value: SizeLength; onChange: (value: SizeLength) => void }) {
  return (
    <div className="flex min-w-0 items-center gap-1">
      <InspectorNumericValueControl
        ariaLabel={label}
        value={value.value}
        min={0}
        max={MAX_SIZE_MAGNITUDE}
        live={false}
        onCommit={(next) => {
          if (typeof next === "number") onChange({ value: next, unit: value.unit });
        }}
      />
      <InspectorUnitSelect<SizeUnit> unit={value.unit} allowedUnits={SIZE_UNITS} label={`${label} unit`} onChange={(unit) => onChange({ value: value.value, unit })} />
    </div>
  );
}

function FrInput({ label, value, onChange }: { label: string; value: number; onChange: (fr: number) => void }) {
  return (
    <div className="flex min-w-0 items-center gap-1">
      <InspectorNumericValueControl
        ariaLabel={label}
        value={value}
        min={0}
        max={MAX_FR}
        step={0.5}
        live={false}
        onCommit={(next) => {
          if (typeof next === "number") onChange(next);
        }}
      />
      <span className="w-9 shrink-0 text-right text-[11px] text-fg-secondary">fr</span>
    </div>
  );
}

function BreadthEditor({
  label,
  value,
  allowFr,
  lengthOnly = false,
  onChange,
}: {
  label: string;
  value: InflexibleBreadth | { kind: "fr"; fr: number };
  allowFr: boolean;
  /** Only Length (the other side of a fixed-size minmax isn't a length). The current kind stays listed. */
  lengthOnly?: boolean;
  onChange: (value: InflexibleBreadth | { kind: "fr"; fr: number }) => void;
}) {
  const allowed: BreadthKind[] = lengthOnly ? ["length", "min"] : allowFr ? ["length", "min", "fr", "auto", "min-content", "max-content"] : ["length", "min", "auto", "min-content", "max-content"];
  const current = breadthKindOf(value);
  const kinds: BreadthKind[] = allowed.includes(current) ? allowed : [...allowed, current];
  return (
    <div className="flex min-w-0 flex-col gap-1 pl-2">
      <KindSelect
        label={`${label} kind`}
        value={breadthKindOf(value)}
        options={kinds}
        labels={BREADTH_KIND_LABELS}
        onChange={(kind) => {
          const sized = breadthOfKind(kind, value);
          if (sized) onChange(sized);
          else if (kind === "auto" || kind === "min-content" || kind === "max-content") onChange({ kind: "keyword", keyword: kind });
        }}
      />
      {value.kind === "length" && <LengthInput label={label} value={value.length} onChange={(length) => onChange({ kind: "length", length })} />}
      {value.kind === "fr" && <FrInput label={label} value={value.fr} onChange={(fr) => onChange({ kind: "fr", fr })} />}
      {value.kind === "min" && <MinInputs label={label} lengths={value.lengths} onChange={(lengths) => onChange({ kind: "min", lengths })} />}
    </div>
  );
}

/** BC-17.7.D: the two arguments of min(a, b), each a typed length. */
function MinInputs({ label, lengths, onChange }: { label: string; lengths: [SizeLength, SizeLength]; onChange: (lengths: [SizeLength, SizeLength]) => void }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <LengthInput label={`${label} min() first`} value={lengths[0]} onChange={(first) => onChange([first, lengths[1]])} />
      <LengthInput label={`${label} min() second`} value={lengths[1]} onChange={(second) => onChange([lengths[0], second])} />
    </div>
  );
}

interface InspectorGridTrackSizeFieldProps {
  /** Accessible name prefix, e.g. "Column 2". */
  label: string;
  value: TrackSize;
  onChange: (value: TrackSize) => void;
  /** Inside an auto-fill/auto-fit repeat: only fixed sizes (length, minmax with a length side). */
  fixedOnly?: boolean;
}

export function InspectorGridTrackSizeField({ label, value, onChange, fixedOnly = false }: InspectorGridTrackSizeFieldProps) {
  const allowed: TrackKind[] = fixedOnly ? ["length", "min", "minmax"] : ["length", "min", "fr", "auto", "min-content", "max-content", "minmax", "fit-content"];
  const current = trackKindOf(value);
  const kinds: TrackKind[] = allowed.includes(current) ? allowed : [...allowed, current];
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <KindSelect label={`${label} size`} value={trackKindOf(value)} options={kinds} labels={TRACK_KIND_LABELS} onChange={(kind) => onChange(sizeOfKind(kind, value))} />
      {value.kind === "length" && <LengthInput label={`${label} length`} value={value.length} onChange={(length) => onChange({ kind: "length", length })} />}
      {value.kind === "fr" && <FrInput label={`${label} fraction`} value={value.fr} onChange={(fr) => onChange({ kind: "fr", fr })} />}
      {value.kind === "min" && <MinInputs label={label} lengths={value.lengths} onChange={(lengths) => onChange({ kind: "min", lengths })} />}
      {value.kind === "fit-content" && (
        <LengthInput label={`${label} fit-content limit`} value={value.limit} onChange={(limit) => onChange({ kind: "fit-content", limit })} />
      )}
      {value.kind === "minmax" && (
        <>
          <BreadthEditor
            label={`${label} minimum`}
            value={value.min}
            allowFr={false}
            lengthOnly={fixedOnly && !isFixedBreadth(value.max)}
            onChange={(min) => {
              if (min.kind !== "fr") onChange({ ...value, min });
            }}
          />
          <BreadthEditor label={`${label} maximum`} value={value.max} allowFr lengthOnly={fixedOnly && !isFixedBreadth(value.min)} onChange={(max) => onChange({ ...value, max })} />
        </>
      )}
    </div>
  );
}
