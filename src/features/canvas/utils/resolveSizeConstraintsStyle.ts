import { flowGeometryOf } from "@/features/editor/utils/flowGeometry";
import { getSizeConstraints, isValidSizeConstraintValue, type SizeConstraints } from "@/features/editor/types/sizeConstraints";
import { isSizeLength, sizeValueCss, type MaxSizeValue, type MinSizeValue } from "@/features/editor/types/sizing";
import type { ContainerLayoutMode } from "@/features/editor/types/layout";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { CSSProperties } from "react";

/**
 * The single owner of this node's final CSS maxWidth/maxHeight/minWidth/
 * minHeight (Checkpoint 5.7). Before this checkpoint, elementDimensionsStyle
 * unconditionally added `maxWidth: "100%", maxHeight: "100%"` to every
 * *resized* Flow node — real, load-bearing containment (Checkpoint 3.4.3):
 * it's what lets a resized child's own preferredWidth/preferredHeight
 * survive its parent later shrinking, without ever overflowing that
 * parent in the meantime (see elementDimensionsStyle's own doc comment
 * for the full reasoning) — not editor-only chrome, and not something
 * this checkpoint strips out.
 *
 * Now that a user can also set a real, explicit CSS max-width/max-height
 * (`sizeConstraints`), the two must compose rather than fight over which
 * resolver's spread happens to run last: `elementDimensionsStyle` no
 * longer touches maxWidth/maxHeight at all (see that file's own doc
 * comment) — this resolver owns both properties fully, for every node,
 * resized or not. When BOTH the legacy Flow containment and an explicit
 * user max apply to the same axis, the two compose into one CSS value via
 * `min(100%, <userMax>px)` — the browser picks whichever is smaller at
 * render time, so neither constraint is ever silently dropped. Free
 * children never get the legacy 100% containment (freeChildStyle's own
 * doc comment already explains why: independent absolute-positioned
 * geometry has no such containment need), so only a Flow node's own
 * `dimensions` triggers it here.
 *
 * minWidth/minHeight have no legacy counterpart to compose with — a
 * user's own value, when valid, is emitted as-is.
 *
 * Every field is resolved independently: a malformed value for one
 * constraint never suppresses a valid sibling constraint, and malformed
 * sizeConstraints data never throws.
 */
/**
 * BC-17.7.D — typed constraints (format 4.3 forms) and typed Flow sizes join
 * the same composition, per axis:
 * - The legacy containment (max 100%) applies on an axis whose Flow size is
 *   authored: both axes for the px pair (exactly as before), and the
 *   authored axes of any other size (a size the user set never escapes its
 *   parent — the BC-17.7.D form of Checkpoint 3.4.3's rule).
 * - A user max that is a LENGTH (any unit) composes as min(100%, <max>);
 *   "none" adds no limit of its own (containment alone). An intrinsic max
 *   keyword can't be composed inside min() (CSS math functions don't take
 *   intrinsic keywords): containment wins on that axis and the keyword is
 *   reported as not applied (maxKeywordOverriddenByContainment); without
 *   containment the keyword prints as authored.
 * - Legacy px numbers print exactly as before; typed min values print as
 *   authored.
 */
export function maxKeywordOverriddenByContainment(node: EditorElementNode, parentLayoutMode: ContainerLayoutMode, axis: "width" | "height"): boolean {
  const constraints = getSizeConstraints(node);
  const max = axis === "width" ? constraints.maxWidth : constraints.maxHeight;
  return typeof max === "object" && !isSizeLength(max) && max.keyword !== "none" && containmentApplies(node, parentLayoutMode, axis);
}

/**
 * Whether the Flow containment (max 100%) applies on `axis`: a Flow
 * element whose width/height on that axis is authored. Logical inline/block
 * sizes are NOT contained (unchanged since BC-17.4: the frozen exports
 * depend on it) — the size conversion commands account for this.
 */
export function containmentApplies(node: EditorElementNode, parentLayoutMode: ContainerLayoutMode, axis: "width" | "height"): boolean {
  if (parentLayoutMode === "free") return false;
  // BC-17.7.A: a px Flow size (format 4.3 size group) — the same condition format 4.2's node.dimensions was.
  if (flowGeometryOf(node) !== undefined) return true;
  return node.size?.[axis] !== undefined;
}

/** One constraint as CSS text: a valid legacy px number, a typed value, or undefined (unset or malformed). */
function constraintCss(value: number | MinSizeValue | MaxSizeValue | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "number") return isValidSizeConstraintValue(value) ? `${value}px` : undefined;
  return sizeValueCss(value);
}

export function maxStyle(value: number | MaxSizeValue | undefined, contained: boolean): string | undefined {
  const text = constraintCss(value);
  if (!contained) return text === "none" ? undefined : text;
  if (text === undefined || text === "none") return "100%";
  if (typeof value === "object" && !isSizeLength(value)) return "100%";
  return `min(100%, ${text})`;
}

export function resolveSizeConstraintsStyle(
  node: EditorElementNode,
  parentLayoutMode: ContainerLayoutMode,
  /** Typed constraints print by default (BC-17.7.D) and in conditional rules too since BC-17.7.E (B2-OD-2); `typedForms: false` keeps only legacy px numbers. */
  options: { typedForms?: boolean } = {},
): CSSProperties {
  const all = getSizeConstraints(node);
  const legacyOnly = <T,>(value: T): T | undefined => (options.typedForms === false && typeof value === "object" ? undefined : value);
  const constraints: SizeConstraints = {
    minWidth: legacyOnly(all.minWidth),
    minHeight: legacyOnly(all.minHeight),
    maxWidth: legacyOnly(all.maxWidth),
    maxHeight: legacyOnly(all.maxHeight),
  };
  const style: CSSProperties = {};
  const maxWidth = maxStyle(constraints.maxWidth, containmentApplies(node, parentLayoutMode, "width"));
  const maxHeight = maxStyle(constraints.maxHeight, containmentApplies(node, parentLayoutMode, "height"));
  if (maxWidth !== undefined) style.maxWidth = maxWidth;
  if (maxHeight !== undefined) style.maxHeight = maxHeight;
  const minWidth = constraintCss(constraints.minWidth);
  const minHeight = constraintCss(constraints.minHeight);
  if (minWidth !== undefined) style.minWidth = minWidth;
  if (minHeight !== undefined) style.minHeight = minHeight;
  return style;
}
