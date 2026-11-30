"use client";

import { Search, X } from "lucide-react";
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { StyleGroupKey } from "@/features/editor/types/styleClipboard";
import {
  InspectorCategory,
  type CategoryModified,
} from "@/features/inspector/components/InspectorCategory";
import { InspectorResetButton } from "@/features/inspector/components/InspectorResetButton";
import { InspectorSearchContext } from "@/features/inspector/components/InspectorSearchContext";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import {
  isCategoryExpanded,
  useInspectorPreferencesStore,
} from "@/features/inspector/stores/useInspectorPreferencesStore";
import {
  INSPECTOR_CATEGORIES,
  SUBSECTION_CATEGORY,
  SUBSECTION_LABELS,
  type InspectorCategoryId,
  type InspectorSubsectionId,
} from "@/features/inspector/types/inspectorCategories";
import {
  searchInspectorFields,
  type FieldAvailability,
  type InspectorFieldDescriptor,
} from "@/features/inspector/utils/inspectorFieldIndex";
import {
  stylingStateOptions,
  stylingTargetOptions,
} from "@/features/inspector/utils/stylingSelectorOptions";

/** One subsection the selection shows, in its category (a re-homed existing section, or Counters). */
export interface StylingSubsection {
  id: InspectorSubsectionId;
  /** CSS-clipboard groups this subsection owns (the category reset and menu act on these). */
  groups: readonly StyleGroupKey[];
  /** Rendered only while its category is expanded (lazy mounting). */
  render: () => ReactNode;
}

interface InspectorStylingFrameProps {
  nodes: readonly EditorElementNode[];
  subsections: readonly StylingSubsection[];
  /** For search: whether a field is offered for the selection, and if not, why. */
  availabilityOf: (field: InspectorFieldDescriptor) => FieldAvailability;
  /** Whether the selection has authored styling in these groups. */
  modifiedOf: (groups: readonly StyleGroupKey[]) => CategoryModified;
  /** A style lock covers the selection. */
  locked: boolean;
  /** Notices shown above the categories (inactive styling). */
  notices?: ReactNode;
  /** Wraps every category body (the style-lock disabling group). */
  wrapBody: (content: ReactNode) => ReactNode;
}

/**
 * BC-17.4 — the Styling part of the unified Inspector (O3; BC-17.1.3
 * Report 1 §7.3): the target and state selectors, property search, the
 * all-styling reset, notices, and the categories in their fixed order.
 *
 * Only categories with at least one applicable subsection render. While a
 * search query is typed, only categories with matching, applicable fields
 * render, each temporarily expanded with only its matching subsections;
 * the remembered expansion preferences are not touched, so clearing the
 * query restores exactly the previous view. Matches that don't apply here
 * — or that a later checkpoint adds — are listed with their reason.
 */
export function InspectorStylingFrame({
  nodes,
  subsections,
  availabilityOf,
  modifiedOf,
  locked,
  notices,
  wrapBody,
}: InspectorStylingFrameProps) {
  const searchId = useId();
  const resultsId = useId();
  const [query, setQuery] = useState("");
  const expanded = useInspectorPreferencesStore((state) => state.expanded);
  const setCategoryExpanded = useInspectorPreferencesStore(
    (state) => state.setCategoryExpanded,
  );
  const hydrate = useInspectorPreferencesStore((state) => state.hydrate);
  const resetStyling = useEditorStore((state) => state.resetStyling);
  // A search's own temporary collapse of a matching category (never stored).
  const [searchCollapsed, setSearchCollapsed] = useState<
    ReadonlySet<InspectorCategoryId>
  >(new Set());

  useEffect(() => hydrate(), [hydrate]);

  const ids = useMemo(() => nodes.map((node) => node.id), [nodes]);
  const search = useMemo(
    () => searchInspectorFields(query, availabilityOf),
    [query, availabilityOf],
  );
  const targets = useMemo(
    () => stylingTargetOptions(nodes).filter((option) => option.authorable),
    [nodes],
  );
  const states = useMemo(
    () =>
      stylingStateOptions(nodes, "element").filter(
        (option) => option.authorable,
      ),
    [nodes],
  );

  function changeQuery(next: string) {
    setQuery(next);
    setSearchCollapsed(new Set());
  }

  const allGroups = [
    ...new Set(subsections.flatMap((subsection) => subsection.groups)),
  ];
  const anyModified = modifiedOf(allGroups) !== "none";

  const categories = INSPECTOR_CATEGORIES.map((category) => {
    const own = subsections.filter(
      (subsection) => SUBSECTION_CATEGORY[subsection.id] === category.id,
    );
    const shown = search
      ? own.filter((subsection) => search.available.has(subsection.id))
      : own;
    return { category, own, shown };
  }).filter(({ shown }) => shown.length > 0);

  const matchedFieldIds = useMemo(
    () =>
      search
        ? new Set(
            [...search.available.values()].flatMap((fields) =>
              fields.map((field) => field.id),
            ),
          )
        : null,
    [search],
  );
  const matchCount = search
    ? [...search.available.values()].reduce(
        (total, fields) => total + fields.length,
        0,
      )
    : 0;

  return (
    <div className="flex flex-col" data-inspector-styling="">
      <div className="border-line-subtle bg-surface-panel-secondary/40 flex flex-col gap-2 overflow-x-clip border-b px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-fg-secondary text-[11px] font-semibold tracking-wider uppercase">
            Styling
          </h3>
          {!locked && (
            <InspectorResetButton
              onReset={() => resetStyling(ids, { kind: "all" })}
              disabled={!anyModified}
              label="Reset all styling"
              title={`Reset all styling: removes every CSS setting from the ${ids.length > 1 ? "selected elements" : "element"} (content, accessibility, interactions and Language & direction are kept). One Undo step.`}
            />
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-fg-secondary flex min-w-0 flex-col gap-0.5 text-[11px]">
            Target
            <select
              aria-label="Styling target"
              value="element"
              onChange={() => undefined}
              className="rounded-control-sm border-line bg-surface-panel text-fg-primary focus-visible:outline-accent h-7 min-w-0 border px-1.5 text-xs focus-visible:outline focus-visible:outline-2"
            >
              {targets.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-fg-secondary flex min-w-0 flex-col gap-0.5 text-[11px]">
            State
            <select
              aria-label="Styling state"
              value="default"
              onChange={() => undefined}
              className="rounded-control-sm border-line bg-surface-panel text-fg-primary focus-visible:outline-accent h-7 min-w-0 border px-1.5 text-xs focus-visible:outline focus-visible:outline-2"
            >
              {states.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="relative flex items-center">
          <Search
            aria-hidden="true"
            className="text-fg-muted pointer-events-none absolute left-2 size-3.5"
          />
          <input
            id={searchId}
            type="search"
            aria-label="Search properties"
            aria-describedby={search ? resultsId : undefined}
            placeholder="Search properties (e.g. radius, margin-inline-start)"
            value={query}
            onChange={(event) => changeQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && query !== "") {
                event.preventDefault();
                event.stopPropagation();
                changeQuery("");
              }
            }}
            className="rounded-control-sm border-line bg-surface-panel text-fg-primary placeholder:text-fg-muted focus-visible:outline-accent h-7 w-full min-w-0 border pr-7 pl-7 text-xs focus-visible:outline focus-visible:outline-2 [&::-webkit-search-cancel-button]:hidden"
          />
          {query !== "" && (
            <button
              type="button"
              aria-label="Clear property search"
              onClick={() => changeQuery("")}
              className="rounded-control-sm text-fg-muted hover:bg-surface-hover hover:text-fg-primary focus-visible:outline-accent absolute right-1 flex size-5 items-center justify-center focus-visible:outline focus-visible:outline-2"
            >
              <X aria-hidden="true" className="size-3" />
            </button>
          )}
        </div>
        {search && (
          <div
            id={resultsId}
            role="status"
            className="text-fg-secondary flex flex-col gap-1 text-[11px]"
          >
            <p>
              {matchCount > 0
                ? `${matchCount} matching ${matchCount === 1 ? "property" : "properties"} shown below.`
                : search.unavailable.length > 0 || search.scheduled.length > 0
                  ? "No matching property can be edited for this selection."
                  : `No property matches "${query.trim()}".`}
            </p>
            {search.unavailable.length > 0 && (
              <ul
                aria-label="Matching properties not available here"
                className="flex flex-col gap-0.5"
              >
                {dedupeReasons(search.unavailable).map((entry) => (
                  <li
                    key={entry.key}
                    className="rounded-control-sm bg-surface-panel px-2 py-1"
                  >
                    <span className="text-fg-primary font-medium">
                      {entry.labels}
                    </span>
                    {" — "}
                    <span className="text-fg-muted">{entry.kind}:</span>{" "}
                    {entry.reason}
                  </li>
                ))}
              </ul>
            )}
            {search.scheduled.length > 0 && (
              <ul
                aria-label="Matching properties coming later"
                className="flex flex-col gap-0.5"
              >
                {search.scheduled.map((property) => (
                  <li
                    key={property.label}
                    className="rounded-control-sm bg-surface-panel px-2 py-1"
                  >
                    <span className="text-fg-primary font-medium">
                      {property.label}
                    </span>
                    {" — "}
                    <span className="text-fg-muted">
                      Not available yet:
                    </span>{" "}
                    {property.note}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
      {notices}
      <InspectorSearchContext.Provider value={matchedFieldIds}>
        {categories.map(({ category, own, shown }) => {
          const groups = [
            ...new Set(own.flatMap((subsection) => subsection.groups)),
          ];
          const merged =
            own.length === 1 && SUBSECTION_LABELS[own[0].id] === category.label;
          const isOpen = search
            ? !searchCollapsed.has(category.id)
            : isCategoryExpanded(expanded, category.id);
          return (
            <InspectorCategory
              key={category.id}
              category={category}
              expanded={isOpen}
              searching={search !== null}
              onToggle={(open) => {
                if (search) {
                  setSearchCollapsed((current) => {
                    const next = new Set(current);
                    if (open) next.delete(category.id);
                    else next.add(category.id);
                    return next;
                  });
                } else setCategoryExpanded(category.id, open);
              }}
              modified={modifiedOf(groups)}
              ids={ids}
              groups={groups}
              showCssMenu={groups.length > 1 || merged}
              locked={locked}
            >
              {wrapBody(
                shown.map((subsection) => (
                  <SubsectionSlot key={subsection.id}>
                    {subsection.render()}
                  </SubsectionSlot>
                )),
              )}
            </InspectorCategory>
          );
        })}
      </InspectorSearchContext.Provider>
    </div>
  );
}

function SubsectionSlot({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

/** Unavailable matches grouped by their shared reason, so one inapplicable section reads as one line. */
function dedupeReasons(
  entries: NonNullable<ReturnType<typeof searchInspectorFields>>["unavailable"],
) {
  const byReason = new Map<
    string,
    { labels: string[]; kind: string; reason: string }
  >();
  for (const { field, availability } of entries) {
    const kind =
      availability.status === "inapplicable"
        ? "Doesn't apply"
        : availability.status === "limitation"
          ? "Not offered here"
          : "Not shared by the selection";
    const key = `${kind}|${availability.reason}`;
    const entry = byReason.get(key) ?? {
      labels: [],
      kind,
      reason: availability.reason,
    };
    entry.labels.push(field.label);
    byReason.set(key, entry);
  }
  return [...byReason.entries()].map(([key, entry]) => ({
    key,
    labels:
      entry.labels.slice(0, 4).join(", ") +
      (entry.labels.length > 4 ? "…" : ""),
    kind: entry.kind,
    reason: entry.reason,
  }));
}
