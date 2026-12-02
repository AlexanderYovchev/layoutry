import type { EditorElementNode } from "@/features/editor/types/document";
import type { StyleRuleGroups } from "@/features/editor/types/styleRules";

/** Answers whether a document can still be saved as a project file. */
export type DocumentSaveLimitGuard = (document: EditorElementNode) => boolean;

let registeredGuard: DocumentSaveLimitGuard | undefined;

/**
 * Lets the project feature, which owns the `.layoutry` format and its size
 * limit, tell the editor whether a proposed document still fits (BC-07.2).
 * The editor can't import the project feature (that feature already depends
 * on the editor), so the project workspace registers its check here when it
 * mounts. Returns the unregister function. With nothing registered, as in
 * editor-only unit tests, every document fits.
 */
export function registerDocumentSaveLimitGuard(guard: DocumentSaveLimitGuard): () => void {
  registeredGuard = guard;
  return () => {
    if (registeredGuard === guard) registeredGuard = undefined;
  };
}

/** Whether `document` can still be saved, by the registered project rule. */
export function documentFitsSaveLimit(document: EditorElementNode): boolean {
  return registeredGuard ? registeredGuard(document) : true;
}

const EMBEDDED_DATA_URL = /^\s*data:/i;

const isEmbedded = (source: string | undefined) => source !== undefined && EMBEDDED_DATA_URL.test(source);

/** The image-source fields a set of styling groups can hold (base groups, or a rule's groups). */
type ImageSourceGroups = Pick<StyleRuleGroups, "background" | "borderImage" | "display">;

/**
 * BC-17.7.A.1 (A-QA-03): every CSS image source a set of groups can carry —
 * a background image, a border-image image source (format 4.3) and an
 * image cursor (format 4.3) — all self-contained strings under the one
 * background-image URL rule (no separately stored asset to reference).
 */
function groupsHaveEmbeddedImage(groups: ImageSourceGroups): boolean {
  const source = groups.borderImage?.source;
  const cursor = groups.display?.cursor;
  return (
    isEmbedded(groups.background?.image) ||
    (source?.kind === "image" && isEmbedded(source.src)) ||
    (typeof cursor === "object" && isEmbedded(cursor.image.src))
  );
}

/**
 * Whether a subtree carries inline `data:` image or media data in a source
 * field (src, poster, or a CSS image source in the element's own groups or
 * in its style rules) — the only content that can make a copy large enough
 * to matter. Paste and duplicate check the save limit only then, so
 * ordinary copies cost nothing extra. Iterative.
 */
export function subtreeHasEmbeddedData(root: EditorElementNode): boolean {
  const pending: EditorElementNode[] = [root];
  while (pending.length > 0) {
    const node = pending.pop()!;
    if (
      isEmbedded(node.src) ||
      isEmbedded(node.poster) ||
      groupsHaveEmbeddedImage(node) ||
      (node.styleRules ?? []).some((rule) => groupsHaveEmbeddedImage(rule.groups))
    )
      return true;
    if (node.children) pending.push(...node.children);
  }
  return false;
}
