"use client";

import { useState, type ReactNode } from "react";
import { InspectorSection } from "@/features/inspector/components/InspectorSection";
import { useInspectorSearchMatches } from "@/features/inspector/components/InspectorSearchContext";
import { useFieldAllowed } from "@/features/inspector/components/InspectorFieldAllowList";
import { InspectorColorFieldShell } from "@/features/inspector/components/InspectorColorFieldShell";
import { InspectorNumericValueControl } from "@/features/inspector/components/InspectorNumericValueControl";
import { InspectorPropertyRow } from "@/features/inspector/components/InspectorPropertyRow";
import { InspectorResetButton } from "@/features/inspector/components/InspectorResetButton";
import {
  selectStylingTarget,
  useEditorStore,
} from "@/features/editor/stores/useEditorStore";
import { TARGET_FIELD_NOTES } from "@/features/editor/rules/stylingRegistry";
import type { EditorElementNode } from "@/features/editor/types/document";
import { isStructurallyEqual } from "@/features/editor/utils/isStructurallyEqual";
import { isValidCssColor } from "@/features/editor/utils/cssColor";
import { colorFieldValue } from "@/features/inspector/utils/effectiveCss";
import { useRenderedStyles } from "@/features/inspector/hooks/useRenderedStyles";
import {
  effectiveTypographyValue,
  TYPOGRAPHY_MEASURED_PROPERTIES,
} from "@/features/inspector/utils/typographyEffectiveValues";
import {
  getTypographySettings,
  type CssUnit,
  type TypographySettings,
} from "@/features/editor/types/typography";

/*
 * BC-17.7.B — the shared building blocks of the Stage B typography
 * subsections (Text, Decoration, Font features, Text shadow, Direction &
 * writing mode). Every subsection edits one OR several elements the same
 * way: each control writes one typography field to every edited element
 * through setElementsTypographyField — all-or-nothing, one Undo step,
 * routed into the selected state's / pseudo-element's own rule exactly like
 * every other styling write (the store boundary refuses Default-only fields
 * in a state and fields outside a pseudo-element's allow-list). Live
 * numeric/colour drafts use the controls' own edit session (one transaction,
 * Escape restores exactly).
 *
 * Shown values (BC-17.7.B.1, B-QA-01): one element shows the edited rule's
 * AUTHORED value (with the inheritance-source note for what it doesn't
 * set). A multi-selection compares EFFECTIVE values — what each element
 * renders under the edited state and target, measured from the Canvas
 * (typographyEffectiveValues): different → Mixed, unreadable → Unknown;
 * equal → the shared authored value when the authored values agree too,
 * else an "effective" value labelled with the CSS they all render (an
 * element that inherits a value and one that authors it are not "Not
 * set"). The authored indicator, reset and the CSS clipboard stay authored.
 */

export type TypographyField = keyof TypographySettings;

export type SharedField<T> =
  | { kind: "same"; value: T | undefined }
  /** B-QA-01: every element renders the same value, but their authored values differ (one inherits it). */
  | { kind: "effective"; label: string }
  | { kind: "mixed" }
  | { kind: "unknown" };

/**
 * B-QA-01: an authored SharedField checked against the selection's
 * effective values (`effective` null: one element, authored as is).
 * Different effective values → Mixed (even when some are unreadable); any
 * unreadable → Unknown; all equal → the authored value when it is shared,
 * else "effective" with the rendered value.
 */
export function withEffective<T>(
  authored: SharedField<T>,
  effective: readonly (string | undefined)[] | null,
): SharedField<T> {
  if (!effective) return authored;
  const known = effective.filter(
    (value): value is string => value !== undefined,
  );
  if (new Set(known).size > 1) return { kind: "mixed" };
  if (known.length < effective.length || known.length === 0)
    return { kind: "unknown" };
  return authored.kind === "same"
    ? authored
    : { kind: "effective", label: known[0] };
}

/** The placeholder a control shows when the selection has no one authored value to edit. */
export function sharedPlaceholder(shared: SharedField<unknown>): string {
  if (shared.kind === "unknown") return "Unknown";
  if (shared.kind === "effective") return `All: ${shared.label}`;
  return "Mixed";
}

export type Comparison = "equal" | "different" | "unknown";

export interface TypographyEditing {
  ids: readonly string[];
  multi: boolean;
  shared: <K extends TypographyField>(
    field: K,
    compare?: (
      a: NonNullable<TypographySettings[K]>,
      b: NonNullable<TypographySettings[K]>,
    ) => Comparison,
  ) => SharedField<NonNullable<TypographySettings[K]>>;
  /**
   * B-QA-01: each element's effective value of `field` (normalized, then
   * projected — e.g. one feature tag's value), undefined where unreadable;
   * null for a single element (no comparison).
   */
  perNode: (
    field: TypographyField,
    project: (normalized: string) => string,
  ) => (string | undefined)[] | null;
  authored: (field: TypographyField) => boolean;
  set: <K extends TypographyField>(
    field: K,
    value: TypographySettings[K],
  ) => void;
  reset: (field: TypographyField) => void;
  allowed: (field: string) => boolean;
  /** A browser-limitation note for the field on the edited pseudo-element target, if any. */
  note: (field: string) => string | undefined;
}

export function useTypographyEditing(
  nodes: readonly EditorElementNode[],
): TypographyEditing {
  const setField = useEditorStore((state) => state.setElementsTypographyField);
  const allowed = useFieldAllowed("typography");
  const target = useEditorStore(selectStylingTarget);
  const ids = nodes.map((node) => node.id);
  const multi = nodes.length > 1;
  const settings = nodes.map((node) => getTypographySettings(node));
  // B-QA-01: a multi-selection reads every element's rendered values once (a single element reads nothing).
  const measured = useRenderedStyles(
    multi ? ids : NO_IDS,
    TYPOGRAPHY_MEASURED_PROPERTIES,
  );
  function authoredShared<K extends TypographyField>(
    field: K,
    compare?: (
      a: NonNullable<TypographySettings[K]>,
      b: NonNullable<TypographySettings[K]>,
    ) => Comparison,
  ): SharedField<NonNullable<TypographySettings[K]>> {
    const values = settings.map((current) => current[field] ?? undefined);
    const first = values[0];
    let unknown = false;
    for (const value of values.slice(1)) {
      const result: Comparison =
        first === undefined || value === undefined
          ? first === value
            ? "equal"
            : "different"
          : compare
            ? compare(first, value)
            : isStructurallyEqual(first, value)
              ? "equal"
              : "different";
      if (result === "different") return { kind: "mixed" };
      if (result === "unknown") unknown = true;
    }
    return unknown ? { kind: "unknown" } : { kind: "same", value: first };
  }
  function shared<K extends TypographyField>(
    field: K,
    compare?: (
      a: NonNullable<TypographySettings[K]>,
      b: NonNullable<TypographySettings[K]>,
    ) => Comparison,
  ): SharedField<NonNullable<TypographySettings[K]>> {
    return withEffective(
      authoredShared(field, compare),
      perNode(field, (value) => value),
    );
  }
  function perNode(
    field: TypographyField,
    project: (normalized: string) => string,
  ): (string | undefined)[] | null {
    if (!multi) return null;
    return ids.map((id) => {
      const value = effectiveTypographyValue(id, field, measured);
      return value === undefined ? undefined : project(value);
    });
  }
  return {
    ids,
    multi,
    shared,
    perNode,
    authored: (field) =>
      settings.some((current) => current[field] !== undefined),
    set: (field, value) => setField(ids, field, value),
    reset: (field) => setField(ids, field, undefined),
    allowed,
    note: (field) =>
      target === "element" ? undefined : TARGET_FIELD_NOTES[target]?.[field],
  };
}

const NO_IDS: readonly string[] = [];

export const selectClass =
  "rounded-control-sm border-line bg-surface-panel text-fg-primary focus-visible:outline-accent h-7 w-full min-w-0 border px-1 text-xs focus-visible:outline focus-visible:outline-2";

const NOT_SET = "";
const MIXED = "__mixed__";
const LENGTH = "__length__";

export function rowState(
  shared: SharedField<unknown>,
  authored: boolean,
): "mixed" | "set" | "unset" {
  if (shared.kind === "mixed" || shared.kind === "unknown") return "mixed";
  return authored ? "set" : "unset";
}

function helpText(...parts: (string | undefined)[]): string | undefined {
  const text = parts.filter(Boolean).join(" ");
  return text === "" ? undefined : text;
}

export function TypographyResetButton({
  edit,
  field,
  label,
}: {
  edit: TypographyEditing;
  field: TypographyField;
  label: string;
}) {
  return (
    <InspectorResetButton
      onReset={() => edit.reset(field)}
      disabled={!edit.authored(field)}
      label={`Reset ${label.toLowerCase()}${edit.multi ? " on all selected elements" : ""}`}
    />
  );
}

/** A native select of keyword values for one field ("Not set" = unset; Mixed / Unknown placeholders). */
export function TypographyKeywordRow<V extends string>({
  edit,
  field,
  label,
  options,
  current,
  onSelect,
  help,
}: {
  edit: TypographyEditing;
  field: TypographyField;
  label: string;
  options: readonly { value: V; label: string }[];
  /** The shared value already mapped onto an option value. */
  current: SharedField<V>;
  onSelect: (value: V) => void;
  help?: string;
}) {
  if (!edit.allowed(field)) return null;
  const selected = current.kind === "same" ? (current.value ?? NOT_SET) : MIXED;
  return (
    <InspectorPropertyRow
      label={label}
      variant="stack"
      help={helpText(help, edit.note(field))}
      state={rowState(current, edit.authored(field))}
      reset={<TypographyResetButton edit={edit} field={field} label={label} />}
    >
      <select
        aria-label={label}
        className={selectClass}
        value={selected}
        onChange={(event) => {
          const next = event.target.value;
          if (next === NOT_SET) edit.reset(field);
          const option = options.find((candidate) => candidate.value === next);
          if (option) onSelect(option.value);
        }}
      >
        {selected === MIXED && (
          <option value={MIXED}>{sharedPlaceholder(current)}</option>
        )}
        <option value={NOT_SET}>Not set</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </InspectorPropertyRow>
  );
}

/** What a length row shows: a typed length, one of its keywords, or nothing. */
export type LengthOrKeyword<K extends string> =
  | { kind: "length"; value: number; unit: CssUnit }
  | { kind: "keyword"; keyword: K };

/**
 * A length field, optionally with keyword alternatives (word spacing
 * "Normal", decoration thickness "Auto"/"From font", underline offset "Auto",
 * vertical-align keywords). `signed` is property-specific (QA-07): text
 * indent, word spacing, underline offset and vertical-align accept negative
 * lengths; decoration thickness does not.
 */
export function TypographyLengthRow<K extends string>({
  edit,
  field,
  label,
  units,
  signed,
  keywords = [],
  current,
  onCommit,
  help,
  step,
  max,
}: {
  edit: TypographyEditing;
  field: TypographyField;
  label: string;
  units: readonly CssUnit[];
  signed: boolean;
  keywords?: readonly { value: K; label: string }[];
  current: SharedField<LengthOrKeyword<K>>;
  onCommit: (value: LengthOrKeyword<K>) => void;
  help?: string;
  step?: number;
  max?: number;
}) {
  if (!edit.allowed(field)) return null;
  const value = current.kind === "same" ? current.value : undefined;
  const length = value?.kind === "length" ? value : undefined;
  const mode =
    current.kind !== "same"
      ? MIXED
      : value === undefined
        ? NOT_SET
        : value.kind === "length"
          ? LENGTH
          : value.keyword;
  const defaultUnit = units[0] ?? "px";
  return (
    <InspectorPropertyRow
      label={label}
      variant="stack"
      help={helpText(help, edit.note(field))}
      state={rowState(current, edit.authored(field))}
      reset={<TypographyResetButton edit={edit} field={field} label={label} />}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        {keywords.length > 0 && (
          <select
            aria-label={`${label} kind`}
            className={`${selectClass} w-auto shrink-0`}
            value={mode}
            onChange={(event) => {
              const next = event.target.value;
              if (next === NOT_SET) edit.reset(field);
              else if (next === LENGTH)
                onCommit({ kind: "length", value: 0, unit: defaultUnit });
              else {
                const option = keywords.find(
                  (candidate) => candidate.value === next,
                );
                if (option)
                  onCommit({ kind: "keyword", keyword: option.value });
              }
            }}
          >
            {mode === MIXED && (
              <option value={MIXED}>{sharedPlaceholder(current)}</option>
            )}
            <option value={NOT_SET}>Not set</option>
            {keywords.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
            <option value={LENGTH}>Length</option>
          </select>
        )}
        {(keywords.length === 0 || mode === LENGTH) && (
          <div className="min-w-0 flex-1">
            <InspectorNumericValueControl
              ariaLabel={label}
              value={length?.value ?? (current.kind === "same" ? 0 : "auto")}
              keywordPlaceholder={
                current.kind === "same" ? undefined : sharedPlaceholder(current)
              }
              unit={length?.unit ?? defaultUnit}
              allowedUnits={units}
              {...(signed ? {} : { min: 0 })}
              {...(max !== undefined ? { max } : {})}
              {...(step !== undefined ? { step } : {})}
              onUnitChange={(unit) =>
                onCommit({ kind: "length", value: length?.value ?? 0, unit })
              }
              onCommit={(next) => {
                if (typeof next !== "number") return;
                if (!signed && next < 0) return;
                onCommit({
                  kind: "length",
                  value: next,
                  unit: length?.unit ?? defaultUnit,
                });
              }}
            />
          </div>
        )}
      </div>
    </InspectorPropertyRow>
  );
}

/** A colour field (hex / rgb() / hsl() / named — the same check as every Inspector colour). */
export function TypographyColorRow({
  edit,
  field,
  label,
  current,
  onCommit,
  help,
}: {
  edit: TypographyEditing;
  field: TypographyField;
  label: string;
  current: SharedField<string>;
  onCommit: (color: string) => void;
  help?: string;
}) {
  if (!edit.allowed(field)) return null;
  return (
    <InspectorPropertyRow
      label={label}
      help={helpText(help, edit.note(field))}
      state={rowState(current, edit.authored(field))}
    >
      <InspectorColorFieldShell
        label={label}
        value={
          current.kind === "same"
            ? (current.value ?? null)
            : current.kind === "effective"
              ? colorFieldValue(current.label)
              : null
        }
        onCommit={(text) => {
          if (isValidCssColor(text)) onCommit(text);
        }}
        onReset={() => edit.reset(field)}
      />
    </InspectorPropertyRow>
  );
}

/** A small explanatory paragraph inside a subsection. */
export function TypographyNote({ children }: { children: ReactNode }) {
  return (
    <p className="text-fg-secondary text-[11px] leading-snug">{children}</p>
  );
}

/** Maps a SharedField's value (keeps Mixed / Unknown). */
export function mapShared<T, U>(
  shared: SharedField<T>,
  map: (value: T) => U | undefined,
): SharedField<U> {
  if (shared.kind !== "same") return shared;
  return {
    kind: "same",
    value: shared.value === undefined ? undefined : map(shared.value),
  };
}

/** Whether a unit belongs to a property's allowed unit list (a type guard, no assertion). */
export function isUnitIn<U extends string>(
  units: readonly U[],
  unit: string,
): unit is U {
  return units.some((candidate) => candidate === unit);
}

/**
 * A Stage B typography subsection: collapsed until opened, and its controls
 * are mounted only while open (a collapsed InspectorSection keeps its
 * children mounted for the animation; these subsections hold many controls,
 * so they stay unmounted — the Typography category costs no more than before
 * until one is opened). A property search that matches one of its fields
 * opens it for the search's duration (never stored). Closing it unmounts the
 * controls, which resolve any open edit by their own contract (a numeric or
 * colour session commits; a shadow drag ends).
 */
export function TypographySubsection({
  label,
  fields,
  actions,
  children,
}: {
  label: string;
  /** The search index ids of the subsection's fields. */
  fields: readonly string[];
  actions?: ReactNode;
  children: () => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const matches = useInspectorSearchMatches();
  const searched =
    matches !== null && fields.some((field) => matches.has(field));
  const isOpen = open || searched;
  return (
    <InspectorSection
      label={label}
      isOpen={isOpen}
      onToggle={(next) => setOpen(next)}
      {...(actions ? { actions } : {})}
    >
      {isOpen ? children() : null}
    </InspectorSection>
  );
}
