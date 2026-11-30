"use client";

import { ChevronDown } from "lucide-react";
import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { StyleGroupKey } from "@/features/editor/types/styleClipboard";
import type {
  StyleCondition,
  StyleTargetId,
} from "@/features/editor/types/styleRules";
import { InspectorCategoryContext } from "@/features/inspector/components/InspectorCategoryContext";
import { InspectorHelpButton } from "@/features/inspector/components/InspectorHelpButton";
import { InspectorPropertyStateDot } from "@/features/inspector/components/InspectorPropertyStateDot";
import { InspectorResetButton } from "@/features/inspector/components/InspectorResetButton";
import { InspectorSectionCssMenu } from "@/features/inspector/components/InspectorSectionCssMenu";
import type { InspectorCategoryDescriptor } from "@/features/inspector/types/inspectorCategories";

/** Whether the category holds authored styling for the selection: on none, on some, or on every element. */
export type CategoryModified = "none" | "some" | "all";

interface InspectorCategoryProps {
  category: InspectorCategoryDescriptor;
  /** The viewer's remembered expansion (or a search's temporary reveal). */
  expanded: boolean;
  onToggle: (expanded: boolean) => void;
  modified: CategoryModified;
  /** The selected elements a category reset applies to. */
  ids: readonly string[];
  /** The category's CSS groups the selection actually shows (the category Reset acts on these). */
  groups: readonly StyleGroupKey[];
  /**
   * Whether the header carries the category's Copy/Paste CSS menu: for a
   * category spanning several groups, or one whose only subsection merges
   * into it. Otherwise the single subsection's own menu is the one (never
   * two menus with the same name).
   */
  showCssMenu: boolean;
  /** A style lock covers the selection: no reset or CSS menu (the sections are disabled too). */
  locked: boolean;
  /** Only while searching: the header says so, and toggling doesn't touch the remembered preference. */
  searching?: boolean;
  /** BC-17.5: the styling condition being edited (null = Default): the category Reset clears this state's groups only. */
  condition?: StyleCondition | null;
  /** BC-17.6: the styling target being edited: the category Reset clears that target's groups only. */
  target?: StyleTargetId;
  children: ReactNode;
}

/**
 * BC-17.4 — one styling category of the unified Inspector (O3; BC-17.1.3
 * Report 1 §7.3d–e): a heading button that expands/collapses it (its
 * aria-expanded state announced), the modified indicator, help, the
 * category's Copy/Paste CSS menu and its Reset.
 *
 * Collapsed contents are NOT mounted (lazy): no control of a closed
 * category renders, subscribes or measures. Every control that owns a
 * live edit resolves it on unmount by its established contract (text and
 * numeric sessions commit, a gradient-stop drag cancels, a slider or a
 * shadow-layer drag commits), so collapsing mid-edit never leaves an open
 * transaction or a temporary override.
 */
export function InspectorCategory({
  category,
  expanded,
  onToggle,
  modified,
  ids,
  groups,
  showCssMenu,
  locked,
  searching = false,
  condition = null,
  target = "element",
  children,
}: InspectorCategoryProps) {
  const headerId = useId();
  const panelId = useId();
  const resetStyling = useEditorStore((state) => state.resetStyling);
  const showActions = !locked && groups.length > 0;

  return (
    <section
      aria-labelledby={headerId}
      data-inspector-category={category.id}
      className="border-line-subtle overflow-x-clip border-b"
    >
      <h3 className="flex items-center">
        <button
          id={headerId}
          type="button"
          aria-expanded={expanded}
          aria-controls={panelId}
          onClick={() => onToggle(!expanded)}
          className="group/category text-fg-primary ease-studio hover:bg-surface-hover focus-visible:outline-accent active:bg-surface-selected flex min-w-0 flex-1 items-center gap-2 px-3 py-2.5 text-left text-[13px] font-semibold transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2"
        >
          <span className="min-w-0 truncate">{category.label}</span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "text-fg-muted ease-studio group-hover/category:text-fg-secondary ml-auto size-4 shrink-0 transition-[transform,color] duration-200 motion-reduce:transition-none",
              !expanded && "-rotate-90",
            )}
          />
        </button>
        <div className="flex shrink-0 items-center gap-1 pr-2">
          {/* Outside the button, so the button's accessible name stays the category's name. */}
          {modified !== "none" && (
            <span
              className="flex items-center px-0.5"
              data-category-modified={modified}
            >
              <InspectorPropertyStateDot
                state={modified === "all" ? "set" : "mixed"}
              />
              <span className="sr-only">
                {modified === "all"
                  ? `${category.label} has authored styling`
                  : `${category.label} has authored styling on some selected elements`}
              </span>
            </span>
          )}
          {searching && (
            <span className="text-fg-muted text-[10px] font-medium">Match</span>
          )}
          <InspectorHelpButton help={category.help} />
          {showActions && (
            <InspectorResetButton
              onReset={() =>
                resetStyling(ids, { kind: "groups", groups, condition, target })
              }
              disabled={modified === "none"}
              label={`Reset ${category.label}`}
              title={`Reset ${category.label}: removes this category's styling from the ${ids.length > 1 ? "selected elements" : "element"} (one Undo step).`}
            />
          )}
          {showActions &&
            showCssMenu &&
            (groups.length === 1 ? (
              <InspectorSectionCssMenu group={groups[0]} />
            ) : (
              <InspectorSectionCssMenu groups={groups} label={category.label} />
            ))}
        </div>
      </h3>
      {/* The panel element always exists (aria-controls must resolve); its contents mount only while expanded. */}
      <div
        id={panelId}
        role="region"
        aria-labelledby={headerId}
        hidden={!expanded}
        className="flex flex-col"
      >
        {expanded && (
          <InspectorCategoryContext.Provider
            value={{ nested: true, mergedLabel: category.label }}
          >
            {children}
          </InspectorCategoryContext.Provider>
        )}
      </div>
    </section>
  );
}
