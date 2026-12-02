"use client";

import {
  isUnitIn,
  mapShared,
  TypographyColorRow,
  TypographyKeywordRow,
  TypographyLengthRow,
  TypographyNote,
  useTypographyEditing,
  type LengthOrKeyword,
  TypographySubsection,
} from "@/features/inspector/components/InspectorTypographyControls";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { TextLength } from "@/features/editor/types/sizing";
import {
  TEXT_DECORATION_STYLE_VALUES,
  TEXT_EMPHASIS_SHAPES,
  TEXT_UNDERLINE_POSITION_VALUES,
  type TextEmphasis,
} from "@/features/editor/types/typographyExtensions";
import type { CssUnit } from "@/features/editor/types/typography";

const TEXT_UNITS = ["px", "rem", "em", "%"] as const;
const TEXT_CSS_UNITS: readonly CssUnit[] = TEXT_UNITS;

const EMPHASIS_STYLES = [
  { value: "none", label: "None" },
  ...(["filled", "open"] as const).flatMap((fill) =>
    TEXT_EMPHASIS_SHAPES.map((shape) => ({
      value: `${fill} ${shape}`,
      label: `${fill === "filled" ? "Filled" : "Open"} ${shape.replace("-", " ")}`,
    })),
  ),
];
const EMPHASIS_POSITIONS = [
  { value: "over right", label: "Over (right in vertical text)" },
  { value: "over left", label: "Over (left in vertical text)" },
  { value: "under right", label: "Under (right in vertical text)" },
  { value: "under left", label: "Under (left in vertical text)" },
] as const;

function emphasisStyleFromOption(
  option: string,
): NonNullable<TextEmphasis["style"]> | undefined {
  if (option === "none") return { keyword: "none" };
  const [fill, shape] = option.split(" ");
  const knownShape = TEXT_EMPHASIS_SHAPES.find(
    (candidate) => candidate === shape,
  );
  if ((fill === "filled" || fill === "open") && knownShape)
    return { fill, shape: knownShape };
  return undefined;
}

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
 * BC-17.7.B — Typography → Decoration: decoration style, colour, thickness,
 * underline offset and position (the decoration LINE stays in the main
 * Typography rows), and text emphasis (style, colour, position; printed
 * with the -webkit- forms WebKit needs). Decorations follow native CSS
 * propagation: a decoration drawn by an ancestor paints across its
 * descendants' text; these fields style the element's own decoration.
 */
function TextDecorationContent({
  nodes,
}: {
  nodes: readonly EditorElementNode[];
}) {
  const edit = useTypographyEditing(nodes);
  const setPart = useEditorStore((state) => state.setElementsTypographyPart);
  const emphasis = edit.shared("textEmphasis");
  const emphasisPart = <K extends keyof TextEmphasis>(key: K) =>
    mapShared<TextEmphasis, NonNullable<TextEmphasis[K]>>(
      emphasis,
      (value) => value[key] ?? undefined,
    );
  const emphasisStyle = mapShared(emphasisPart("style"), (style) =>
    "keyword" in style ? style.keyword : `${style.fill} ${style.shape}`,
  );
  return (
    <>
      <TypographyKeywordRow
        edit={edit}
        field="textDecorationStyle"
        label="Decoration style"
        options={TEXT_DECORATION_STYLE_VALUES.map((value) => ({
          value,
          label: value.charAt(0).toUpperCase() + value.slice(1),
        }))}
        current={edit.shared("textDecorationStyle")}
        onSelect={(value) => edit.set("textDecorationStyle", value)}
      />
      <TypographyColorRow
        edit={edit}
        field="textDecorationColor"
        label="Decoration colour"
        current={edit.shared("textDecorationColor")}
        onCommit={(color) => edit.set("textDecorationColor", color)}
      />
      <TypographyLengthRow
        edit={edit}
        field="textDecorationThickness"
        label="Decoration thickness"
        units={TEXT_CSS_UNITS}
        signed={false}
        keywords={[
          { value: "auto", label: "Auto" },
          { value: "from-font", label: "From font" },
        ]}
        current={mapShared(edit.shared("textDecorationThickness"), textShape)}
        onCommit={(shape) => {
          if (shape.kind === "keyword")
            edit.set("textDecorationThickness", { keyword: shape.keyword });
          else {
            const length = textLength(shape);
            if (length) edit.set("textDecorationThickness", length);
          }
        }}
      />
      <TypographyLengthRow
        edit={edit}
        field="textUnderlineOffset"
        label="Underline offset"
        units={TEXT_CSS_UNITS}
        signed
        keywords={[{ value: "auto", label: "Auto" }]}
        current={mapShared(edit.shared("textUnderlineOffset"), textShape)}
        onCommit={(shape) => {
          if (shape.kind === "keyword")
            edit.set("textUnderlineOffset", { keyword: shape.keyword });
          else {
            const length = textLength(shape);
            if (length) edit.set("textUnderlineOffset", length);
          }
        }}
      />
      <TypographyKeywordRow
        edit={edit}
        field="textUnderlinePosition"
        label="Underline position"
        options={TEXT_UNDERLINE_POSITION_VALUES.map((value) => ({
          value,
          label: value.charAt(0).toUpperCase() + value.slice(1),
        }))}
        current={edit.shared("textUnderlinePosition")}
        onSelect={(value) => edit.set("textUnderlinePosition", value)}
      />
      {edit.allowed("textEmphasis") && (
        <>
          <TypographyNote>
            Emphasis marks are drawn next to each character — common in Chinese
            and Japanese text.
          </TypographyNote>
          <TypographyKeywordRow
            edit={edit}
            field="textEmphasis"
            label="Emphasis"
            options={EMPHASIS_STYLES}
            current={emphasisStyle}
            onSelect={(option) =>
              setPart(edit.ids, {
                field: "textEmphasis",
                patch: { style: emphasisStyleFromOption(option) },
              })
            }
          />
          <TypographyColorRow
            edit={edit}
            field="textEmphasis"
            label="Emphasis colour"
            current={emphasisPart("color")}
            onCommit={(color) =>
              setPart(edit.ids, { field: "textEmphasis", patch: { color } })
            }
          />
          <TypographyKeywordRow
            edit={edit}
            field="textEmphasis"
            label="Emphasis position"
            options={EMPHASIS_POSITIONS}
            current={emphasisPart("position")}
            onSelect={(position) =>
              setPart(edit.ids, { field: "textEmphasis", patch: { position } })
            }
          />
        </>
      )}
    </>
  );
}

/** BC-17.7.B: the subsection, collapsed and unmounted until opened (or matched by a search). */
export function InspectorTextDecorationSection({
  nodes,
}: {
  nodes: readonly EditorElementNode[];
}) {
  return (
    <TypographySubsection
      label="Decoration"
      fields={[
        "textDecorationStyle",
        "textDecorationColor",
        "textDecorationThickness",
        "textUnderlineOffset",
        "textUnderlinePosition",
        "textEmphasis",
      ]}
    >
      {() => <TextDecorationContent nodes={nodes} />}
    </TypographySubsection>
  );
}
