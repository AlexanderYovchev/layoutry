"use client";

import { ChevronRight } from "lucide-react";
import { useId, useMemo, type ReactNode } from "react";
import {
  convertSectionForNodes,
  type LogicalSection,
} from "@/features/editor/commands/logicalConversionCommands";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  describeFlowContext,
  resolveFlowContext,
} from "@/features/editor/utils/flowContext";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import { getElementDisplayName } from "@/features/editor/utils/elementDisplayName";
import { InspectorHelpButton } from "@/features/inspector/components/InspectorHelpButton";
import { useInspectorSearchMatches } from "@/features/inspector/components/InspectorSearchContext";
import { useInspectorPreferencesStore } from "@/features/inspector/stores/useInspectorPreferencesStore";
import { INSPECTOR_FIELDS } from "@/features/inspector/utils/inspectorFieldIndex";
import { cn } from "@/lib/utils";

interface InspectorLogicalDisclosureProps {
  section: LogicalSection;
  /** The element whose flow context is described (the shown element). */
  node: EditorElementNode;
  /** Every element the conversion applies to (the shown one, or a fan-out's selection). */
  ids: readonly string[];
  /** Whether the section already holds logical values: then the logical fields are always shown. */
  hasLogicalValues: boolean;
  /** The subsection id the logical fields belong to (search matches on them reveal the disclosure). */
  subsections: readonly string[];
  children: ReactNode;
}

const HELP =
  "Logical sides follow the writing direction instead of the screen: inline start is the left in left-to-right text and the right in right-to-left text. Opening this only shows the fields; nothing is converted. Inside one element, a logical value wins over the physical side it maps to.";

/**
 * BC-17.4 — the per-section "Logical sides" disclosure (P-2; BC-17.1.3
 * Report 1 §4.10.5) on Spacing, Size and Border & Corners. Physical
 * controls stay the default presentation; this reveals the logical twins.
 *
 * Opening or closing it is viewer UI state only (useInspectorPreferences-
 * Store): it never writes the document, never converts or deletes a
 * value, never adds history and never marks the project modified. A
 * section that already holds logical values shows them regardless (an
 * authored value is never hidden). A search that matches a logical field
 * reveals it temporarily, without touching the remembered choice.
 *
 * The explicit Convert to logical / Convert to physical commands live
 * here: dry-run first (convertSectionForNodes is pure), so a refusal is
 * explained before anything is written.
 */
export function InspectorLogicalDisclosure({
  section,
  node,
  ids,
  hasLogicalValues,
  subsections,
  children,
}: InspectorLogicalDisclosureProps) {
  const regionId = useId();
  const remembered = useInspectorPreferencesStore(
    (state) => state.logical[section] ?? false,
  );
  const setLogicalOpen = useInspectorPreferencesStore(
    (state) => state.setLogicalOpen,
  );
  const matches = useInspectorSearchMatches();
  const searchReveals =
    matches !== null &&
    INSPECTOR_FIELDS.some(
      (field) =>
        field.logical &&
        subsections.includes(field.subsection) &&
        matches.has(field.id),
    );
  const open = remembered || hasLogicalValues || searchReveals;
  const forced = hasLogicalValues || searchReveals;

  return (
    <div className="rounded-control border-line-subtle bg-surface-panel-secondary/40 flex flex-col gap-2 border px-2 py-1.5">
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={regionId}
          aria-disabled={forced && open ? true : undefined}
          onClick={() => {
            if (forced && open) return;
            setLogicalOpen(section, !remembered);
          }}
          className={cn(
            "rounded-control-sm text-fg-secondary hover:text-fg-primary focus-visible:outline-accent flex min-w-0 flex-1 items-center gap-1 px-1 py-0.5 text-left text-xs font-medium focus-visible:outline focus-visible:outline-2",
            forced && open && "cursor-default",
          )}
        >
          <ChevronRight
            aria-hidden="true"
            className={cn(
              "ease-studio size-3.5 shrink-0 transition-transform duration-150 motion-reduce:transition-none",
              open && "rotate-90",
            )}
          />
          <span className="truncate">Logical sides</span>
        </button>
        <InspectorHelpButton help={HELP} />
      </div>
      {forced && open && (
        <p className="text-fg-muted px-1 text-[11px]">
          {hasLogicalValues
            ? "Shown because this section has logical values."
            : "Shown because it matches your search."}
        </p>
      )}
      <div
        id={regionId}
        role="group"
        aria-label="Logical sides"
        hidden={!open}
        className="flex flex-col gap-2"
      >
        {open && (
          <>
            <FlowContextLine node={node} ids={ids} />
            {children}
            <LogicalConversion section={section} ids={ids} />
          </>
        )}
      </div>
    </div>
  );
}

function FlowContextLine({
  node,
  ids,
}: {
  node: EditorElementNode;
  ids: readonly string[];
}) {
  const documentModel = useEditorStore((state) => state.document);
  const context = resolveFlowContext(documentModel, node);
  // BC-17.4.1: a multi-selection whose elements flow differently says so (each element maps by its own context).
  if (ids.length > 1) {
    const descriptions = new Set(
      ids.map((id) => {
        const entry = findNodeById(documentModel, id);
        return entry
          ? describeFlowContext(resolveFlowContext(documentModel, entry))
          : "";
      }),
    );
    if (descriptions.size > 1)
      return (
        <p className="text-fg-muted px-1 text-[11px]">
          Writing directions differ across the selection (
          {[...descriptions].join("; ")}): each element maps logical sides by
          its own direction.
        </p>
      );
  }
  const source = context.directionSourceId
    ? findNodeById(documentModel, context.directionSourceId)
    : undefined;
  const from = source
    ? source.id === node.id
      ? "this element"
      : getElementDisplayName(source)
    : "the default";
  return (
    <p className="text-fg-muted px-1 text-[11px]">
      Writing direction: {describeFlowContext(context)}
      {source
        ? ` (from ${from}'s ${context.directionSource === "css" ? "CSS direction" : "dir attribute"})`
        : " (default)"}
      .
    </p>
  );
}

function LogicalConversion({
  section,
  ids,
}: {
  section: LogicalSection;
  ids: readonly string[];
}) {
  const documentModel = useEditorStore((state) => state.document);
  const convertLogicalSection = useEditorStore(
    (state) => state.convertLogicalSection,
  );
  const toLogical = useMemo(
    () => convertSectionForNodes(documentModel, ids, section, "toLogical"),
    [documentModel, ids, section],
  );
  const toPhysical = useMemo(
    () => convertSectionForNodes(documentModel, ids, section, "toPhysical"),
    [documentModel, ids, section],
  );
  const blocked = [toLogical, toPhysical].find(
    (result) => result.status === "blocked",
  );

  return (
    <div className="border-line-subtle flex flex-col gap-1 border-t pt-1.5">
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          disabled={toLogical.status !== "converted"}
          title={
            toLogical.status === "converted"
              ? "Moves the physical values to the logical sides they render on (one Undo step)."
              : toLogical.message
          }
          onClick={() => convertLogicalSection(ids, section, "toLogical")}
          className="rounded-control-sm border-line bg-surface-panel text-fg-primary hover:bg-surface-hover focus-visible:outline-accent border px-2 py-1 text-[11px] font-medium focus-visible:outline focus-visible:outline-2 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Convert to logical
        </button>
        <button
          type="button"
          disabled={toPhysical.status !== "converted"}
          title={
            toPhysical.status === "converted"
              ? "Moves the logical values to the physical sides they render on (one Undo step)."
              : toPhysical.message
          }
          onClick={() => convertLogicalSection(ids, section, "toPhysical")}
          className="rounded-control-sm border-line bg-surface-panel text-fg-primary hover:bg-surface-hover focus-visible:outline-accent border px-2 py-1 text-[11px] font-medium focus-visible:outline focus-visible:outline-2 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Convert to physical
        </button>
      </div>
      {blocked && blocked.status === "blocked" && (
        <p className="text-fg-muted px-1 text-[11px]">{blocked.message}</p>
      )}
    </div>
  );
}
