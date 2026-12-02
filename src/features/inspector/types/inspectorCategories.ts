import type { LogicalSection } from "@/features/editor/commands/logicalConversionCommands";
import type { StyleGroupKey } from "@/features/editor/types/styleClipboard";

/**
 * BC-17.4 — the unified Inspector's styling categories (O3; BC-17.1.3
 * Report 1 §7.3d), in their fixed order. A category is a presentation
 * grouping of existing CSS groups: it owns no data. `groups` are the
 * BC-11 CSS-clipboard groups whose controls live in the category — the
 * category header's Copy/Paste CSS and Reset act on exactly these.
 *
 * Only a category with at least one applicable, implemented subsection
 * renders (Advanced has none yet, so it never shows; Motion shows only
 * because Transition already exists there).
 */
export type InspectorCategoryId =
  | "layout"
  | "size"
  | "spacing"
  | "typography"
  | "fill"
  | "borders"
  | "effects"
  | "shape"
  | "transform"
  | "motion"
  | "counters"
  | "advanced";

export interface InspectorCategoryDescriptor {
  id: InspectorCategoryId;
  label: string;
  /** One-sentence purpose, shown by the header's help button. */
  help: string;
  groups: readonly StyleGroupKey[];
  /** The section whose "Logical sides" disclosure this category carries (P-2). */
  logical?: LogicalSection;
  /** Whether the category starts expanded for a viewer who never toggled it. */
  defaultExpanded: boolean;
}

export const INSPECTOR_CATEGORIES: readonly InspectorCategoryDescriptor[] = [
  {
    id: "layout",
    label: "Layout",
    help: "How this element is displayed and positioned, and how a container arranges its children (Flow, Flexbox, Grid).",
    groups: ["display", "position", "layout", "flexChild", "gridChild"],
    defaultExpanded: true,
  },
  {
    id: "size",
    label: "Size",
    help: "Width, height, their limits and aspect ratio, and how media fits its box. Logical sides follow the writing direction.",
    groups: ["size", "mediaFit"],
    logical: "size",
    defaultExpanded: true,
  },
  {
    id: "spacing",
    label: "Spacing",
    help: "Margin (space outside the element) and padding (space inside it). Logical sides follow the writing direction.",
    groups: ["spacing"],
    logical: "spacing",
    defaultExpanded: true,
  },
  {
    id: "typography",
    label: "Typography",
    help: "Font, size, weight, alignment, spacing and colour of text; wrapping, decoration, font features, shadows and writing direction. On a container, colour, font, style, spacing, transform, alignment and line height reach the text inside it (size and weight don't).",
    groups: ["typography"],
    defaultExpanded: true,
  },
  {
    id: "fill",
    label: "Fill & Background",
    help: "The element's background: a colour, an image or a gradient.",
    groups: ["background"],
    defaultExpanded: true,
  },
  {
    id: "borders",
    label: "Border & Corners",
    help: "Border lines on each side and rounded corners. Logical sides and corners follow the writing direction.",
    groups: ["border", "borderRadius", "outline"],
    logical: "borders",
    defaultExpanded: true,
  },
  {
    id: "effects",
    label: "Effects",
    help: "Shadows, opacity, blur and colour effects.",
    groups: ["boxShadow", "filters"],
    defaultExpanded: true,
  },
  {
    id: "shape",
    label: "Shape & Mask",
    help: "Clips the element to a preset shape.",
    groups: ["shape"],
    defaultExpanded: true,
  },
  {
    id: "transform",
    label: "Transform",
    help: "Moves, rotates or scales the element visually, without changing the layout around it.",
    groups: ["transform"],
    defaultExpanded: true,
  },
  {
    id: "motion",
    label: "Motion",
    help: "How property changes animate (transitions). They run in Preview and in the exported page, never while designing.",
    groups: ["transition"],
    defaultExpanded: true,
  },
  {
    id: "counters",
    label: "Counters & Content",
    help: "Named CSS counters — where a numbering sequence starts (reset), steps (increment) or jumps to a value (set) — and the generated content of ::before, ::after and ::marker, which can show those numbers.",
    groups: ["counters"],
    defaultExpanded: false,
  },
  {
    id: "advanced",
    label: "Advanced",
    help: "Less common CSS properties.",
    groups: [],
    defaultExpanded: false,
  },
];

export function inspectorCategory(
  id: InspectorCategoryId,
): InspectorCategoryDescriptor {
  const category = INSPECTOR_CATEGORIES.find((entry) => entry.id === id);
  if (!category) throw new Error(`Unknown Inspector category: ${id}`);
  return category;
}

/**
 * The subsections the categories hold — one per existing Inspector
 * section (plus the BC-17.4 Counters subsection). Search results and
 * the field index point at these ids.
 */
export type InspectorSubsectionId =
  | "display"
  | "position"
  | "layout"
  | "flexChild"
  | "gridChild"
  | "size"
  | "media"
  | "spacing"
  | "typography"
  | "background"
  | "border"
  | "borderRadius"
  | "outline"
  | "boxShadow"
  | "filters"
  | "shape"
  | "transform"
  | "transition"
  | "counters"
  /** BC-17.6: generated content of ::before, ::after, ::marker. */
  | "generatedContent"
  /** BC-17.6: the ::first-letter drop-cap layout control. */
  | "dropCap"
  /** BC-17.7.B: the Stage B typography subsections. */
  | "text"
  | "textDecoration"
  | "fontFeatures"
  | "textShadow"
  | "direction";

export const SUBSECTION_CATEGORY: Readonly<
  Record<InspectorSubsectionId, InspectorCategoryId>
> = {
  display: "layout",
  position: "layout",
  layout: "layout",
  flexChild: "layout",
  gridChild: "layout",
  size: "size",
  media: "size",
  spacing: "spacing",
  typography: "typography",
  background: "fill",
  border: "borders",
  borderRadius: "borders",
  outline: "borders",
  boxShadow: "effects",
  filters: "effects",
  shape: "shape",
  transform: "transform",
  transition: "motion",
  counters: "counters",
  generatedContent: "counters",
  dropCap: "typography",
  text: "typography",
  textDecoration: "typography",
  fontFeatures: "typography",
  textShadow: "typography",
  direction: "typography",
};

export const SUBSECTION_LABELS: Readonly<
  Record<InspectorSubsectionId, string>
> = {
  display: "Display & Visibility",
  position: "Position",
  layout: "Content Layout",
  flexChild: "Flex item",
  gridChild: "Grid item",
  size: "Size",
  media: "Media",
  spacing: "Spacing",
  typography: "Typography",
  background: "Background",
  border: "Border",
  borderRadius: "Border Radius",
  outline: "Outline",
  boxShadow: "Box Shadow",
  filters: "Visual Effects",
  shape: "Shape",
  transform: "Transform",
  transition: "Transition",
  counters: "Counters",
  generatedContent: "Generated Content",
  dropCap: "Drop Cap",
  text: "Text",
  textDecoration: "Decoration",
  fontFeatures: "Font features",
  textShadow: "Text shadow",
  direction: "Direction & writing mode",
};
