"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import {
  describeCondition,
  findConditionRule,
  TARGET_LABELS,
} from "@/features/editor/commands/stateStylingCommands";
import {
  selectStylingCondition,
  selectStylingTarget,
  useEditorStore,
} from "@/features/editor/stores/useEditorStore";
import {
  PREDEFINED_COUNTER_STYLES,
  type CounterRef,
} from "@/features/editor/types/counters";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  CONTENT_GLYPHS,
  GLYPH_IDS,
  MAX_CONTENT_PARTS,
  MAX_CONTENT_TEXT_LENGTH,
  type ContentPart,
  type GlyphId,
  type PseudoContent,
} from "@/features/editor/types/styleRules";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import { isStructurallyEqual } from "@/features/editor/utils/isStructurallyEqual";
import { InspectorResetButton } from "@/features/inspector/components/InspectorResetButton";
import { InspectorSection } from "@/features/inspector/components/InspectorSection";
import {
  COUNTER_STYLE_LABELS,
  GLYPH_LABELS,
  contentTextLength,
  EXTENDED_COUNTER_STYLE_NOTE,
} from "@/features/inspector/utils/generatedContent";

/**
 * BC-17.6 — the generated content editor for ::before, ::after and
 * ::marker (Report 1 §4.4, §10.2): no raw CSS. Content is None (no
 * declaration), Empty (a decorative box: content: "") or an ordered list
 * of 1–16 typed parts — text, an allow-listed glyph, a counter, or nested
 * counters with a separator — with an optional alternative text for
 * decorative glyphs. Each change is one typed write (setPseudoContent,
 * routed to the active target and state, one Undo step).
 */

const PART_KINDS: readonly { kind: ContentPart["kind"]; label: string }[] = [
  { kind: "text", label: "Text" },
  { kind: "glyph", label: "Symbol" },
  { kind: "counter", label: "Counter" },
  { kind: "counters", label: "Nested counter" },
];

const GUIDANCE =
  "Text added here may or may not be read by screen readers. Put meaningful content in real text elements.";
const NUMBER_GUIDANCE =
  "Generated numbers may also be announced inconsistently by assistive technology.";

const selectClass =
  "rounded-control-sm border-line bg-surface-panel text-fg-primary focus-visible:outline-accent h-7 min-w-0 border px-1 text-xs focus-visible:outline focus-visible:outline-2";
const inputClass =
  "rounded-control-sm border-line bg-surface-panel text-fg-primary focus-visible:outline-accent h-7 min-w-0 flex-1 border px-1.5 text-xs focus-visible:outline focus-visible:outline-2";
const iconButton =
  "rounded-control-sm text-fg-secondary hover:bg-surface-hover focus-visible:outline-accent flex size-6 shrink-0 items-center justify-center focus-visible:outline focus-visible:outline-2 disabled:opacity-40";

function defaultPart(
  kind: ContentPart["kind"],
  counters: readonly CounterRef[],
): ContentPart | undefined {
  const counter = counters[0];
  switch (kind) {
    case "text":
      return { kind: "text", text: "Text" };
    case "glyph":
      return { kind: "glyph", glyph: "arrow-right" };
    case "counter":
      return counter
        ? {
            kind: "counter",
            counter,
            style: { kind: "predefined", style: "decimal" },
          }
        : undefined;
    case "counters":
      return counter
        ? {
            kind: "counters",
            counter,
            separator: ".",
            style: { kind: "predefined", style: "decimal" },
          }
        : undefined;
  }
}

const refKey = (ref: CounterRef) =>
  ref.kind === "document" ? `d:${ref.id}` : `b:${ref.name}`;

export function InspectorGeneratedContentSection({
  nodes,
}: {
  nodes: readonly EditorElementNode[];
}) {
  const document = useEditorStore((state) => state.document);
  const target = useEditorStore(selectStylingTarget);
  const condition = useEditorStore(selectStylingCondition);
  const setPseudoContent = useEditorStore((state) => state.setPseudoContent);
  const [error, setError] = useState<string | undefined>(undefined);
  const ids = nodes.map((node) => node.id);
  const contents = ids.map((id) => {
    const real = findNodeById(document, id);
    return real
      ? findConditionRule(real, condition ?? {}, target)?.content
      : undefined;
  });
  const first = contents[0];
  const mixed = contents.some((entry) => !isStructurallyEqual(entry, first));
  const content = mixed ? undefined : first;
  const definitions = document.styleAssets?.counters ?? [];
  const parts0 = (value: PseudoContent | undefined): ContentPart[] =>
    value?.kind === "parts" ? value.parts : [];
  const counterRefs: CounterRef[] = [
    ...definitions.map((definition): CounterRef => ({
      kind: "document",
      id: definition.id,
    })),
    // The built-in list-item counter is BC-17.17 (native list integration):
    // not offered for new parts, but a part that already uses it still shows.
    ...(parts0(content).some(
      (part) =>
        (part.kind === "counter" || part.kind === "counters") &&
        part.counter.kind === "builtin",
    )
      ? [{ kind: "builtin" as const, name: "list-item" as const }]
      : []),
  ];
  const counterName = (ref: CounterRef) =>
    ref.kind === "builtin"
      ? "List item (built in)"
      : (definitions.find((definition) => definition.id === ref.id)?.name ??
        "Missing counter");
  const where = `${TARGET_LABELS[target] ?? target}${condition ? `, ${describeCondition(condition)}` : ""}`;

  const write = (next: PseudoContent | undefined) => {
    if (
      next?.kind === "parts" &&
      contentTextLength(next) > MAX_CONTENT_TEXT_LENGTH
    ) {
      setError(
        `Generated text is at most ${MAX_CONTENT_TEXT_LENGTH} characters in total.`,
      );
      return;
    }
    setError(undefined);
    setPseudoContent(ids, next);
  };
  const parts = content?.kind === "parts" ? content.parts : [];
  const writeParts = (nextParts: ContentPart[]) => {
    if (nextParts.length === 0) {
      write({ kind: "empty" });
      return;
    }
    const keepsGlyph = nextParts.some((part) => part.kind === "glyph");
    write({
      kind: "parts",
      parts: nextParts,
      ...(content?.kind === "parts" &&
      content.altText !== undefined &&
      keepsGlyph
        ? { altText: content.altText }
        : {}),
    });
  };
  const replacePart = (index: number, part: ContentPart) =>
    writeParts(parts.map((entry, at) => (at === index ? part : entry)));
  const movePart = (index: number, delta: number) => {
    const next = [...parts];
    const [moved] = next.splice(index, 1);
    next.splice(index + delta, 0, moved);
    writeParts(next);
  };
  const hasGlyph = parts.some((part) => part.kind === "glyph");
  const hasCounter = parts.some(
    (part) => part.kind === "counter" || part.kind === "counters",
  );
  const mode = mixed ? "mixed" : content === undefined ? "none" : content.kind;

  return (
    <InspectorSection label="Generated Content" defaultOpen>
      <p className="text-fg-secondary px-0.5 text-[11px]">
        Content of <span className="font-medium">{where}</span>.{" "}
        {target === "marker"
          ? // BC-17.6.1 (O15): WebKit computes ::marker content but doesn't render it.
            "Replaces the list marker. Safari keeps its standard marker (it doesn't show custom marker content); the marker's color and font still apply."
          : "Before and After appear only when they have content; choose Empty for a decorative box with no text."}
      </p>
      <div className="flex items-center justify-between gap-2">
        <label className="text-fg-secondary flex min-w-0 flex-1 flex-col gap-0.5 text-[11px]">
          Content
          <select
            aria-label="Generated content"
            className={selectClass}
            value={mode}
            onChange={(event) => {
              const value = event.target.value;
              if (value === "none") write(undefined);
              else if (value === "empty") write({ kind: "empty" });
              else if (value === "parts")
                write({
                  kind: "parts",
                  parts: [{ kind: "text", text: "Text" }],
                });
            }}
          >
            {mode === "mixed" && (
              <option value="mixed" disabled>
                Mixed
              </option>
            )}
            <option value="none">None (not set)</option>
            <option value="empty">Empty (decorative box)</option>
            <option value="parts">Text, symbols and counters</option>
          </select>
        </label>
        <InspectorResetButton
          onReset={() => write(undefined)}
          disabled={contents.every((entry) => entry === undefined)}
          label="Reset generated content"
        />
      </div>
      {mixed && (
        <p className="text-fg-secondary px-0.5 text-[11px]">
          The selected elements have different content. Choosing a value
          replaces it on all of them.
        </p>
      )}

      {content?.kind === "parts" && (
        <ol aria-label="Content parts" className="flex flex-col gap-1.5">
          {parts.map((part, index) => (
            <li
              key={index}
              className="border-line-subtle rounded-control-sm flex flex-col gap-1 border p-1.5"
            >
              <div className="flex items-center gap-1">
                <select
                  aria-label={`Part ${index + 1} type`}
                  className={selectClass}
                  value={part.kind}
                  onChange={(event) => {
                    const kind = PART_KINDS.find(
                      (entry) => entry.kind === event.target.value,
                    )?.kind;
                    const next = kind
                      ? defaultPart(kind, counterRefs)
                      : undefined;
                    if (next) replacePart(index, next);
                    else
                      setError(
                        "Create a counter first (Counters section), then choose it here.",
                      );
                  }}
                >
                  {PART_KINDS.map((entry) => (
                    <option key={entry.kind} value={entry.kind}>
                      {entry.label}
                    </option>
                  ))}
                </select>
                <span className="flex-1" />
                <button
                  type="button"
                  className={iconButton}
                  aria-label={`Move part ${index + 1} up`}
                  disabled={index === 0}
                  onClick={() => movePart(index, -1)}
                >
                  <ArrowUp className="size-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={iconButton}
                  aria-label={`Move part ${index + 1} down`}
                  disabled={index === parts.length - 1}
                  onClick={() => movePart(index, 1)}
                >
                  <ArrowDown className="size-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={iconButton}
                  aria-label={`Remove part ${index + 1}`}
                  onClick={() =>
                    writeParts(parts.filter((_entry, at) => at !== index))
                  }
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </button>
              </div>
              {part.kind === "text" && (
                <input
                  key={`${index}:${part.text}`}
                  aria-label={`Part ${index + 1} text`}
                  className={inputClass}
                  defaultValue={part.text}
                  maxLength={MAX_CONTENT_TEXT_LENGTH}
                  onBlur={(event) => {
                    const text = event.target.value;
                    if (text.length === 0)
                      setError(
                        "A text part needs at least one character (remove the part instead).",
                      );
                    else if (text !== part.text)
                      replacePart(index, { kind: "text", text });
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                  }}
                />
              )}
              {part.kind === "glyph" && (
                <div
                  role="radiogroup"
                  aria-label={`Part ${index + 1} symbol`}
                  className="grid grid-cols-6 gap-1"
                >
                  {GLYPH_IDS.map((glyph: GlyphId) => (
                    <button
                      key={glyph}
                      type="button"
                      role="radio"
                      aria-checked={part.glyph === glyph}
                      aria-label={GLYPH_LABELS[glyph]}
                      title={GLYPH_LABELS[glyph]}
                      onClick={() =>
                        replacePart(index, { kind: "glyph", glyph })
                      }
                      className={`rounded-control-sm border-line flex h-7 items-center justify-center border text-sm ${part.glyph === glyph ? "border-accent bg-surface-selected" : "hover:bg-surface-hover"}`}
                    >
                      <span aria-hidden="true">{CONTENT_GLYPHS[glyph]}</span>
                    </button>
                  ))}
                </div>
              )}
              {(part.kind === "counter" || part.kind === "counters") && (
                <div className="flex flex-col gap-1">
                  <select
                    aria-label={`Part ${index + 1} counter`}
                    className={selectClass}
                    value={refKey(part.counter)}
                    onChange={(event) => {
                      const ref = counterRefs.find(
                        (entry) => refKey(entry) === event.target.value,
                      );
                      if (ref) replacePart(index, { ...part, counter: ref });
                    }}
                  >
                    {!counterRefs.some(
                      (ref) => refKey(ref) === refKey(part.counter),
                    ) && (
                      <option value={refKey(part.counter)}>
                        {counterName(part.counter)}
                      </option>
                    )}
                    {counterRefs.map((ref) => (
                      <option key={refKey(ref)} value={refKey(ref)}>
                        {counterName(ref)}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label={`Part ${index + 1} numbering style`}
                    className={selectClass}
                    value={part.style.style}
                    onChange={(event) => {
                      const style = PREDEFINED_COUNTER_STYLES.find(
                        (entry) => entry === event.target.value,
                      );
                      if (style)
                        replacePart(index, {
                          ...part,
                          style: { kind: "predefined", style },
                        });
                    }}
                  >
                    {PREDEFINED_COUNTER_STYLES.map((style) => (
                      <option key={style} value={style}>
                        {COUNTER_STYLE_LABELS[style]}
                      </option>
                    ))}
                  </select>
                  {part.kind === "counters" && (
                    <input
                      key={`${index}:sep:${part.separator}`}
                      aria-label={`Part ${index + 1} separator`}
                      className={inputClass}
                      defaultValue={part.separator}
                      maxLength={MAX_CONTENT_TEXT_LENGTH}
                      placeholder="Separator, e.g. ."
                      onBlur={(event) => {
                        if (event.target.value !== part.separator)
                          replacePart(index, {
                            ...part,
                            separator: event.target.value,
                          });
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") event.currentTarget.blur();
                      }}
                    />
                  )}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      {content?.kind === "parts" && (
        <button
          type="button"
          disabled={parts.length >= MAX_CONTENT_PARTS}
          onClick={() => writeParts([...parts, { kind: "text", text: "Text" }])}
          className="rounded-control-sm border-line text-fg-primary hover:bg-surface-hover focus-visible:outline-accent flex h-7 items-center justify-center gap-1 border text-xs focus-visible:outline focus-visible:outline-2 disabled:opacity-40"
        >
          <Plus className="size-3.5" aria-hidden="true" /> Add part (
          {parts.length}/{MAX_CONTENT_PARTS})
        </button>
      )}
      {content?.kind === "parts" && hasGlyph && (
        <label className="text-fg-secondary flex flex-col gap-0.5 text-[11px]">
          Alternative text for symbols (empty: decorative)
          <input
            key={`alt:${content.altText ?? "∅"}`}
            aria-label="Alternative text"
            className={inputClass}
            defaultValue={content.altText ?? ""}
            maxLength={MAX_CONTENT_TEXT_LENGTH}
            placeholder="Leave empty for decorative symbols"
            onBlur={(event) => {
              const altText = event.target.value;
              if (altText !== (content.altText ?? ""))
                write({ ...content, altText });
            }}
          />
          <span className="text-fg-muted">
            Supported as progressive enhancement; browsers without it show the
            symbol and ignore this.
          </span>
        </label>
      )}
      {content?.kind === "parts" && (
        <p className="text-fg-muted px-0.5 text-[11px]">
          {contentTextLength(content)}/{MAX_CONTENT_TEXT_LENGTH} characters
        </p>
      )}
      {error && (
        <p role="alert" className="text-danger px-0.5 text-[11px]">
          {error}
        </p>
      )}
      <p className="text-fg-muted px-0.5 text-[11px]">
        {GUIDANCE} {hasCounter ? NUMBER_GUIDANCE : ""}{" "}
        {hasCounter ? EXTENDED_COUNTER_STYLE_NOTE : ""}
      </p>
    </InspectorSection>
  );
}
