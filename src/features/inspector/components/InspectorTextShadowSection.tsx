"use client";

import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { InspectorColorFieldShell } from "@/features/inspector/components/InspectorColorFieldShell";
import { InspectorNumericValueControl } from "@/features/inspector/components/InspectorNumericValueControl";
import { InspectorPropertyRow } from "@/features/inspector/components/InspectorPropertyRow";
import { InspectorShadowLayerList } from "@/features/inspector/components/InspectorShadowLayerList";
import {
  isUnitIn,
  TypographyNote,
  TypographyResetButton,
  useTypographyEditing,
  TypographySubsection,
} from "@/features/inspector/components/InspectorTypographyControls";
import {
  selectStylingCondition,
  selectStylingTarget,
  useEditorStore,
} from "@/features/editor/stores/useEditorStore";
import { canonicalConditionKey } from "@/features/editor/types/styleRules";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { ShadowLayer } from "@/features/editor/types/boxShadow";
import type { FixedLength } from "@/features/editor/types/sizing";
import {
  MAX_TEXT_SHADOWS,
  type TextShadowEntry,
  type TextShadowList,
} from "@/features/editor/types/typographyExtensions";
import {
  getTypographySettings,
  withTypographyField,
  type CssUnit,
} from "@/features/editor/types/typography";
import { compareTextShadows } from "@/features/editor/utils/structuredValueComparison";
import { isStructurallyEqual } from "@/features/editor/utils/isStructurallyEqual";
import { generateNodeId } from "@/features/editor/utils/generateNodeId";
import { isValidCssColor } from "@/features/editor/utils/cssColor";

const FIXED_UNITS = ["px", "rem", "em"] as const;
const FIXED_CSS_UNITS: readonly CssUnit[] = FIXED_UNITS;

type ShadowLength = "offsetX" | "offsetY" | "blur";
const LENGTH_FIELDS: readonly {
  field: ShadowLength;
  label: string;
  signed: boolean;
}[] = [
  { field: "offsetX", label: "Offset X", signed: true },
  { field: "offsetY", label: "Offset Y", signed: true },
  { field: "blur", label: "Blur", signed: false },
];

/** Shown by the shared layer list (it renders ShadowLayer rows); text shadows are never inset. */
function asLayer(entry: TextShadowEntry): ShadowLayer {
  return {
    id: entry.id,
    enabled: entry.enabled,
    inset: false,
    offsetX: entry.offsetX,
    offsetY: entry.offsetY,
    ...(entry.blur ? { blur: entry.blur } : {}),
    color: entry.color,
  };
}

function move(
  list: TextShadowList,
  id: string,
  toIndex: number,
): TextShadowList {
  const from = list.findIndex((entry) => entry.id === id);
  if (from < 0 || toIndex < 0 || toIndex >= list.length || from === toIndex)
    return list;
  const next = [...list];
  const [entry] = next.splice(from, 1);
  next.splice(toIndex, 0, entry);
  return next;
}

/**
 * BC-17.7.B — Typography → Text shadow: an ordered list of up to eight
 * shadows (first painted on top, as CSS orders them), each with X/Y offset
 * (signed), blur (≥ 0) and colour, enabled/disabled individually (a
 * disabled shadow stays stored and isn't printed). No spread and no inset —
 * text shadows have neither. Reuses the Box Shadow list (add, duplicate,
 * delete, move, drag reorder); a drag reorder is one live gesture (begin →
 * live writes → commit, Escape/pointer cancel restores exactly).
 *
 * Several elements: when their shadows render the same (compared without
 * ids, disabled shadows left out — QA-03) the list is edited for all of them
 * (each edit writes the resulting list to every element, one Undo step);
 * when they differ the section offers to replace them with the first
 * element's shadows or remove them.
 */
type TransactionSnapshot = ReturnType<
  typeof useEditorStore.getState
>["transactionSnapshot"];

/** Whether `snapshot` is still the store's open transaction (B-QA-08: never act on another gesture's). */
function ownsTransaction(snapshot: TransactionSnapshot): boolean {
  return (
    snapshot !== null &&
    useEditorStore.getState().transactionSnapshot === snapshot
  );
}

/** Exact restore of an owned transaction: the snapshot's own document object (nothing reads as unsaved), then it closes. */
function revertOwned(snapshot: TransactionSnapshot) {
  if (!snapshot || !ownsTransaction(snapshot)) return;
  useEditorStore.setState({ document: snapshot.document });
  useEditorStore.getState().cancelTransaction();
}

function TextShadowContent({ nodes }: { nodes: readonly EditorElementNode[] }) {
  const edit = useTypographyEditing(nodes);
  const setElementsSettings = useEditorStore(
    (state) => state.setElementsSettings,
  );
  const beginTransaction = useEditorStore((state) => state.beginTransaction);
  const commitTransaction = useEditorStore((state) => state.commitTransaction);
  const shared = edit.shared("textShadow", compareTextShadows);
  const first =
    getTypographySettings(nodes[0] ?? { id: "", tag: "p" }).textShadow ?? [];
  const list: TextShadowList =
    shared.kind === "same" ? (shared.value ?? []) : first;
  const [selectedId, setSelectedId] = useState<string | null>(
    list[0]?.id ?? null,
  );
  const [colorError, setColorError] = useState<string | undefined>(undefined);
  /**
   * B-QA-08: the open drag gesture. A single element previews live inside a
   * transaction this gesture OWNS (the snapshot it opened); every end checks
   * ownership first, so a stale callback never commits, cancels or writes
   * into a transaction that the store already abandoned (a state, target or
   * selection switch restores it; a project switch drops it) or that belongs
   * to another gesture. A multi-selection writes nothing until release.
   */
  const gesture = useRef<{
    snapshot: TransactionSnapshot;
    pending: { id: string; toIndex: number } | null;
    /** What the gesture edits (elements, state, target): a release after any of them changed records nothing. */
    context: string;
  } | null>(null);

  const live = !edit.multi && nodes.length === 1;
  const conditionNow = useEditorStore(selectStylingCondition);
  const targetNow = useEditorStore(selectStylingTarget);
  const contextNow = `${edit.ids.join(",")}|${conditionNow ? canonicalConditionKey(conditionNow) : ""}|${targetNow}`;
  // What the gesture edits changed under it (selection, state, target): it is interrupted — exact restore.
  useEffect(() => {
    const current = gesture.current;
    if (!current || current.context === contextNow) return;
    gesture.current = null;
    revertOwned(current.snapshot);
  }, [contextNow]);
  const selected =
    list.find((entry) => entry.id === selectedId) ?? list[0] ?? null;

  if (!edit.allowed("textShadow")) return null;

  const commit = (next: TextShadowList) =>
    edit.set("textShadow", next.length > 0 ? next : undefined);

  function update(id: string, patch: Partial<TextShadowEntry>) {
    commit(
      list.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)),
    );
  }

  function add() {
    if (list.length >= MAX_TEXT_SHADOWS) return;
    const entry: TextShadowEntry = {
      id: generateNodeId("text-shadow"),
      enabled: true,
      offsetX: { value: 1, unit: "px" },
      offsetY: { value: 1, unit: "px" },
      blur: { value: 2, unit: "px" },
      color: "rgba(0, 0, 0, 0.35)",
    };
    commit([...list, entry]);
    setSelectedId(entry.id);
  }

  function startReorder() {
    if (live) beginTransaction();
    gesture.current = {
      snapshot: live ? useEditorStore.getState().transactionSnapshot : null,
      pending: null,
      context: contextNow,
    };
  }

  function liveReorder(id: string, toIndex: number) {
    const current = gesture.current;
    if (!current) return;
    current.pending = { id, toIndex };
    // Live preview only while one element is edited and this gesture still owns its transaction.
    if (!live || !ownsTransaction(current.snapshot)) return;
    const node = nodes[0];
    setElementsSettings(
      edit.ids,
      "typography",
      withTypographyField(
        getTypographySettings(node),
        "textShadow",
        move(list, id, toIndex),
      ),
      { live: true },
    );
  }

  function endReorder(moved: boolean) {
    const current = gesture.current;
    gesture.current = null;
    if (!current) return;
    if (current.snapshot !== null) {
      if (!ownsTransaction(current.snapshot)) return; // abandoned by the store: touch nothing
      // A drag that ends where it started records nothing (exact restore, no history entry).
      if (
        moved &&
        !isStructurallyEqual(
          useEditorStore.getState().document,
          current.snapshot.document,
        )
      )
        commitTransaction();
      else revertOwned(current.snapshot);
      return;
    }
    if (moved && current.pending && current.context === contextNow)
      commit(move(list, current.pending.id, current.pending.toIndex));
  }

  /** Escape, a cancelled pointer, lost capture or an unmount mid-drag: exact restore, nothing recorded. */
  function cancelReorder() {
    const current = gesture.current;
    gesture.current = null;
    if (current) revertOwned(current.snapshot);
  }

  const lengthOf = (
    entry: TextShadowEntry,
    field: ShadowLength,
  ): FixedLength | undefined => (field === "blur" ? entry.blur : entry[field]);
  function setLength(
    entry: TextShadowEntry,
    field: ShadowLength,
    length: FixedLength,
  ) {
    if (field === "blur") update(entry.id, { blur: length });
    else if (field === "offsetX") update(entry.id, { offsetX: length });
    else update(entry.id, { offsetY: length });
  }

  return (
    <>
      <div className="-mt-1 flex justify-end">
        <TypographyResetButton
          edit={edit}
          field="textShadow"
          label="Text shadows"
        />
      </div>
      {edit.note("textShadow") && (
        <TypographyNote>{edit.note("textShadow")}</TypographyNote>
      )}
      {shared.kind !== "same" ? (
        <div className="flex flex-col gap-1.5">
          <TypographyNote>
            {shared.kind === "unknown"
              ? "Whether the selected elements' shadows look the same can't be read here (an element isn't rendered or can't be measured in this state)."
              : shared.kind === "effective"
                ? `The selected elements render the same shadow (${shared.label}), but each sets it differently.`
                : "The selected elements render different text shadows."}
          </TypographyNote>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => commit(first)}
              className="border-line text-fg-secondary hover:text-fg-primary focus-visible:outline-accent rounded-full border px-2.5 py-1 text-[11px] font-medium focus-visible:outline focus-visible:outline-2"
            >
              Use the first element&apos;s shadows on all
            </button>
            <button
              type="button"
              onClick={() => edit.reset("textShadow")}
              className="border-line text-fg-secondary hover:text-fg-primary focus-visible:outline-accent rounded-full border px-2.5 py-1 text-[11px] font-medium focus-visible:outline focus-visible:outline-2"
            >
              Remove from all
            </button>
          </div>
        </div>
      ) : list.length === 0 ? (
        <button
          type="button"
          onClick={add}
          className="border-line text-fg-secondary hover:border-line-strong hover:text-fg-primary focus-visible:outline-accent flex h-8 items-center justify-center gap-1.5 rounded-md border border-dashed text-xs focus-visible:outline focus-visible:outline-2"
        >
          <Plus aria-hidden="true" className="size-3.5" />
          Add text shadow
        </button>
      ) : (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-fg-secondary">Shadows ({list.length})</span>
            <button
              type="button"
              onClick={add}
              disabled={list.length >= MAX_TEXT_SHADOWS}
              aria-label="Add text shadow"
              title="Add text shadow"
              className="text-fg-muted hover:bg-surface-hover hover:text-fg-primary focus-visible:outline-accent flex size-6 items-center justify-center rounded-md focus-visible:outline focus-visible:outline-2 disabled:pointer-events-none disabled:opacity-40"
            >
              <Plus aria-hidden="true" className="size-3.5" />
            </button>
          </div>
          <InspectorShadowLayerList
            listLabel="Text shadows"
            itemPrefix="Text shadow"
            layers={list.map(asLayer)}
            selectedLayerId={selected?.id ?? null}
            onSelect={setSelectedId}
            onToggleEnabled={(id, enabled) => update(id, { enabled })}
            onDuplicate={(id) => {
              const index = list.findIndex((entry) => entry.id === id);
              if (index < 0 || list.length >= MAX_TEXT_SHADOWS) return;
              const clone = {
                ...list[index],
                id: generateNodeId("text-shadow"),
              };
              commit([
                ...list.slice(0, index + 1),
                clone,
                ...list.slice(index + 1),
              ]);
              setSelectedId(clone.id);
            }}
            onDelete={(id) => commit(list.filter((entry) => entry.id !== id))}
            onMove={(id, toIndex) => commit(move(list, id, toIndex))}
            onDragStart={startReorder}
            onDragMove={liveReorder}
            onDragEnd={endReorder}
            onDragCancel={cancelReorder}
          />
          {selected && (
            <div className="border-line-subtle flex flex-col gap-1.5 border-t pt-2">
              <InspectorPropertyRow
                label="Colour"
                state="set"
                error={colorError}
              >
                <InspectorColorFieldShell
                  label="Text shadow colour"
                  value={selected.color}
                  error={colorError}
                  onCommit={(text) => {
                    if (!isValidCssColor(text)) {
                      setColorError(
                        "Enter a hex colour (#RRGGBB) or an rgb()/rgba() value.",
                      );
                      return;
                    }
                    setColorError(undefined);
                    update(selected.id, { color: text });
                  }}
                  onEditCancel={() => setColorError(undefined)}
                />
              </InspectorPropertyRow>
              {LENGTH_FIELDS.map(({ field, label, signed }) => {
                const length = lengthOf(selected, field);
                return (
                  <InspectorPropertyRow
                    key={field}
                    label={label}
                    variant="stack"
                    state={length ? "set" : "unset"}
                  >
                    <InspectorNumericValueControl
                      ariaLabel={`Text shadow ${label.toLowerCase()}`}
                      value={length?.value ?? 0}
                      unit={length?.unit ?? "px"}
                      allowedUnits={FIXED_CSS_UNITS}
                      {...(signed ? {} : { min: 0 })}
                      onUnitChange={(unit) => {
                        if (isUnitIn(FIXED_UNITS, unit))
                          setLength(selected, field, {
                            value: length?.value ?? 0,
                            unit,
                          });
                      }}
                      onCommit={(next) => {
                        if (typeof next !== "number" || (!signed && next < 0))
                          return;
                        setLength(selected, field, {
                          value: next,
                          unit: length?.unit ?? "px",
                        });
                      }}
                    />
                  </InspectorPropertyRow>
                );
              })}
            </div>
          )}
        </div>
      )}
    </>
  );
}

/** BC-17.7.B: the subsection, collapsed and unmounted until opened (or matched by a search). */
export function InspectorTextShadowSection({
  nodes,
}: {
  nodes: readonly EditorElementNode[];
}) {
  return (
    <TypographySubsection label="Text shadow" fields={["textShadow"]}>
      {() => <TextShadowContent nodes={nodes} />}
    </TypographySubsection>
  );
}
