"use client";

import { useId } from "react";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  HTML_DIR_VALUES,
  type HtmlDirValue,
} from "@/features/editor/types/logicalProperties";
import { findAncestorChain } from "@/features/editor/utils/findNodeById";
import { flowContextOf } from "@/features/editor/utils/flowContext";
import { getElementDisplayName } from "@/features/editor/utils/elementDisplayName";
import { InspectorPropertyRow } from "@/features/inspector/components/InspectorPropertyRow";
import { InspectorResetButton } from "@/features/inspector/components/InspectorResetButton";
import { InspectorSection } from "@/features/inspector/components/InspectorSection";

const DIR_LABELS: Record<HtmlDirValue, string> = {
  ltr: "Left to right",
  rtl: "Right to left",
  auto: "From the text (auto)",
};

/**
 * BC-17.4 — Component properties → Language & direction (P-2; BC-17.1.3
 * Report 1 §4.10.2): the HTML dir attribute. Content semantics, not
 * styling: it tells the browser and assistive technology the text's base
 * direction, travels with the element (copy, duplicate) but not with the
 * CSS clipboard, isn't style-locked, and is rendered as the dir attribute
 * on the Canvas, in Preview and in the export. Changing it never writes
 * CSS direction and never converts physical values to logical ones — it
 * only changes which physical side each logical side maps to (and so the
 * collision hints). Unset = inherited from the nearest ancestor.
 */
export function InspectorLanguageDirectionSection({
  node,
}: {
  node: EditorElementNode;
}) {
  const selectId = useId();
  const documentModel = useEditorStore((state) => state.document);
  const setElementDir = useEditorStore((state) => state.setElementDir);
  const ancestors = findAncestorChain(documentModel, node.id);
  const inherited = flowContextOf(
    {
      ...node,
      dir: undefined,
      typography: node.typography
        ? { ...node.typography, direction: undefined }
        : undefined,
    },
    ancestors,
  );
  const source = inherited.directionSourceId
    ? ancestors.find((ancestor) => ancestor.id === inherited.directionSourceId)
    : undefined;
  const inheritedText =
    inherited.direction === "content-dependent"
      ? "from the text"
      : inherited.direction === "rtl"
        ? "right to left"
        : "left to right";

  return (
    <InspectorSection label="Language & direction" defaultOpen>
      <InspectorPropertyRow
        label="Text direction (dir)"
        labelHtmlFor={selectId}
        variant="stack"
        help="The text's base direction (the HTML dir attribute). Use it for right-to-left languages such as Arabic or Hebrew. It also decides which side logical properties like margin-inline-start land on."
        state={node.dir ? "set" : "inherited"}
        reset={
          <InspectorResetButton
            onReset={() => setElementDir(node.id, undefined)}
            disabled={node.dir === undefined}
            label="Reset text direction"
          />
        }
      >
        <select
          id={selectId}
          value={node.dir ?? ""}
          onChange={(event) =>
            setElementDir(
              node.id,
              HTML_DIR_VALUES.find((value) => value === event.target.value),
            )
          }
          className="rounded-control-sm border-line bg-surface-panel text-fg-primary focus-visible:outline-accent h-7 w-full min-w-0 border px-1.5 text-xs focus-visible:outline focus-visible:outline-2"
        >
          <option value="">Inherit ({inheritedText})</option>
          {HTML_DIR_VALUES.map((value) => (
            <option key={value} value={value}>
              {DIR_LABELS[value]}
            </option>
          ))}
        </select>
      </InspectorPropertyRow>
      <p className="text-fg-secondary px-0.5 text-[11px]">
        {node.dir
          ? node.dir === "auto"
            ? "The browser picks the direction from the first strong character of the text, so which side is “start” depends on the content."
            : `This element and its contents read ${DIR_LABELS[node.dir].toLowerCase()}.`
          : `Inherited: ${inheritedText}${source ? ` from ${getElementDisplayName(source)}` : " (the page default)"}.`}
      </p>
    </InspectorSection>
  );
}
