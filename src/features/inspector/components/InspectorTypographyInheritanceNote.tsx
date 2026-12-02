"use client";

import { useMemo } from "react";
import {
  selectStylingCondition,
  selectStylingTarget,
  useEditorStore,
} from "@/features/editor/stores/useEditorStore";
import { isTypographyBridgeContainer } from "@/features/editor/rules/typographyRules";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  findAncestorChain,
  findNodeById,
} from "@/features/editor/utils/findNodeById";
import { inheritedTypography } from "@/features/inspector/utils/typographyInheritance";

const FIELD_LABELS = {
  color: "Colour",
  fontFamily: "Font",
  fontStyle: "Style",
  letterSpacing: "Letter spacing",
  wordSpacing: "Word spacing",
  textTransform: "Transform",
  textAlign: "Alignment",
  lineHeight: "Line height",
} as const;

/**
 * BC-17.7.B (OD-3) — the Typography section's inheritance explanation.
 * On a container, list or dialog: what its typography passes to the text
 * inside it. On any other element: which of its unauthored values come from
 * which ancestor (inheritedTypography — model-based, never a measurement),
 * and which ancestor states change them. Display only.
 */
export function InspectorTypographyInheritanceNote({
  node,
}: {
  node: EditorElementNode;
}) {
  const documentModel = useEditorStore((state) => state.document);
  const condition = useEditorStore(selectStylingCondition);
  const target = useEditorStore(selectStylingTarget);
  const entries = useMemo(() => {
    if (target !== "element" || isTypographyBridgeContainer(node)) return [];
    const real = findNodeById(documentModel, node.id);
    if (!real) return [];
    const ancestors = [...findAncestorChain(documentModel, node.id)].reverse();
    return inheritedTypography(real, ancestors, condition);
  }, [documentModel, node, condition, target]);

  if (target !== "element") return null;
  if (isTypographyBridgeContainer(node))
    return (
      <p className="text-fg-secondary text-[11px] leading-snug">
        Colour, font, style, letter and word spacing, transform, alignment and
        line height set here reach the text inside this container, unless an
        element sets its own. Font size and weight don&apos;t: headings and
        paragraphs keep their own sizes.
      </p>
    );
  if (entries.length === 0) return null;
  return (
    <ul
      aria-label="Inherited typography"
      className="text-fg-secondary flex flex-col gap-0.5 text-[11px] leading-snug"
    >
      {entries.map((entry) => (
        <li key={entry.field}>
          <span className="text-fg-primary font-medium">
            {FIELD_LABELS[entry.field]}
          </span>
          {entry.source
            ? `: inherited from ${entry.source.name}`
            : ": built-in default"}
          {entry.conditional.length > 0 &&
            ` (changes with ${entry.conditional.join(", ")})`}
        </li>
      ))}
    </ul>
  );
}
