"use client";

import {
  TypographyKeywordRow,
  TypographyNote,
  useTypographyEditing,
  TypographySubsection,
} from "@/features/inspector/components/InspectorTypographyControls";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  CSS_DIRECTION_VALUES,
  TEXT_ORIENTATION_VALUES,
  UNICODE_BIDI_VALUES,
  WRITING_MODE_VALUES,
} from "@/features/editor/types/logicalProperties";

const DIRECTION_LABELS = {
  ltr: "Left to right",
  rtl: "Right to left",
} as const;
const BIDI_LABELS = {
  normal: "Normal",
  embed: "Embed",
  isolate: "Isolate",
  "bidi-override": "Override",
  "isolate-override": "Isolate and override",
  plaintext: "Plain text (direction from content)",
} as const;
const WRITING_MODE_LABELS = {
  "horizontal-tb": "Horizontal (top to bottom)",
  "vertical-rl": "Vertical (right to left)",
  "vertical-lr": "Vertical (left to right)",
  "sideways-rl": "Sideways (rotated, right to left)",
  "sideways-lr": "Sideways (rotated, left to right)",
} as const;
const ORIENTATION_LABELS = {
  mixed: "Mixed (Latin rotated, CJK upright)",
  upright: "Upright",
  sideways: "Sideways",
} as const;

/**
 * BC-17.7.B — Typography → Direction & writing mode: the CSS direction,
 * unicode-bidi, writing-mode and text-orientation fields (in the model and
 * compiled since BC-17.2; controls since BC-17.7.B), behind their own
 * subsection because they change how the whole element lays out text.
 * Default-only (approved): the state-write boundary refuses them in a
 * state, and this subsection is not shown while a state is edited.
 * CSS direction is NOT the HTML dir attribute: dir says which language
 * direction the CONTENT has (Component properties → Language & direction —
 * prefer it for right-to-left text); CSS direction only changes the visual
 * layout. Neither edit changes the other.
 */
function DirectionContent({ nodes }: { nodes: readonly EditorElementNode[] }) {
  const edit = useTypographyEditing(nodes);
  return (
    <>
      <TypographyNote>
        For right-to-left content prefer Component properties → Language &
        direction (the HTML dir attribute, which also tells assistive
        technology). These CSS settings only change the visual layout, and
        logical sides (start/end) follow them.
      </TypographyNote>
      <TypographyKeywordRow
        edit={edit}
        field="direction"
        label="CSS direction"
        options={CSS_DIRECTION_VALUES.map((value) => ({
          value,
          label: DIRECTION_LABELS[value],
        }))}
        current={edit.shared("direction")}
        onSelect={(value) => edit.set("direction", value)}
      />
      <TypographyKeywordRow
        edit={edit}
        field="unicodeBidi"
        label="Bidirectional text"
        help="Isolate keeps this element's text from mixing with the text around it; Override forces the CSS direction on every character."
        options={UNICODE_BIDI_VALUES.map((value) => ({
          value,
          label: BIDI_LABELS[value],
        }))}
        current={edit.shared("unicodeBidi")}
        onSelect={(value) => edit.set("unicodeBidi", value)}
      />
      <TypographyKeywordRow
        edit={edit}
        field="writingMode"
        label="Writing mode"
        help="Vertical modes stack lines from right to left or left to right; sideways modes rotate all characters, including Chinese and Japanese."
        options={WRITING_MODE_VALUES.map((value) => ({
          value,
          label: WRITING_MODE_LABELS[value],
        }))}
        current={edit.shared("writingMode")}
        onSelect={(value) => edit.set("writingMode", value)}
      />
      <TypographyKeywordRow
        edit={edit}
        field="textOrientation"
        label="Text orientation"
        help="How characters stand in vertical writing modes."
        options={TEXT_ORIENTATION_VALUES.map((value) => ({
          value,
          label: ORIENTATION_LABELS[value],
        }))}
        current={edit.shared("textOrientation")}
        onSelect={(value) => edit.set("textOrientation", value)}
      />
    </>
  );
}

/** BC-17.7.B: the subsection, collapsed and unmounted until opened (or matched by a search). */
export function InspectorDirectionSection({
  nodes,
}: {
  nodes: readonly EditorElementNode[];
}) {
  return (
    <TypographySubsection
      label="Direction & writing mode"
      fields={["direction", "unicodeBidi", "writingMode", "textOrientation"]}
    >
      {() => <DirectionContent nodes={nodes} />}
    </TypographySubsection>
  );
}
