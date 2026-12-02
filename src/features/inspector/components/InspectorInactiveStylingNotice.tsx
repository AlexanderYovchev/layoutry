"use client";

import { useMemo } from "react";
import type { SectionSettingsKey } from "@/features/editor/commands/sectionSettingsCommands";
import {
  computeInactiveStyling,
  type InactiveField,
} from "@/features/editor/rules/inactiveStyling";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import { findAncestorChain } from "@/features/editor/utils/findNodeById";

/** The settings key that removes one inactive base field, where a plain removal is the whole fix. */
function discardKey(field: InactiveField): SectionSettingsKey | undefined {
  if (field.source.kind !== "base") return undefined;
  if (field.group === "spacing" && field.field === "marginLogical")
    return "marginLogical";
  if (field.group === "spacing" && field.field === "paddingLogical")
    return "paddingLogical";
  if (field.group === "border" && field.field === "borderLogical")
    return "borderLogical";
  if (field.group === "logicalSize") return "logicalSize";
  return undefined;
}

const FIELD_LABELS: Record<string, string> = {
  marginLogical: "Logical margins",
  lineClamp: "Line clamp",
  paddingLogical: "Logical padding",
  borderLogical: "Logical borders",
  insetLogical: "Logical offsets",
  logicalSize: "Logical sizes",
};

/**
 * BC-17.4 — the "Inactive styling" notice (BC-17.1.3 Report 1 §4.8, §5.6,
 * §7.3g). Inactive styling is valid, stored data that doesn't apply in the
 * element's current context (a Free child's logical size, a rule for the
 * other Progress variant…). It stays stored and comes back into effect
 * when the context does; it is never reset automatically and never shown
 * as an effective value. This lists what is affected and why, and offers
 * an explicit Discard (a normal, guarded, undoable write) where removing
 * the field is the whole fix. Inactive rules are removed by Reset all
 * styling.
 */
export function InspectorInactiveStylingNotice({
  node,
}: {
  node: EditorElementNode;
}) {
  const documentModel = useEditorStore((state) => state.document);
  const setElementsSettings = useEditorStore(
    (state) => state.setElementsSettings,
  );
  // Only rules and the context-governed foundation fields can be inactive: skip the ancestor walk otherwise.
  const mayBeInactive =
    node.styleRules !== undefined ||
    node.logicalSize !== undefined ||
    node.position?.insetLogical !== undefined ||
    node.spacing?.marginLogical !== undefined ||
    node.spacing?.paddingLogical !== undefined ||
    node.border?.borderLogical !== undefined ||
    // BC-17.7.B: a Default line clamp that can't apply here.
    node.typography?.lineClamp !== undefined;
  const inactive = useMemo(
    () =>
      mayBeInactive
        ? computeInactiveStyling(
            node,
            [...findAncestorChain(documentModel, node.id)].reverse(),
          )
        : { rules: [], fields: [] },
    [documentModel, node, mayBeInactive],
  );
  const count = inactive.rules.length + inactive.fields.length;
  if (count === 0) return null;

  return (
    <div
      role="status"
      aria-label="Inactive styling"
      className="border-line bg-surface-panel-secondary text-fg-secondary mx-3 my-2 flex flex-col gap-1 rounded-md border px-2.5 py-2 text-xs"
    >
      <p className="text-fg-primary font-medium">Inactive styling ({count})</p>
      <p className="text-[11px]">
        Kept, but not applied here. It applies again when the element&apos;s
        context allows it.
      </p>
      <ul className="flex flex-col gap-1">
        {inactive.fields.map((field, index) => {
          const key = discardKey(field);
          const name = field.field
            ? (FIELD_LABELS[field.field] ?? `${field.group}.${field.field}`)
            : (FIELD_LABELS[field.group] ?? field.group);
          return (
            <li
              key={`f-${index}`}
              className="flex items-start justify-between gap-2"
            >
              <span>
                <span className="text-fg-primary font-medium">{name}</span>:{" "}
                {field.message}
              </span>
              {key && (
                <button
                  type="button"
                  onClick={() => setElementsSettings([node.id], key, undefined)}
                  className="text-accent focus-visible:outline-accent shrink-0 text-[11px] hover:underline focus-visible:outline focus-visible:outline-2"
                >
                  Discard
                </button>
              )}
            </li>
          );
        })}
        {inactive.rules.map((rule) => (
          <li key={rule.ruleId}>
            <span className="text-fg-primary font-medium">Rule</span>:{" "}
            {rule.message} (Reset all styling removes it.)
          </li>
        ))}
      </ul>
    </div>
  );
}
