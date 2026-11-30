"use client";

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { FORCED_STATE_CHANGE_EVENT } from "@/lib/forcedStateEvent";

import {
  documentInnerClass,
  documentNodeClass,
} from "@/features/canvas/styling/documentStyleCompiler";
import { conditionAuthorability } from "@/features/editor/commands/stateStylingCommands";
import { resolveAncestorScope } from "@/features/editor/rules/inactiveStyling";
import {
  selectActiveLiveGesture,
  selectStylingCondition,
  useEditorStore,
} from "@/features/editor/stores/useEditorStore";
import type { EditorElementNode } from "@/features/editor/types/document";
import type {
  StateAtom,
  StyleCondition,
} from "@/features/editor/types/styleRules";
import {
  findAncestorChain,
  findNodeById,
} from "@/features/editor/utils/findNodeById";

/**
 * BC-17.5 — forced Design state simulation (BC-17.1.3 Report 1 §6.8).
 *
 * While the Inspector edits a state, the Design surface shows it: the
 * selected element(s) — or, for an ancestor state, each element's own
 * resolved ancestor — carry data-ly-force="<atom> …", which the Design
 * stylesheet's forced selectors match (interaction atoms compile ONLY to
 * that form in Design, so the real pointer and focus never restyle the
 * document; document-attribute atoms also keep their truthful real form).
 *
 * Temporary editor UI state: written on the DOM by this hook only — never
 * in the document, history, saves, the clipboard, Preview (the attribute is
 * only ever set on the Design surface) or the export (which never sees the
 * Canvas DOM). Every change of selection, condition, document, mode or
 * gesture recomputes it from scratch, so nothing stale survives a deleted
 * element or ancestor.
 *
 * Gestures measure the static editing appearance: any pointerdown on the
 * surface removes the simulation synchronously (capture phase, before a
 * drag/resize/snap session reads a rect) until the pointer is released,
 * and it stays off while a live geometry gesture is open.
 */

const FORCE_ATTRIBUTE = "data-ly-force";

/** Element id → the atoms forced on it, for the current selection and condition. */
export function forcedStateTargets(
  document: EditorElementNode,
  ids: readonly string[],
  condition: StyleCondition | null,
): Map<string, StateAtom[]> {
  const targets = new Map<string, StateAtom[]>();
  if (!condition) return targets;
  const add = (id: string, atoms: readonly StateAtom[]) =>
    targets.set(id, [...new Set([...(targets.get(id) ?? []), ...atoms])]);
  for (const id of ids) {
    const node = findNodeById(document, id);
    if (!node) continue;
    const ancestors = findAncestorChain(document, id).reverse();
    if (!conditionAuthorability(node, ancestors, condition).ok) continue;
    if (condition.self && condition.self.length > 0) add(id, condition.self);
    if (condition.ancestor) {
      const resolved = resolveAncestorScope(
        condition.ancestor.scope,
        ancestors,
      );
      if (resolved) add(resolved.id, [condition.ancestor.atom]);
    }
  }
  return targets;
}

function clearForced(root: ParentNode) {
  for (const element of root.querySelectorAll(`[${FORCE_ATTRIBUTE}]`))
    element.removeAttribute(FORCE_ATTRIBUTE);
}

export function useForcedStateSimulation(
  surfaceRef: RefObject<HTMLElement | null>,
  surface: "design" | "preview",
) {
  const document = useEditorStore((state) => state.document);
  const ids = useEditorStore((state) => state.selection.ids);
  const condition = useEditorStore(selectStylingCondition);
  // BC-17.5.1: only a GEOMETRY gesture suspends the simulation (it must
  // measure static geometry). A live styling gesture in a state (gradient
  // stop, slider, shadow drag) keeps it, so the edited state stays visible.
  const gestureOpen = useEditorStore((state) => {
    const gesture = selectActiveLiveGesture(state);
    return (
      gesture !== null &&
      Object.values(gesture.slices).some(
        (slice) => slice === "free-geometry" || slice === "flow-size",
      )
    );
  });
  const applied = useRef("");
  const [pointerDown, setPointerDown] = useState(false);

  // Synchronous suspension for gestures: before any session measures geometry.
  useEffect(() => {
    const root = surfaceRef.current;
    if (!root || surface !== "design") return;
    const down = () => {
      clearForced(root);
      setPointerDown(true);
    };
    const up = () => setPointerDown(false);
    root.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    return () => {
      root.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
    };
  }, [surfaceRef, surface]);

  useLayoutEffect(() => {
    const root = surfaceRef.current;
    if (!root) return;
    clearForced(root);
    if (surface !== "design" || pointerDown || gestureOpen) return;
    const signature: string[] = [];
    for (const [id, atoms] of forcedStateTargets(document, ids, condition)) {
      const selector = `.${CSS.escape(documentNodeClass(id))}, .${CSS.escape(documentInnerClass(id))}`;
      for (const element of root.querySelectorAll(selector))
        element.setAttribute(FORCE_ATTRIBUTE, atoms.join(" "));
      signature.push(`${id}=${atoms.join(" ")}`);
    }
    // BC-17.5.1: tell computed-style readers (Inspector effective values) the simulation changed.
    const next = signature.join("|");
    if (next !== applied.current) {
      applied.current = next;
      window.dispatchEvent(new Event(FORCED_STATE_CHANGE_EVENT));
    }
  });

  // Leaving Design, or unmounting the Canvas, never leaves an attribute behind.
  useEffect(() => {
    const root = surfaceRef.current;
    return () => {
      if (root) clearForced(root);
    };
  }, [surfaceRef]);
}

/** The simulation as a component that renders nothing (it re-renders alone on selection/state changes). */
export function ForcedStateSimulation({
  surfaceRef,
  surface,
}: {
  surfaceRef: RefObject<HTMLElement | null>;
  surface: "design" | "preview";
}) {
  useForcedStateSimulation(surfaceRef, surface);
  return null;
}
