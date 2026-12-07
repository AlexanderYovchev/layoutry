"use client";

import { useMemo } from "react";
// A pure canvas module (the Inspector import boundary): the simulation's own targets.
import {
  createNodeIndex,
  forcedStateTargets,
} from "@/features/canvas/styling/forcedStateTargets";
import {
  selectStylingCondition,
  selectStylingTarget,
  useEditorStore,
} from "@/features/editor/stores/useEditorStore";
import { isTypographyBridgeContainer } from "@/features/editor/rules/typographyRules";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  inheritedTypography,
  sameAttribution,
  type InheritedTypography,
} from "@/features/inspector/utils/typographyInheritance";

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

/** One attribution as text (B-QA-03): the winning source and its condition, then what may replace it. */
function describe(entry: InheritedTypography): string {
  const condition = (label: string) =>
    label === "Default" ? "" : `, ${label}`;
  let text: string;
  switch (entry.kind) {
    case "local":
      text = `from this element (${entry.source?.condition ?? "Default"})`;
      break;
    case "bridge":
      text = `inherited from ${entry.source?.name ?? ""}${condition(entry.source?.condition ?? "Default")}${entry.via ? ` through ${entry.via.name}` : ""}`;
      break;
    case "native":
      text = `inherited from ${entry.source?.name ?? ""}${condition(entry.source?.condition ?? "Default")} (plain CSS inheritance)`;
      break;
    case "built-in":
      text = "built-in default";
      break;
    case "unknown":
      text =
        "can't be determined here (a state that depends on the page's content may set it)";
      break;
  }
  const changes = [
    ...entry.ownConditional.map((label) => `this element's ${label}`),
    ...entry.conditional,
  ];
  return changes.length > 0
    ? `${text} (changes with ${changes.join(", ")})`
    : text;
}

/**
 * BC-17.7.B (OD-3) / B.1 (B-QA-03) — the Typography section's inheritance
 * explanation. On a container, list or dialog: what its typography passes
 * to the text inside it. On any other element: where each bridge-field
 * value it doesn't set in the edited rule comes from (inheritedTypography —
 * the model's own cascade, never a measurement): this element's other
 * source, an ancestor through the bridge or plain inheritance, the built-in
 * default, or Unknown; and which states change it. In a multi-selection
 * every selected element is resolved: a field whose source differs reads
 * "differs between the selected elements" — never one element's source
 * presented as shared. Display only.
 */
export function InspectorTypographyInheritanceNote({
  node,
}: {
  node: EditorElementNode;
}) {
  const documentModel = useEditorStore((state) => state.document);
  const condition = useEditorStore(selectStylingCondition);
  const target = useEditorStore(selectStylingTarget);
  const selectionIds = useEditorStore((state) => state.selection.ids);
  const ids = useMemo(
    () => (selectionIds.includes(node.id) ? selectionIds : [node.id]),
    [selectionIds, node.id],
  );
  const { entries, containers } = useMemo(() => {
    if (target !== "element") return { entries: [], containers: 0 };
    // B1-QA-06: one document walk for every lookup below (not one per selected element).
    const index = createNodeIndex(documentModel);
    const reals = ids
      .map((id) => index.node(id))
      .filter((real): real is EditorElementNode => real !== undefined);
    const containerCount = reals.filter(isTypographyBridgeContainer).length;
    if (containerCount > 0) return { entries: [], containers: containerCount };
    // B1-QA-02: the states Design really shows (the simulation's own targets for this selection).
    const forced = forcedStateTargets(
      documentModel,
      selectionIds,
      condition,
      index,
    );
    const perNode = reals.map((real) =>
      inheritedTypography(real, index.ancestors(real.id), condition, forced),
    );
    const fields = [
      ...new Set(perNode.flatMap((list) => list.map((entry) => entry.field))),
    ];
    return {
      entries: fields.map((field) => {
        const each = perNode.map((list) =>
          list.find((entry) => entry.field === field),
        );
        const shared = each.every((entry) => sameAttribution(entry, each[0]));
        return { field, text: shared && each[0] ? describe(each[0]) : null };
      }),
      containers: 0,
    };
  }, [documentModel, ids, selectionIds, condition, target]);

  if (target !== "element") return null;
  if (containers > 0)
    return (
      <p className="text-fg-secondary text-[11px] leading-snug">
        Colour, font, style, letter and word spacing, transform, alignment and
        line height set here reach the text inside{" "}
        {containers > 1 || ids.length > 1 ? "a container" : "this container"},
        unless an element sets its own. Font size and weight don&apos;t:
        headings and paragraphs keep their own sizes.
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
          {": "}
          {entry.text ?? "differs between the selected elements"}
        </li>
      ))}
    </ul>
  );
}
