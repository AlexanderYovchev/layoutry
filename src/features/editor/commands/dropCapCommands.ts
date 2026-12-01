import { isFloating } from "@/features/editor/types/display";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { FloatValue } from "@/features/editor/types/display";
import {
  isValidInitialLetter,
  type InitialLetterValue,
} from "@/features/editor/types/initialLetter";

/**
 * BC-17.6 — the ::first-letter drop-cap layout control (Report 1 §10.3):
 * inline (neither field), initial-letter (typography.initialLetter) or a
 * floated drop cap (display.float). The two fields are exclusive: one
 * command sets both, so switching modes is one Undo step. Applied to the
 * nodes as the active target projects them (the store routes it into the
 * ::first-letter rule); an emptied group is removed.
 */
export type DropCapMode =
  | { mode: "inline" }
  | { mode: "initial-letter"; value: InitialLetterValue }
  | { mode: "float"; side: FloatValue };

export function dropCapModeOf(
  node: Pick<EditorElementNode, "display" | "typography">,
): DropCapMode {
  // BC-17.7.A: an explicit float "none" is not a floated drop cap.
  const float = node.display?.float;
  if (isFloating(float)) return { mode: "float", side: float };
  if (node.typography?.initialLetter)
    return { mode: "initial-letter", value: node.typography.initialLetter };
  return { mode: "inline" };
}

function withDropCap(
  node: EditorElementNode,
  dropCap: DropCapMode,
): EditorElementNode {
  const next = { ...node };
  const typography = { ...(node.typography ?? {}) };
  delete typography.initialLetter;
  if (dropCap.mode === "initial-letter")
    typography.initialLetter = dropCap.value;
  if (Object.values(typography).some((value) => value !== undefined))
    next.typography = typography;
  else delete next.typography;
  const display = { ...(node.display ?? {}) };
  delete display.float;
  if (dropCap.mode === "float") display.float = dropCap.side;
  if (Object.values(display).some((value) => value !== undefined))
    next.display = display;
  else delete next.display;
  return next;
}

/** The document with every node in `ids` set to `dropCap`; the same document when invalid or nothing changes. */
export function setDropCapCommand(
  document: EditorElementNode,
  ids: ReadonlySet<string>,
  dropCap: DropCapMode,
): EditorElementNode {
  if (dropCap.mode === "initial-letter" && !isValidInitialLetter(dropCap.value))
    return document;
  const visit = (node: EditorElementNode): EditorElementNode => {
    const own = ids.has(node.id) ? withDropCap(node, dropCap) : node;
    if (!node.children) return own;
    let changed = own !== node;
    const children = node.children.map((child) => {
      const updated = visit(child);
      if (updated !== child) changed = true;
      return updated;
    });
    return changed ? { ...own, children } : own;
  };
  return visit(document);
}
