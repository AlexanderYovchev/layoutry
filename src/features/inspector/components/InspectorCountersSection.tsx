"use client";

import { Plus, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import {
  counterDefinitions,
  counterUsage,
} from "@/features/editor/commands/counterDefinitionCommands";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import {
  COUNTER_OPERATION_KINDS,
  COUNTER_VALUE_LIMIT,
  MAX_COUNTER_OPERATIONS,
  type CounterOperation,
  type CounterOperations,
  type CounterRef,
} from "@/features/editor/types/counters";
import type { EditorElementNode } from "@/features/editor/types/document";
import { InspectorHelpButton } from "@/features/inspector/components/InspectorHelpButton";
import { InspectorNumericValueControl } from "@/features/inspector/components/InspectorNumericValueControl";
import { InspectorSection } from "@/features/inspector/components/InspectorSection";
import { useFanOutIds } from "@/features/inspector/components/InspectorSectionFanOut";

/**
 * BC-17.4 — the Counters & Content category's counter controls (P-4;
 * BC-17.1.3 Report 1 §4.11): the document's counter definitions and this
 * element's counter operations, for the Element target and Default state.
 *
 * - Definitions are document assets with stable ids: renaming never
 *   touches a reference; deleting asks first (with the usage count) and
 *   removes every reference in the same Undo step, so nothing dangles.
 *   Opening this category never creates a definition.
 * - Operations are typed (a definition or the built-in list-item counter,
 *   plus an integer in ±1,000,000): no CSS text is accepted. CSS applies
 *   an element's resets, then increments, then sets.
 * - Showing the numbers (counter() in ::before/::after content) arrives
 *   with pseudo-element styling (BC-17.6).
 */

const KIND_LABELS: Record<
  (typeof COUNTER_OPERATION_KINDS)[number],
  { title: string; verb: string; defaultValue: number; help: string }
> = {
  reset: {
    title: "Reset",
    verb: "reset",
    defaultValue: 0,
    help: "Starts a new sequence here (counter-reset). It applies to this element, its descendants and its following siblings.",
  },
  increment: {
    title: "Increment",
    verb: "increment",
    defaultValue: 1,
    help: "Adds to the counter at this element (counter-increment). Negative values count down.",
  },
  set: {
    title: "Set",
    verb: "set",
    defaultValue: 0,
    help: "Jumps the counter to a value at this element (counter-set).",
  },
};

/** Native lists keep their own list-item counter; it is offered only on ol/ul/li (Report 1 §4.11.4). */
function offersListItem(tag: string): boolean {
  return tag === "ol" || tag === "ul" || tag === "li";
}

function refKey(ref: CounterRef): string {
  return ref.kind === "document" ? `doc:${ref.id}` : "builtin:list-item";
}

function refFromKey(key: string): CounterRef | undefined {
  if (key === "builtin:list-item")
    return { kind: "builtin", name: "list-item" };
  return key.startsWith("doc:")
    ? { kind: "document", id: key.slice(4) }
    : undefined;
}

function clampInteger(value: number): number {
  return Math.max(
    -COUNTER_VALUE_LIMIT,
    Math.min(COUNTER_VALUE_LIMIT, Math.round(value)),
  );
}

export function InspectorCountersSection({
  node,
}: {
  node: EditorElementNode;
}) {
  return (
    <InspectorSection label="Counters" cssGroup="counters" defaultOpen>
      <CounterOperationsEditor node={node} />
      <CounterDefinitionsEditor />
      <p className="text-fg-muted px-0.5 text-[11px]">
        Numbering follows the page: Design shows every element, so elements
        hidden in Preview can make Preview&apos;s numbers differ. To show a
        number, choose Before or After as the styling target and add a counter
        part in Generated Content.
      </p>
    </InspectorSection>
  );
}

function CounterOperationsEditor({ node }: { node: EditorElementNode }) {
  const fanOut = useFanOutIds();
  const definitions = useEditorStore((state) =>
    counterDefinitions(state.document),
  );
  const setElementsSettings = useEditorStore(
    (state) => state.setElementsSettings,
  );
  const operations: CounterOperations = node.counters ?? {};
  const choices: { key: string; label: string }[] = [
    ...definitions.map((definition) => ({
      key: `doc:${definition.id}`,
      label: definition.name,
    })),
    ...(offersListItem(node.tag)
      ? [
          {
            key: "builtin:list-item",
            label: "list-item (built-in list numbering)",
          },
        ]
      : []),
  ];

  function write(next: CounterOperations) {
    setElementsSettings(fanOut ?? [node.id], "counters", next);
  }

  function writeList(
    kind: (typeof COUNTER_OPERATION_KINDS)[number],
    list: CounterOperation[],
  ) {
    const next: CounterOperations = { ...operations };
    if (list.length > 0) next[kind] = list;
    else delete next[kind];
    write(next);
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="text-fg-secondary px-0.5 text-[11px]">
        On this element, CSS applies resets first, then increments, then sets.
      </p>
      {COUNTER_OPERATION_KINDS.map((kind) => {
        const list = operations[kind] ?? [];
        const used = new Set(
          list.map((operation) => refKey(operation.counter)),
        );
        const firstFree = choices.find((choice) => !used.has(choice.key));
        const meta = KIND_LABELS[kind];
        return (
          <div
            key={kind}
            role="group"
            aria-label={`${meta.title} counters`}
            className="flex flex-col gap-1"
          >
            <div className="flex items-center justify-between gap-1">
              <div className="flex items-center gap-1 text-xs">
                <span
                  className={
                    list.length > 0
                      ? "text-fg-primary font-medium"
                      : "text-fg-secondary"
                  }
                >
                  {meta.title}
                </span>
                <InspectorHelpButton help={meta.help} />
              </div>
              <button
                type="button"
                disabled={!firstFree || list.length >= MAX_COUNTER_OPERATIONS}
                title={
                  choices.length === 0
                    ? "Create a counter below first."
                    : firstFree
                      ? undefined
                      : "Every counter already has this operation here."
                }
                onClick={() => {
                  const ref = firstFree && refFromKey(firstFree.key);
                  if (ref)
                    writeList(kind, [
                      ...list,
                      { counter: ref, value: meta.defaultValue },
                    ]);
                }}
                className="rounded-control-sm text-accent hover:bg-surface-hover focus-visible:outline-accent disabled:text-fg-muted flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-medium focus-visible:outline focus-visible:outline-2 disabled:cursor-not-allowed"
              >
                <Plus aria-hidden="true" className="size-3" />
                Add {meta.verb}
              </button>
            </div>
            {list.map((operation, index) => {
              const key = refKey(operation.counter);
              const name =
                choices.find((choice) => choice.key === key)?.label ??
                "Missing counter";
              return (
                <div
                  key={key}
                  className="grid grid-cols-[minmax(0,1fr)_4.5rem_auto] items-center gap-1"
                >
                  <select
                    aria-label={`${meta.title} counter ${index + 1}`}
                    value={key}
                    onChange={(event) => {
                      const ref = refFromKey(event.target.value);
                      if (
                        !ref ||
                        (used.has(event.target.value) &&
                          event.target.value !== key)
                      )
                        return;
                      writeList(
                        kind,
                        list.map((entry, at) =>
                          at === index ? { ...entry, counter: ref } : entry,
                        ),
                      );
                    }}
                    className="rounded-control-sm border-line bg-surface-panel text-fg-primary focus-visible:outline-accent h-7 min-w-0 border px-1 text-xs focus-visible:outline focus-visible:outline-2"
                  >
                    {choices.map((choice) => (
                      <option
                        key={choice.key}
                        value={choice.key}
                        disabled={choice.key !== key && used.has(choice.key)}
                      >
                        {choice.label}
                      </option>
                    ))}
                    {!choices.some((choice) => choice.key === key) && (
                      <option value={key}>{name}</option>
                    )}
                  </select>
                  <InspectorNumericValueControl
                    ariaLabel={`${meta.title} ${name} value`}
                    value={operation.value ?? meta.defaultValue}
                    min={-COUNTER_VALUE_LIMIT}
                    max={COUNTER_VALUE_LIMIT}
                    step={1}
                    live={false}
                    onCommit={(next) => {
                      if (typeof next === "number")
                        writeList(
                          kind,
                          list.map((entry, at) =>
                            at === index
                              ? { ...entry, value: clampInteger(next) }
                              : entry,
                          ),
                        );
                    }}
                  />
                  <button
                    type="button"
                    aria-label={`Remove ${meta.verb} of ${name}`}
                    title={`Remove ${meta.verb} of ${name}`}
                    onClick={() =>
                      writeList(
                        kind,
                        list.filter((_entry, at) => at !== index),
                      )
                    }
                    className="rounded-control-sm text-fg-muted hover:bg-surface-hover hover:text-fg-primary focus-visible:outline-accent flex size-6 items-center justify-center focus-visible:outline focus-visible:outline-2"
                  >
                    <Trash2 aria-hidden="true" className="size-3" />
                  </button>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

function CounterDefinitionsEditor() {
  const nameId = useId();
  const errorId = useId();
  const documentModel = useEditorStore((state) => state.document);
  const definitions = counterDefinitions(documentModel);
  const createCounterDefinition = useEditorStore(
    (state) => state.createCounterDefinition,
  );
  const removeUnused = useEditorStore(
    (state) => state.removeUnusedCounterDefinitions,
  );
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const unusedCount = definitions.filter(
    (definition) => counterUsage(documentModel, definition.id).length === 0,
  ).length;

  function create() {
    const result = createCounterDefinition(draft);
    if ("message" in result) setError(result.message);
    else {
      setDraft("");
      setError(null);
    }
  }

  return (
    <div
      role="group"
      aria-label="Project counters"
      className="rounded-control border-line-subtle bg-surface-panel-secondary/40 flex flex-col gap-1.5 border px-2 py-1.5"
    >
      <div className="text-fg-secondary flex items-center gap-1 text-xs font-medium">
        Project counters
        <InspectorHelpButton help="Named counters shared by the whole project. Elements that use the same counter form one numbering sequence. Renaming keeps every use; deleting removes it from every element." />
      </div>
      {definitions.length === 0 && (
        <p className="text-fg-muted text-[11px]">No counters yet.</p>
      )}
      <ul className="flex flex-col gap-1">
        {definitions.map((definition) => (
          <CounterDefinitionRow
            key={definition.id}
            id={definition.id}
            name={definition.name}
            usage={counterUsage(documentModel, definition.id).length}
          />
        ))}
      </ul>
      <div className="flex items-center gap-1">
        <label htmlFor={nameId} className="sr-only">
          New counter name
        </label>
        <input
          id={nameId}
          value={draft}
          placeholder="New counter name"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => {
            setDraft(event.target.value);
            setError(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              create();
            }
          }}
          className="rounded-control-sm border-line bg-surface-panel text-fg-primary placeholder:text-fg-muted focus-visible:outline-accent h-7 min-w-0 flex-1 border px-1.5 text-xs focus-visible:outline focus-visible:outline-2 aria-invalid:border-red-500"
        />
        <button
          type="button"
          onClick={create}
          className="rounded-control-sm border-line bg-surface-panel text-fg-primary hover:bg-surface-hover focus-visible:outline-accent h-7 shrink-0 border px-2 text-[11px] font-medium focus-visible:outline focus-visible:outline-2"
        >
          Add counter
        </button>
      </div>
      {error && (
        <p
          id={errorId}
          role="alert"
          className="text-[11px] text-red-600 dark:text-red-400"
        >
          {error}
        </p>
      )}
      {unusedCount > 0 && (
        <button
          type="button"
          onClick={removeUnused}
          className="text-accent focus-visible:outline-accent self-start text-[11px] hover:underline focus-visible:outline focus-visible:outline-2"
        >
          Remove unused counters ({unusedCount})
        </button>
      )}
    </div>
  );
}

function CounterDefinitionRow({
  id,
  name,
  usage,
}: {
  id: string;
  name: string;
  usage: number;
}) {
  const renameCounterDefinition = useEditorStore(
    (state) => state.renameCounterDefinition,
  );
  const deleteCounterDefinition = useEditorStore(
    (state) => state.deleteCounterDefinition,
  );
  const [draft, setDraft] = useState(name);
  const [lastName, setLastName] = useState(name);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const errorId = useId();
  // An outside rename (Undo, another view) resyncs the draft.
  if (name !== lastName) {
    setLastName(name);
    setDraft(name);
  }

  function commit() {
    if (draft === name) return;
    const message = renameCounterDefinition(id, draft);
    setError(message);
    if (message) setDraft(name);
  }

  return (
    <li className="flex flex-col gap-0.5">
      <div className="flex items-center gap-1">
        <input
          aria-label={`Counter name: ${name}`}
          value={draft}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit();
            } else if (event.key === "Escape") {
              event.preventDefault();
              setDraft(name);
              setError(null);
            }
          }}
          className="rounded-control-sm border-line bg-surface-panel text-fg-primary focus-visible:outline-accent h-7 min-w-0 flex-1 border px-1.5 text-xs focus-visible:outline focus-visible:outline-2"
        />
        <span
          className="text-fg-muted shrink-0 text-[10px]"
          title={`Used by ${usage} element${usage === 1 ? "" : "s"}`}
        >
          {usage}×
        </span>
        <button
          type="button"
          aria-label={`Delete counter ${name}`}
          title={`Delete counter ${name}`}
          onClick={() => setConfirming(true)}
          className="rounded-control-sm text-fg-muted hover:bg-surface-hover hover:text-fg-primary focus-visible:outline-accent flex size-6 items-center justify-center focus-visible:outline focus-visible:outline-2"
        >
          <Trash2 aria-hidden="true" className="size-3" />
        </button>
      </div>
      {error && (
        <p
          id={errorId}
          role="alert"
          className="text-[11px] text-red-600 dark:text-red-400"
        >
          {error}
        </p>
      )}
      {confirming && (
        <div
          role="alertdialog"
          aria-label={`Delete counter ${name}?`}
          className="rounded-control-sm flex flex-col gap-1 border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
        >
          <p>
            Delete &ldquo;{name}&rdquo;?{" "}
            {usage > 0
              ? `It is used by ${usage} element${usage === 1 ? "" : "s"}; those uses are removed too.`
              : "Nothing uses it."}{" "}
            You can undo this.
          </p>
          <div className="flex gap-1">
            <button
              type="button"
              autoFocus
              onClick={() => {
                setConfirming(false);
                deleteCounterDefinition(id);
              }}
              className="rounded-control-sm focus-visible:outline-accent bg-red-600 px-2 py-0.5 font-medium text-white hover:bg-red-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1"
            >
              Delete
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setConfirming(false);
              }}
              className="rounded-control-sm focus-visible:outline-accent border border-amber-300 px-2 py-0.5 hover:bg-amber-100 focus-visible:outline focus-visible:outline-2 dark:border-amber-800 dark:hover:bg-amber-900"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
