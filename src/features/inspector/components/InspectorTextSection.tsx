"use client";

import { InspectorNumericValueControl } from "@/features/inspector/components/InspectorNumericValueControl";
import { InspectorPropertyRow } from "@/features/inspector/components/InspectorPropertyRow";
import {
  isUnitIn,
  mapShared,
  sharedPlaceholder,
  rowState,
  TypographyKeywordRow,
  TypographyLengthRow,
  TypographyNote,
  TypographyResetButton,
  useTypographyEditing,
  type LengthOrKeyword,
  TypographySubsection,
} from "@/features/inspector/components/InspectorTypographyControls";
import {
  selectStylingCondition,
  selectStylingTarget,
  useEditorStore,
} from "@/features/editor/stores/useEditorStore";
import { lineClampApplicability } from "@/features/editor/rules/typographyRules";
// A deep import of one pure canvas module, as stateEffectiveStyling does: the Inspector explains the
// clamp with exactly the guards the compiler prints (B-QA-02).
import { lineClampCombinationsOf } from "@/features/canvas/styling/lineClampCascade";
import {
  describeCondition,
  findConditionRule,
} from "@/features/editor/commands/stateStylingCommands";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import type { EditorElementNode } from "@/features/editor/types/document";
import type {
  StyleCondition,
  StyleTargetId,
} from "@/features/editor/types/styleRules";
import type { TextLength } from "@/features/editor/types/sizing";
import {
  HYPHENS_VALUES,
  LINE_BREAK_VALUES,
  MAX_LINE_CLAMP,
  OVERFLOW_WRAP_VALUES,
  TEXT_OVERFLOW_VALUES,
  TEXT_TRANSFORM_VALUES,
  TEXT_WRAP_VALUES,
  VERTICAL_ALIGN_KEYWORDS,
  WHITE_SPACE_VALUES,
  WORD_BREAK_VALUES,
} from "@/features/editor/types/typographyExtensions";
import type { CssUnit } from "@/features/editor/types/typography";

/** The units a TextLength takes (text indent, word spacing, vertical-align). */
const TEXT_UNITS = ["px", "rem", "em", "%"] as const;
const TEXT_CSS_UNITS: readonly CssUnit[] = TEXT_UNITS;

function label(value: string): string {
  return value
    .split("-")
    .map((part, index) =>
      index === 0 ? part.charAt(0).toUpperCase() + part.slice(1) : part,
    )
    .join(" ");
}
function optionsOf<V extends string>(
  values: readonly V[],
  labels: Partial<Record<V, string>> = {},
): { value: V; label: string }[] {
  return values.map((value) => ({
    value,
    label: labels[value] ?? label(value),
  }));
}

/** A TextLength or a keyword object as a length-row value. */
function textShape<K extends string>(
  value: TextLength | { keyword: K },
): LengthOrKeyword<K> {
  return "keyword" in value
    ? { kind: "keyword", keyword: value.keyword }
    : { kind: "length", value: value.value, unit: value.unit };
}
function textLength(shape: {
  value: number;
  unit: string;
}): TextLength | undefined {
  return isUnitIn(TEXT_UNITS, shape.unit)
    ? { value: shape.value, unit: shape.unit }
    : undefined;
}

/**
 * BC-17.7.B — the Typography → Text subsection: text transform, word
 * spacing, text indent, white space, wrapping (wrap / nowrap / balance /
 * pretty / stable), overflow with the ellipsis preset, line clamp,
 * hyphenation, word breaking, overflow wrap, line breaking and vertical
 * alignment. Several elements at once (atomic, one Undo step), in the
 * selected state or pseudo-element (their allow-lists decide the rows).
 */
/**
 * B1-QA-01: for the edited clamp source (Default or the edited state's rule),
 * whether any combination of the compiler's plan can render it, and the
 * states whose non-block display can stop it.
 */
function explainClamp(
  nodes: readonly EditorElementNode[],
  condition: StyleCondition | null,
  /** BC-17.7.B.2: the element, or the ::before / ::after generated box. */
  target: StyleTargetId,
): { never: boolean; blockedBy: string[] } {
  let never = false;
  const blockedBy = new Set<string>();
  for (const node of nodes) {
    if (lineClampApplicability(node, target).status !== "applicable") continue;
    const source =
      target === "element"
        ? condition === null
          ? null
          : findConditionRule(node, condition)
        : findConditionRule(node, condition ?? {}, target);
    if (source === undefined) continue;
    const combinations = lineClampCombinationsOf(node, source, target);
    if (combinations.length === 0) never = true;
    for (const combination of combinations)
      for (const guard of combination.guards)
        if (guard.groups.display?.display !== "block")
          blockedBy.add(describeCondition(guard.condition));
  }
  return { never, blockedBy: [...blockedBy] };
}

function TextContent({ nodes }: { nodes: readonly EditorElementNode[] }) {
  const edit = useTypographyEditing(nodes);
  const applyEllipsis = useEditorStore(
    (state) => state.applyTextEllipsisPreset,
  );
  const condition = useEditorStore(selectStylingCondition);
  const target = useEditorStore(selectStylingTarget);
  const documentModel = useEditorStore((state) => state.document);
  // The real elements (a state's projected node carries the state's groups in place of Default's).
  const sources = nodes.map(
    (node) => findNodeById(documentModel, node.id) ?? node,
  );

  const wordSpacing = mapShared(edit.shared("wordSpacing"), textShape);
  const textIndent = mapShared(edit.shared("textIndent"), textShape);
  const verticalAlign = mapShared(edit.shared("verticalAlign"), textShape);
  const lineClamp = edit.shared("lineClamp");
  const clampReasons = [
    ...new Set(
      sources
        .map((node) => lineClampApplicability(node, target))
        .filter((result) => result.status !== "applicable")
        .map((result) => ("reason" in result ? result.reason : "")),
    ),
  ];
  // B1-QA-01: the edited clamp follows the winning display — name the states whose
  // non-block display stops it, or say it never applies (the compiler's own plan).
  const clampExplanation = edit.authored("lineClamp")
    ? explainClamp(sources, condition, target)
    : { never: false, blockedBy: [] };

  return (
    <>
      <TypographyKeywordRow
        edit={edit}
        field="textTransform"
        label="Transform"
        options={optionsOf(TEXT_TRANSFORM_VALUES, {
          "full-width": "Full width (Firefox only)",
        })}
        current={edit.shared("textTransform")}
        onSelect={(value) => edit.set("textTransform", value)}
      />
      <TypographyLengthRow
        edit={edit}
        field="wordSpacing"
        label="Word spacing"
        units={TEXT_CSS_UNITS}
        signed
        keywords={[{ value: "normal", label: "Normal" }]}
        current={wordSpacing}
        onCommit={(shape) => {
          if (shape.kind === "keyword")
            edit.set("wordSpacing", { keyword: shape.keyword });
          else {
            const length = textLength(shape);
            if (length) edit.set("wordSpacing", length);
          }
        }}
      />
      <TypographyLengthRow
        edit={edit}
        field="textIndent"
        label="Indent"
        help="Indents the first line; a negative value creates a hanging first line."
        units={TEXT_CSS_UNITS}
        signed
        current={textIndent}
        onCommit={(shape) => {
          const length =
            shape.kind === "length" ? textLength(shape) : undefined;
          if (length) edit.set("textIndent", length);
        }}
      />
      <TypographyKeywordRow
        edit={edit}
        field="whiteSpace"
        label="White space"
        options={optionsOf(WHITE_SPACE_VALUES, { nowrap: "No wrap" })}
        current={edit.shared("whiteSpace")}
        onSelect={(value) => edit.set("whiteSpace", value)}
      />
      <TypographyKeywordRow
        edit={edit}
        field="textWrap"
        label="Wrap"
        help="Balance evens out line lengths (Chrome, Firefox, Safari). Pretty avoids a lone word on the last line where the browser finds it worthwhile (Safari; Chrome only for some paragraphs; Firefox wraps normally). Stable shows no change by itself: it keeps earlier lines in place while the text is edited."
        options={optionsOf(TEXT_WRAP_VALUES, { nowrap: "No wrap" })}
        current={edit.shared("textWrap")}
        onSelect={(value) => edit.set("textWrap", value)}
      />
      {edit.allowed("textOverflow") && (
        <div className="flex flex-col gap-1.5">
          <TypographyKeywordRow
            edit={edit}
            field="textOverflow"
            label="Overflow"
            help="Ellipsis only shows when the text can't wrap and the box clips it. Use “Truncate with ellipsis” to set all three."
            options={optionsOf(TEXT_OVERFLOW_VALUES)}
            current={edit.shared("textOverflow")}
            onSelect={(value) => edit.set("textOverflow", value)}
          />
          <button
            type="button"
            onClick={() => applyEllipsis(edit.ids)}
            className="border-line bg-surface-panel text-fg-secondary hover:border-line-strong hover:text-fg-primary focus-visible:outline-accent self-start rounded-full border px-2.5 py-1 text-[11px] font-medium focus-visible:outline focus-visible:outline-2"
          >
            Truncate with ellipsis
          </button>
        </div>
      )}
      {edit.allowed("lineClamp") && (
        <InspectorPropertyRow
          label="Line clamp"
          variant="stack"
          help={[
            "Shows at most this many lines, ending with an ellipsis.",
            edit.note("lineClamp"),
          ]
            .filter(Boolean)
            .join(" ")}
          state={rowState(lineClamp, edit.authored("lineClamp"))}
          reset={
            <TypographyResetButton
              edit={edit}
              field="lineClamp"
              label="Line clamp"
            />
          }
        >
          <InspectorNumericValueControl
            ariaLabel="Line clamp"
            value={
              lineClamp.kind === "same" ? (lineClamp.value ?? "auto") : "auto"
            }
            keywordPlaceholder={
              lineClamp.kind === "same" ? "None" : sharedPlaceholder(lineClamp)
            }
            allowAuto
            min={1}
            max={MAX_LINE_CLAMP}
            step={1}
            onCommit={(next) => {
              if (next === "auto") edit.reset("lineClamp");
              else if (
                Number.isInteger(next) &&
                next >= 1 &&
                next <= MAX_LINE_CLAMP
              )
                edit.set("lineClamp", next);
            }}
          />
        </InspectorPropertyRow>
      )}
      {edit.allowed("lineClamp") && clampReasons.length > 0 && (
        <TypographyNote>{clampReasons.join(" ")}</TypographyNote>
      )}
      {edit.allowed("lineClamp") && clampExplanation.never && (
        <TypographyNote>
          This clamp never applies: whenever it matches, a display other than
          Block wins.
        </TypographyNote>
      )}
      {edit.allowed("lineClamp") &&
        !clampExplanation.never &&
        clampExplanation.blockedBy.length > 0 && (
          <TypographyNote>
            {`The clamp isn't applied while ${clampExplanation.blockedBy.join(" or ")} wins the display (a display other than Block; no clamp styling remains). It applies whenever a Block display wins.`}
          </TypographyNote>
        )}
      <TypographyKeywordRow
        edit={edit}
        field="hyphens"
        label="Hyphens"
        help="Automatic hyphenation needs the text's language (Language & direction) and a dictionary in the browser (Chrome and Firefox; Safari on Windows has none)."
        options={optionsOf(HYPHENS_VALUES)}
        current={edit.shared("hyphens")}
        onSelect={(value) => edit.set("hyphens", value)}
      />
      <TypographyKeywordRow
        edit={edit}
        field="wordBreak"
        label="Word break"
        options={optionsOf(WORD_BREAK_VALUES)}
        current={edit.shared("wordBreak")}
        onSelect={(value) => edit.set("wordBreak", value)}
      />
      <TypographyKeywordRow
        edit={edit}
        field="overflowWrap"
        label="Overflow wrap"
        options={optionsOf(OVERFLOW_WRAP_VALUES)}
        current={edit.shared("overflowWrap")}
        onSelect={(value) => edit.set("overflowWrap", value)}
      />
      <TypographyKeywordRow
        edit={edit}
        field="lineBreak"
        label="Line break"
        help="Line-breaking strictness, mainly for Chinese and Japanese text."
        options={optionsOf(LINE_BREAK_VALUES)}
        current={edit.shared("lineBreak")}
        onSelect={(value) => edit.set("lineBreak", value)}
      />
      <TypographyLengthRow
        edit={edit}
        field="verticalAlign"
        label="Vertical align"
        help="Aligns inline content (and table cells) relative to the line."
        units={TEXT_CSS_UNITS}
        signed
        keywords={optionsOf(VERTICAL_ALIGN_KEYWORDS)}
        current={verticalAlign}
        onCommit={(shape) => {
          if (shape.kind === "keyword")
            edit.set("verticalAlign", { keyword: shape.keyword });
          else {
            const length = textLength(shape);
            if (length) edit.set("verticalAlign", length);
          }
        }}
      />
    </>
  );
}

/** BC-17.7.B: the subsection, collapsed and unmounted until opened (or matched by a search). */
export function InspectorTextSection({
  nodes,
}: {
  nodes: readonly EditorElementNode[];
}) {
  return (
    <TypographySubsection
      label="Text"
      fields={[
        "textTransform",
        "wordSpacing",
        "textIndent",
        "whiteSpace",
        "textWrap",
        "textOverflow",
        "lineClamp",
        "hyphens",
        "wordBreak",
        "overflowWrap",
        "lineBreak",
        "verticalAlign",
      ]}
    >
      {() => <TextContent nodes={nodes} />}
    </TypographySubsection>
  );
}
