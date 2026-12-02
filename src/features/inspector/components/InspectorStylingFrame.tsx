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
import { InspectorStateValueSources } from "@/features/inspector/components/InspectorStateValueSources";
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
  DEFAULT_STATE_OPTION,
  stylingStateOptions,
  stylingTargetOptions,
} from "@/features/inspector/utils/stylingSelectorOptions";
import {
  describeCondition,
  findConditionRule,
  TARGET_LABELS,
} from "@/features/editor/commands/stateStylingCommands";
import {
  selectStylingCondition,
  selectStylingTarget,
} from "@/features/editor/stores/useEditorStore";
import { canonicalConditionKey } from "@/features/editor/types/styleRules";
import {
  findAncestorChain,
  findNodeById,
} from "@/features/editor/utils/findNodeById";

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
  // BC-17.5: the state selector (registry-driven, per element, intersected).
  const documentModel = useEditorStore((state) => state.document);
  const condition = useEditorStore(selectStylingCondition);
  const setStylingCondition = useEditorStore(
    (state) => state.setStylingCondition,
  );
  // BC-17.6: the target selector (Element and the applicable pseudo-elements, intersected).
  const target = useEditorStore(selectStylingTarget);
  const setStylingTarget = useEditorStore((state) => state.setStylingTarget);
  const realNodes = useMemo(
    () =>
      ids
        .map((id) => findNodeById(documentModel, id))
        .filter((node): node is EditorElementNode => node !== undefined),
    [documentModel, ids],
  );
  const targets = useMemo(
    () =>
      stylingTargetOptions(
        realNodes.map((node) => ({
          node,
          ancestorsRootFirst: findAncestorChain(
            documentModel,
            node.id,
          ).reverse(),
        })),
      ).filter((option) => option.authorable),
    [documentModel, realNodes],
  );
  const targetUnavailable =
    target !== "element" && !targets.some((option) => option.id === target);
  const targetLabel = TARGET_LABELS[target] ?? target;
  const states = useMemo(
    () =>
      stylingStateOptions(
        realNodes.map((node) => ({
          node,
          ancestorsRootFirst: findAncestorChain(
            documentModel,
            node.id,
          ).reverse(),
        })),
      ),
    [documentModel, realNodes],
  );
  const conditionKey = condition ? canonicalConditionKey(condition) : "";
  const activeState =
    states.find((option) => option.key === conditionKey) ??
    (condition
      ? {
          ...DEFAULT_STATE_OPTION,
          key: conditionKey,
          condition,
          label: describeCondition(condition),
        }
      : DEFAULT_STATE_OPTION);
  const hasStateRule =
    (condition !== null || target !== "element") &&
    realNodes.some(
      (node) => findConditionRule(node, condition ?? {}, target) !== undefined,
    );
  const editing = [
    target !== "element" ? targetLabel : "",
    condition ? activeState.label : "",
  ]
    .filter(Boolean)
    .join(", ");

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
              value={target}
              onChange={(event) => {
                const next = targets.find(
                  (option) => option.id === event.target.value,
                );
                if (next) setStylingTarget(next.id);
              }}
              className="rounded-control-sm border-line bg-surface-panel text-fg-primary focus-visible:outline-accent h-7 min-w-0 border px-1.5 text-xs focus-visible:outline focus-visible:outline-2"
            >
              {targets.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
              {targetUnavailable && (
                <option value={target}>{targetLabel} (unavailable)</option>
              )}
            </select>
          </label>
          <label className="text-fg-secondary flex min-w-0 flex-col gap-0.5 text-[11px]">
            State
            <select
              aria-label="Styling state"
              value={activeState.key}
              onChange={(event) =>
                setStylingCondition(
                  states.find((option) => option.key === event.target.value)
                    ?.condition ?? null,
                )
              }
              className="rounded-control-sm border-line bg-surface-panel text-fg-primary focus-visible:outline-accent h-7 min-w-0 border px-1.5 text-xs focus-visible:outline focus-visible:outline-2"
            >
              <option value="">Default</option>
              {(["state", "compound", "ancestor"] as const).map((group) => {
                const list = states.filter((option) => option.group === group);
                if (list.length === 0) return null;
                return (
                  <optgroup
                    key={group}
                    label={
                      group === "state"
                        ? "States"
                        : group === "compound"
                          ? "Combined states"
                          : "Parent / ancestor states"
                    }
                  >
                    {list.map((option) => (
                      <option key={option.key} value={option.key}>
                        {option.label}
                      </option>
                    ))}
                  </optgroup>
                );
              })}
              {condition &&
                !states.some((option) => option.key === conditionKey) && (
                  <option value={conditionKey}>
                    {activeState.label} (unavailable)
                  </option>
                )}
            </select>
          </label>
        </div>
        {(condition || target !== "element") && (
          <div
            role="status"
            className="rounded-control-sm bg-surface-selected text-fg-primary flex items-start justify-between gap-2 px-2 py-1 text-[11px]"
          >
            <p className="min-w-0">
              Editing <span className="font-semibold">{editing}</span>
              {condition && activeState.resolvedName ? (
                <>
                  {" "}
                  — resolves to{" "}
                  {activeState.resolvedName === "each element's own"
                    ? activeState.resolvedName
                    : (activeState.componentName ?? activeState.resolvedName)}
                </>
              ) : null}
              .{" "}
              {condition
                ? "The Canvas shows this state simulated; only settings changed here are stored for it."
                : "Only settings changed here are stored for this pseudo-element; the element's own styling is kept."}
              {targetUnavailable
                ? " This target doesn't apply to the current element, so its styling is kept but inactive."
                : ""}
            </p>
            {!locked && (
              <InspectorResetButton
                onReset={() =>
                  resetStyling(ids, {
                    kind: "state",
                    condition: condition ?? {},
                    target,
                  })
                }
                disabled={!hasStateRule}
                label={`Reset ${editing} styling`}
                title={`Reset ${editing} styling: removes everything set here (other targets and states are kept). One Undo step.`}
              />
            )}
          </div>
        )}
        {target === "backdrop" && (
          // BC-17.6.1 QA-05 (owner decision D1): dialogs stay inline in
          // Design, so the native backdrop only exists in Preview/Export.
          <p
            role="note"
            aria-label="Backdrop visibility"
            className="text-fg-secondary px-0.5 text-[11px]"
          >
            Backdrop styling is visible in Preview and Export when the dialog is
            opened as a modal. Dialogs remain inline while editing in Design.
          </p>
        )}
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
          // A subsection named like its category merges into it (InspectorSection: no
          // second header): the category header then carries that group's CSS menu —
          // also when other subsections follow it (BC-17.7.B: Typography → Text, …).
          const merged = own.some(
            (subsection) => SUBSECTION_LABELS[subsection.id] === category.label,
          );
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
              condition={condition}
              target={target}
              locked={locked}
            >
              {condition && realNodes.length === 1 && (
                <InspectorStateValueSources
                  node={realNodes[0]}
                  condition={condition}
                  groups={groups}
                  target={target}
                />
              )}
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
