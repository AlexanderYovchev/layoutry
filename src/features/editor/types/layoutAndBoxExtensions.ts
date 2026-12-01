import type { BorderStyleValue } from "@/features/editor/types/border";
import type { CursorValue } from "@/features/editor/types/display";
import type { GradientSettings } from "@/features/editor/types/gradient";
import type {
  FixedLength,
  GapLength,
  SizeLength,
  TextLength,
} from "@/features/editor/types/sizing";

/**
 * BC-17.7.A — typed foundations for multi-column layout (OD-2, BC-17.7.F),
 * border images and scrolling/scrollbars (BC-17.7.G). Persisted and
 * validated from format 4.3; not rendered or authorable yet.
 */

// --- Image sources (border-image, cursor) ----------------------------------

/**
 * An image used by CSS: the SAME source policy as background images
 * (isValidBackgroundImageUrl: an uploaded image's data URL, a project path or
 * an http(s) URL; whitespace, quotes, backticks and backslashes refused so
 * it can never break out of url("…")). Export packages and polices it
 * through the existing background-image pipeline (BC-07 assets,
 * exportUrlPolicy) — no second URL field type exists.
 */
export interface ImageSourceRef {
  kind: "image";
  src: string;
}

// --- Multi-column (requires Normal Flow or a text element; BC-17.7.F) -------

export const MAX_COLUMN_COUNT = 12;
export interface MultiColumnSettings {
  /** column-count: 1–12 or auto. */
  count?: number | { keyword: "auto" };
  /** column-width: a length > 0 or auto. */
  width?: SizeLength | { keyword: "auto" };
  /** column-gap: normal or a length ≥ 0. */
  gap?: GapLength | { keyword: "normal" };
  rule?: { width?: FixedLength; style?: BorderStyleValue; color?: string };
  fill?: "balance" | "auto";
  /** column-span on THIS element (a child of a multi-column container). */
  span?: "none" | "all";
}

// --- Border image (BC-17.7.G) -----------------------------------------------

/** border-image-slice: per side a number ≥ 0 (image px) or a percentage; `fill` keeps the middle. */
export type BorderImageSliceValue = { number: number } | { percent: number };
/** border-image-width: per side a length ≥ 0, a number (multiple of border-width) or auto. */
export type BorderImageWidthValue =
  TextLength | { number: number } | { keyword: "auto" };
/** border-image-outset: per side a length ≥ 0 or a number. */
export type BorderImageOutsetValue = FixedLength | { number: number };
export const BORDER_IMAGE_REPEAT_VALUES = [
  "stretch",
  "repeat",
  "round",
  "space",
] as const;
export type BorderImageRepeatValue =
  (typeof BORDER_IMAGE_REPEAT_VALUES)[number];
export interface FourSides<T> {
  top: T;
  right: T;
  bottom: T;
  left: T;
}
export interface BorderImageSettings {
  source?: { kind: "gradient"; gradient: GradientSettings } | ImageSourceRef;
  slice?: { sides: FourSides<BorderImageSliceValue>; fill?: true };
  width?: FourSides<BorderImageWidthValue>;
  outset?: FourSides<BorderImageOutsetValue>;
  repeat?: { x: BorderImageRepeatValue; y: BorderImageRepeatValue };
  /** box-decoration-break (prints -webkit- too; O15: WebKit needs the prefix). */
  boxDecorationBreak?: "slice" | "clone";
}

// --- Scrolling and scrollbars (BC-17.7.G) -----------------------------------

export const SCROLL_SNAP_AXIS_VALUES = [
  "x",
  "y",
  "block",
  "inline",
  "both",
] as const;
export const SCROLL_SNAP_ALIGN_VALUES = [
  "none",
  "start",
  "end",
  "center",
] as const;
export type ScrollSnapAlignValue = (typeof SCROLL_SNAP_ALIGN_VALUES)[number];
export const OVERSCROLL_VALUES = ["auto", "contain", "none"] as const;
export type OverscrollValue = (typeof OVERSCROLL_VALUES)[number];
export interface ScrollEdges {
  top?: TextLength;
  right?: TextLength;
  bottom?: TextLength;
  left?: TextLength;
}
export interface ScrollLogicalEdges {
  blockStart?: TextLength;
  blockEnd?: TextLength;
  inlineStart?: TextLength;
  inlineEnd?: TextLength;
}

/**
 * QA-06 — scrollbar styling, fully typed. Two independent mechanisms:
 * - STANDARD (`scrollbar-color`, `scrollbar-width`) — O15: Chromium and
 *   Firefox (headed probe); WebKit ignores them.
 * - VENDOR PARTS (`::-webkit-scrollbar`, `-track`, `-thumb`, and the thumb's
 *   own :hover) — O15: Chromium and WebKit; Firefox ignores them.
 * Interaction (documented for BC-17.7.G): Chromium IGNORES the vendor parts
 * whenever scrollbar-color or scrollbar-width is set on the element, so the
 * Inspector warns when both are authored; nothing is dropped automatically.
 * The vendor parts are NOT user-addressable styling targets or selectors:
 * they are typed properties of this element's scroll group, printed by the
 * compiler as fixed pseudo-elements of the element's own selector. Each part
 * holds only background colour, border radius and (bar only) size.
 */
export interface ScrollbarSettings {
  color?: { thumb: string; track: string };
  width?: "auto" | "thin" | "none";
  webkit?: {
    /** ::-webkit-scrollbar width/height in px (2–32). */
    size?: number;
    bar?: { background?: string };
    track?: { background?: string; radius?: TextLength };
    thumb?: { background?: string; radius?: TextLength };
    /** ::-webkit-scrollbar-thumb:hover — the thumb's own native hover, not an element state. */
    thumbHover?: { background?: string };
  };
}
export const MIN_WEBKIT_SCROLLBAR_SIZE = 2;
export const MAX_WEBKIT_SCROLLBAR_SIZE = 32;

/**
 * A scroll container's (snapType, padding, behavior, overscroll, scrollbar)
 * and a scroll child's (snapAlign, snapStop, margin) settings. Conditions
 * (BC-17.7.G registry): snap/padding/margin/overscroll/scrollbar colours may
 * vary per state; `behavior` (behavioural) and the vendor part SIZE stay
 * Default-only (a size change per state would reflow the scroll container's
 * content box mid-interaction).
 */
export interface ScrollSettings {
  snapType?:
    | {
        axis: (typeof SCROLL_SNAP_AXIS_VALUES)[number];
        strictness: "mandatory" | "proximity";
      }
    | { keyword: "none" };
  snapAlign?: { block: ScrollSnapAlignValue; inline: ScrollSnapAlignValue };
  snapStop?: "normal" | "always";
  padding?: ScrollEdges;
  paddingLogical?: ScrollLogicalEdges;
  margin?: ScrollEdges;
  marginLogical?: ScrollLogicalEdges;
  behavior?: "auto" | "smooth";
  overscroll?: { x?: OverscrollValue; y?: OverscrollValue };
  scrollbar?: ScrollbarSettings;
}

// --- Image cursor (BC-17.7.G) -------------------------------------------------

/** A custom image cursor: the image (background-image source policy), an optional hotspot (0–128 px each) and the required keyword fallback. */
export interface ImageCursor {
  image: ImageSourceRef;
  hotspot?: { x: number; y: number };
  /** The keyword cursor used when the image can't be shown (CSS requires one). */
  fallback: CursorValue;
}
export const MAX_CURSOR_HOTSPOT = 128;
