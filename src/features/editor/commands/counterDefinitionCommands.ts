import { referencedCounterIds } from "@/features/editor/commands/counterReferenceCommands";
import {
  COUNTER_OPERATION_KINDS,
  generateCounterId,
  MAX_COUNTER_DEFINITIONS,
  type CounterDefinition,
  type CounterOperations,
  type CounterRef,
} from "@/features/editor/types/counters";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  isValidAssetName,
  MAX_ASSET_NAME_LENGTH,
  normalizeAssetName,
} from "@/features/editor/types/styleAssets";
import type {
  ContentPart,
  StyleRule,
} from "@/features/editor/types/styleRules";

/**
 * BC-17.4 — managing the document's counter definitions (P-4; BC-17.1.3
 * Report 1 §4.11.1, §4.11.5). Definitions live on the document root
 * (styleAssets.counters); elements reference them by stable id, so a
 * rename never touches a reference and two definitions never merge.
 *
 * Pure functions: each returns the next document (or a validation
 * message) and the store records it as one history entry. Nothing here
 * runs implicitly — opening the Counters & Content category never creates
 * a definition.
 */

export type CounterNameCheck =
  { ok: true; name: string } | { ok: false; message: string };

const NO_COUNTERS: readonly CounterDefinition[] = [];

/** The document's definitions (a stable empty array when there are none, so it is safe as a store selector result). */
export function counterDefinitions(
  document: EditorElementNode,
): readonly CounterDefinition[] {
  return document.styleAssets?.counters ?? NO_COUNTERS;
}

/** Validates a display name against the BC-17.2 rules (1–64 characters after normalization, no control characters, unique per document). */
export function checkCounterName(
  document: EditorElementNode,
  name: string,
  exceptId?: string,
): CounterNameCheck {
  const trimmed = name.trim().replace(/\s+/gu, " ");
  if (trimmed.length === 0)
    return { ok: false, message: "Enter a name for the counter." };
  if (!isValidAssetName(trimmed))
    return {
      ok: false,
      message: `Use 1–${MAX_ASSET_NAME_LENGTH} characters, without control characters.`,
    };
  const normalized = normalizeAssetName(trimmed);
  const clash = counterDefinitions(document).find(
    (definition) =>
      definition.id !== exceptId &&
      normalizeAssetName(definition.name) === normalized,
  );
  if (clash)
    return {
      ok: false,
      message: `A counter named "${clash.name}" already exists.`,
    };
  return { ok: true, name: trimmed };
}

function withDefinitions(
  document: EditorElementNode,
  counters: CounterDefinition[],
): EditorElementNode {
  const assets = { ...document.styleAssets };
  if (counters.length > 0) assets.counters = counters;
  else delete assets.counters;
  const next = { ...document };
  if (Object.keys(assets).length > 0) next.styleAssets = assets;
  else delete next.styleAssets;
  return next;
}

export type CounterCommandResult =
  | { status: "ok"; document: EditorElementNode; id?: string }
  | { status: "invalid"; message: string };

export function createCounterDefinition(
  document: EditorElementNode,
  name: string,
  id: string = generateCounterId(),
): CounterCommandResult {
  const check = checkCounterName(document, name);
  if (!check.ok) return { status: "invalid", message: check.message };
  const existing = counterDefinitions(document);
  if (existing.length >= MAX_COUNTER_DEFINITIONS)
    return {
      status: "invalid",
      message: `A project can have at most ${MAX_COUNTER_DEFINITIONS} counters.`,
    };
  let freshId = id;
  while (existing.some((definition) => definition.id === freshId))
    freshId = generateCounterId();
  return {
    status: "ok",
    document: withDefinitions(document, [
      ...existing,
      { id: freshId, name: check.name },
    ]),
    id: freshId,
  };
}

export function renameCounterDefinition(
  document: EditorElementNode,
  id: string,
  name: string,
): CounterCommandResult {
  const existing = counterDefinitions(document);
  const current = existing.find((definition) => definition.id === id);
  if (!current)
    return { status: "invalid", message: "That counter no longer exists." };
  const check = checkCounterName(document, name, id);
  if (!check.ok) return { status: "invalid", message: check.message };
  if (check.name === current.name) return { status: "ok", document };
  return {
    status: "ok",
    document: withDefinitions(
      document,
      existing.map((definition) =>
        definition.id === id ? { ...definition, name: check.name } : definition,
      ),
    ),
  };
}

const refersTo = (ref: CounterRef, id: string) =>
  ref.kind === "document" && ref.id === id;

function operationsWithout(
  operations: CounterOperations | undefined,
  id: string,
): CounterOperations | undefined {
  if (!operations) return operations;
  const next: CounterOperations = {};
  for (const kind of COUNTER_OPERATION_KINDS) {
    const kept = (operations[kind] ?? []).filter(
      (operation) => !refersTo(operation.counter, id),
    );
    if (kept.length > 0) next[kind] = kept;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

function partReferences(part: ContentPart, id: string): boolean {
  return (
    (part.kind === "counter" || part.kind === "counters") &&
    refersTo(part.counter, id)
  );
}

function ruleWithout(rule: StyleRule, id: string): StyleRule {
  const groups = { ...rule.groups };
  const counters = operationsWithout(rule.groups.counters, id);
  if (counters) groups.counters = counters;
  else delete groups.counters;
  const next: StyleRule = { ...rule, groups };
  if (rule.content?.kind === "parts") {
    const parts = rule.content.parts.filter(
      (part) => !partReferences(part, id),
    );
    if (parts.length === 0) next.content = { kind: "empty" };
    else next.content = { ...rule.content, parts };
  }
  return next;
}

function nodeReferences(node: EditorElementNode, id: string): boolean {
  return referencedCounterIds([{ ...node, children: undefined }]).has(id);
}

function subtreeWithout(
  node: EditorElementNode,
  id: string,
): EditorElementNode {
  let next = node;
  if (nodeReferences(node, id)) {
    next = { ...node };
    const counters = operationsWithout(node.counters, id);
    if (counters) next.counters = counters;
    else delete next.counters;
    if (node.styleRules) {
      // BC-17.6.1 (QA-08A): a rule that held nothing but this counter's
      // operations is left with no styling and no content — not a valid
      // rule (the schema refuses it), so it goes with the reference.
      const rules = node.styleRules
        .map((rule) => ruleWithout(rule, id))
        .filter(
          (rule) =>
            rule.content !== undefined || Object.keys(rule.groups).length > 0,
        );
      if (rules.length > 0) next.styleRules = rules;
      else delete next.styleRules;
    }
  }
  if (!node.children) return next;
  let changed = false;
  const children = node.children.map((child) => {
    const updated = subtreeWithout(child, id);
    if (updated !== child) changed = true;
    return updated;
  });
  return changed ? { ...next, children } : next;
}

/** The ids of the elements that reference counter `id` (operations or content parts). */
export function counterUsage(
  document: EditorElementNode,
  id: string,
): string[] {
  const users: string[] = [];
  const visit = (node: EditorElementNode) => {
    if (nodeReferences(node, id)) users.push(node.id);
    node.children?.forEach(visit);
  };
  visit(document);
  return users;
}

/**
 * Removes the definition AND every reference to it (operations and
 * content parts), so nothing can dangle — the approved delete workflow
 * (the Inspector confirms it with the usage count first).
 */
export function deleteCounterDefinition(
  document: EditorElementNode,
  id: string,
): CounterCommandResult {
  const existing = counterDefinitions(document);
  if (!existing.some((definition) => definition.id === id))
    return { status: "invalid", message: "That counter no longer exists." };
  const cleaned = subtreeWithout(document, id);
  return {
    status: "ok",
    document: withDefinitions(
      cleaned,
      existing.filter((definition) => definition.id !== id),
    ),
  };
}

/** Removes every definition that nothing references (they print nothing either way). */
export function removeUnusedCounterDefinitions(
  document: EditorElementNode,
): CounterCommandResult {
  const used = referencedCounterIds([document]);
  const existing = counterDefinitions(document);
  const kept = existing.filter((definition) => used.has(definition.id));
  if (kept.length === existing.length) return { status: "ok", document };
  return { status: "ok", document: withDefinitions(document, kept) };
}
