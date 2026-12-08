import type {
  ContextCapability,
  StylingApplicability,
} from "@/features/editor/rules/stylingContextPredicates";
import {
  INSPECTOR_CATEGORIES,
  SUBSECTION_CATEGORY,
  SUBSECTION_LABELS,
  type InspectorCategoryId,
  type InspectorSubsectionId,
} from "@/features/inspector/types/inspectorCategories";

/**
 * BC-17.4 — the static property index behind Inspector search (O3;
 * BC-17.1.3 Report 1 §7.3c). It describes every implemented styling field
 * WITHOUT mounting any control: search works on collapsed (unmounted)
 * categories. Each field names its subsection; whether that subsection —
 * and, for logical fields, the field itself — applies to the current
 * selection is decided by the caller from the capability registry and the
 * context predicates, so a recognized property that doesn't apply is
 * explained, never reported as unknown.
 *
 * Fields that are planned but not implemented are listed separately with
 * their checkpoint, so searching for them says when they arrive instead
 * of exposing an unfinished control.
 */

export interface InspectorFieldDescriptor {
  id: string;
  label: string;
  subsection: InspectorSubsectionId;
  /** CSS property names (physical and logical, kebab-case). */
  css: readonly string[];
  /** Common terms people search with. */
  aliases: readonly string[];
  /** A context predicate that governs this one field (logical twins: Free layout is physical). */
  context?: ContextCapability;
  /** Shown inside the Logical sides disclosure. */
  logical?: boolean;
}

const field = (
  id: string,
  label: string,
  subsection: InspectorSubsectionId,
  css: readonly string[],
  aliases: readonly string[] = [],
  extra: Pick<InspectorFieldDescriptor, "context" | "logical"> = {},
): InspectorFieldDescriptor => ({
  id,
  label,
  subsection,
  css,
  aliases,
  ...extra,
});

const sides = (prefix: string) =>
  ["top", "right", "bottom", "left"].map((side) => `${prefix}-${side}`);

export const INSPECTOR_FIELDS: readonly InspectorFieldDescriptor[] = [
  // Layout — Display & Visibility
  field(
    "display",
    "Display",
    "display",
    ["display"],
    ["inline", "block", "hide", "none"],
  ),
  field(
    "visibility",
    "Visibility",
    "display",
    ["visibility"],
    ["hidden", "show", "invisible"],
  ),
  field(
    "overflow",
    "Overflow",
    "display",
    ["overflow", "overflow-x", "overflow-y"],
    ["scroll", "clip", "scrollbar", "hidden content"],
  ),
  field(
    "pointerEvents",
    "Pointer Events",
    "display",
    ["pointer-events"],
    ["click through", "clickable"],
  ),
  field("cursor", "Cursor", "display", ["cursor"], ["mouse pointer", "hand"]),
  field(
    "userSelect",
    "User Select",
    "display",
    ["user-select"],
    ["text selection", "selectable"],
  ),
  // Layout — Position
  field(
    "position",
    "Position",
    "position",
    ["position"],
    ["absolute", "relative", "fixed", "sticky", "positioning"],
  ),
  field(
    "offsets",
    "Offsets",
    "position",
    ["top", "right", "bottom", "left", "inset"],
    ["offset", "placement"],
  ),
  // BC-17.7.D: the logical insets, in the Position section's Logical sides disclosure.
  ...([
    ["insetBlockStart", "Inset block start", "inset-block-start"],
    ["insetBlockEnd", "Inset block end", "inset-block-end"],
    ["insetInlineStart", "Inset inline start", "inset-inline-start"],
    ["insetInlineEnd", "Inset inline end", "inset-inline-end"],
  ] as const).map(([id, label, css]) =>
    field(id, label, "position", [css, css.startsWith("inset-block") ? "inset-block" : "inset-inline"], ["logical offset", "logical position", "logical inset"], {
      context: "logicalInsets",
      logical: true,
    }),
  ),
  field(
    "zIndex",
    "Z-index",
    "position",
    ["z-index"],
    ["stacking", "layer order", "bring to front"],
  ),
  // Layout — Content Layout
  field(
    "layoutMode",
    "Layout mode",
    "layout",
    [],
    ["flow", "free layout", "free", "auto layout"],
  ),
  field(
    "flowDisplay",
    "Display (Flow, Flexbox, Grid)",
    "layout",
    ["display"],
    ["flexbox", "flex", "grid", "layout type"],
  ),
  field(
    "flexDirection",
    "Direction",
    "layout",
    ["flex-direction"],
    ["row", "column", "flex direction"],
  ),
  field("flexWrap", "Wrap", "layout", ["flex-wrap"], ["wrapping"]),
  field(
    "justifyContent",
    "Justify content",
    "layout",
    ["justify-content"],
    ["distribute", "main axis alignment"],
  ),
  field(
    "alignItems",
    "Align items",
    "layout",
    ["align-items"],
    ["cross axis alignment", "vertical align"],
  ),
  field(
    "gap",
    "Gap",
    "layout",
    ["gap", "row-gap", "column-gap"],
    ["gutter", "spacing between"],
  ),
  field(
    "gridColumns",
    "Columns",
    "layout",
    ["grid-template-columns"],
    ["grid columns", "tracks"],
  ),
  field(
    "gridRows",
    "Rows",
    "layout",
    ["grid-template-rows"],
    ["grid rows", "tracks"],
  ),
  // BC-17.7.C: advanced Flexbox and Grid (container).
  field(
    "alignContent",
    "Align content",
    "layout",
    ["align-content", "place-content"],
    ["wrapped lines", "distribute rows"],
  ),
  field(
    "gridPreset",
    "Grid preset",
    "layout",
    [],
    ["holy grail", "sidebar layout", "responsive cards", "equal columns"],
  ),
  field(
    "gridTrackEditor",
    "Column and row tracks",
    "layout",
    ["grid-template", "repeat", "minmax", "fit-content"],
    ["fr", "auto-fill", "auto-fit", "track list", "track sizes"],
  ),
  field(
    "gridAreas",
    "Named areas",
    "layout",
    ["grid-template-areas"],
    ["grid areas", "area names", "template areas"],
  ),
  field(
    "gridAutoFlow",
    "Auto flow",
    "layout",
    ["grid-auto-flow"],
    ["dense", "dense packing", "auto placement"],
  ),
  field(
    "gridAutoTracks",
    "Auto rows and columns",
    "layout",
    ["grid-auto-rows", "grid-auto-columns"],
    ["implicit tracks", "implicit grid"],
  ),
  field(
    "justifyItems",
    "Justify items",
    "layout",
    ["justify-items", "place-items"],
    ["horizontal item alignment"],
  ),
  // BC-17.7.C.1 (C-QA-06): the combined place-* rows (both longhands in one write).
  field(
    "placeItems",
    "Place items",
    "layout",
    ["place-items"],
    ["align and justify items", "center items"],
  ),
  field(
    "placeContent",
    "Place content",
    "layout",
    ["place-content"],
    ["align and justify content", "center content"],
  ),
  field(
    "subgrid",
    "Subgrid",
    "layout",
    ["subgrid"],
    ["nested grid", "inherit tracks"],
  ),
  field(
    "resizeContents",
    "Resize contents",
    "layout",
    [],
    ["child resize policy", "scale children"],
  ),
  // Layout — Flex / Grid item
  field("flexGrow", "Grow", "flexChild", ["flex-grow", "flex"], ["fill space"]),
  field("flexShrink", "Shrink", "flexChild", ["flex-shrink", "flex"], []),
  field("flexBasis", "Basis", "flexChild", ["flex-basis", "flex"], []),
  field("alignSelf", "Align self", "flexChild", ["align-self"], []),
  field(
    "flexOrder",
    "Order (flex)",
    "flexChild",
    ["order"],
    ["visual order", "reorder"],
  ),
  field(
    "gridColumn",
    "Column start and span",
    "gridChild",
    ["grid-column", "grid-column-start"],
    ["grid placement", "column span"],
  ),
  field(
    "gridRow",
    "Row start and span",
    "gridChild",
    ["grid-row", "grid-row-start"],
    ["grid placement", "row span"],
  ),
  // BC-17.7.C: advanced Grid item placement.
  field(
    "gridEnd",
    "Column and row end lines",
    "gridChild",
    ["grid-column-end", "grid-row-end"],
    ["end line", "grid line"],
  ),
  field(
    "gridArea",
    "Area",
    "gridChild",
    ["grid-area"],
    ["named area", "place in area"],
  ),
  field(
    "gridSelfAlignment",
    "Justify and align self",
    "gridChild",
    ["justify-self", "align-self", "place-self"],
    ["cell alignment"],
  ),
  field(
    "placeSelf",
    "Place self",
    "gridChild",
    ["place-self"],
    ["align and justify self", "center in cell"],
  ),
  field(
    "gridOrder",
    "Order (grid)",
    "gridChild",
    ["order"],
    ["visual order", "reorder"],
  ),
  // Size
  field("width", "Width", "size", ["width"], ["horizontal size", "dimensions"]),
  field(
    "height",
    "Height",
    "size",
    ["height"],
    ["vertical size", "dimensions"],
  ),
  field("minWidth", "Min width", "size", ["min-width"], ["minimum width"]),
  field("maxWidth", "Max width", "size", ["max-width"], ["maximum width"]),
  field("minHeight", "Min height", "size", ["min-height"], ["minimum height"]),
  field("maxHeight", "Max height", "size", ["max-height"], ["maximum height"]),
  field(
    "aspectRatio",
    "Aspect ratio",
    "size",
    ["aspect-ratio"],
    ["proportions", "ratio"],
  ),
  field(
    "resizeProportions",
    "Resize proportions",
    "size",
    [],
    ["lock aspect", "keep proportions"],
  ),
  field(
    "inlineSize",
    "Inline size",
    "size",
    ["inline-size"],
    ["logical width", "logical size"],
    { context: "logicalSize", logical: true },
  ),
  field(
    "blockSize",
    "Block size",
    "size",
    ["block-size"],
    ["logical height", "logical size"],
    { context: "logicalSize", logical: true },
  ),
  field(
    "minInlineSize",
    "Min inline size",
    "size",
    ["min-inline-size"],
    ["logical min width", "minimum inline size"],
    { context: "logicalSize", logical: true },
  ),
  field(
    "maxInlineSize",
    "Max inline size",
    "size",
    ["max-inline-size"],
    ["logical max width", "maximum inline size"],
    { context: "logicalSize", logical: true },
  ),
  field(
    "minBlockSize",
    "Min block size",
    "size",
    ["min-block-size"],
    ["logical min height", "minimum block size"],
    { context: "logicalSize", logical: true },
  ),
  field(
    "maxBlockSize",
    "Max block size",
    "size",
    ["max-block-size"],
    ["logical max height", "maximum block size"],
    { context: "logicalSize", logical: true },
  ),
  field(
    "objectFit",
    "Fit",
    "media",
    ["object-fit"],
    ["cover", "contain", "image fit", "media fit"],
  ),
  field(
    "objectPosition",
    "Object position",
    "media",
    ["object-position"],
    ["focal point", "image position"],
  ),
  // Spacing
  field(
    "margin",
    "Margin",
    "spacing",
    ["margin", ...sides("margin")],
    ["outer spacing", "space outside"],
  ),
  field(
    "padding",
    "Padding",
    "spacing",
    ["padding", ...sides("padding")],
    ["inner spacing", "space inside"],
  ),
  ...(
    ["block-start", "block-end", "inline-start", "inline-end"] as const
  ).flatMap((side) => {
    const [axis, edge] = side.split("-");
    const words = `${edge} ${axis}`;
    return [
      field(
        `margin-${side}`,
        `Margin ${axis} ${edge}`,
        "spacing",
        [`margin-${side}`, `margin-${axis}`],
        [
          `${edge} margin`,
          `${axis} ${edge} margin`,
          `logical margin`,
          `${words} margin`,
        ],
        { context: "logicalMargin", logical: true },
      ),
      field(
        `padding-${side}`,
        `Padding ${axis} ${edge}`,
        "spacing",
        [`padding-${side}`, `padding-${axis}`],
        [
          `${edge} padding`,
          `${axis} ${edge} padding`,
          `logical padding`,
          `${words} padding`,
        ],
        { context: "logicalPadding", logical: true },
      ),
    ];
  }),
  // Typography
  field(
    "fontFamily",
    "Font",
    "typography",
    ["font-family"],
    ["typeface", "font family"],
  ),
  field("fontSize", "Font size", "typography", ["font-size"], ["text size"]),
  field(
    "fontWeight",
    "Weight",
    "typography",
    ["font-weight"],
    ["bold", "font weight"],
  ),
  field(
    "fontStyle",
    "Style",
    "typography",
    ["font-style"],
    ["italic", "font style"],
  ),
  field(
    "textAlign",
    "Align",
    "typography",
    ["text-align"],
    ["text alignment", "center text", "justify"],
  ),
  field(
    "lineHeight",
    "Line height",
    "typography",
    ["line-height"],
    ["leading"],
  ),
  field(
    "letterSpacing",
    "Letter spacing",
    "typography",
    ["letter-spacing"],
    ["tracking", "kerning"],
  ),
  field(
    "textDecoration",
    "Decoration",
    "typography",
    ["text-decoration", "text-decoration-line"],
    ["underline", "strikethrough", "line-through"],
  ),
  field(
    "color",
    "Text color",
    "typography",
    ["color"],
    ["font color", "text colour"],
  ),
  // Fill & Background
  field(
    "backgroundColor",
    "Background color",
    "background",
    ["background-color", "background"],
    ["fill", "bg", "colour"],
  ),
  field(
    "backgroundSource",
    "Source",
    "background",
    ["background-image"],
    ["image", "gradient", "fill type"],
  ),
  field(
    "backgroundImage",
    "Image",
    "background",
    ["background-image"],
    ["background url", "picture"],
  ),
  field(
    "backgroundSize",
    "Size",
    "background",
    ["background-size"],
    ["cover", "contain"],
  ),
  field(
    "backgroundPosition",
    "Position",
    "background",
    ["background-position"],
    [],
  ),
  field(
    "backgroundRepeat",
    "Repeat",
    "background",
    ["background-repeat"],
    ["tile", "tiling"],
  ),
  field(
    "backgroundAttachment",
    "Attachment",
    "background",
    ["background-attachment"],
    ["parallax", "fixed background"],
  ),
  field(
    "gradient",
    "Gradient",
    "background",
    ["linear-gradient", "radial-gradient", "background-image"],
    ["gradient stops", "color stops", "linear", "radial"],
  ),
  // Border & Corners
  field(
    "borderWidth",
    "Border width",
    "border",
    ["border-width", "border", ...sides("border")],
    ["stroke"],
  ),
  field(
    "borderStyle",
    "Border style",
    "border",
    ["border-style"],
    ["solid", "dashed", "dotted"],
  ),
  field(
    "borderColor",
    "Border color",
    "border",
    ["border-color"],
    ["stroke color"],
  ),
  ...(["block-start", "block-end", "inline-start", "inline-end"] as const).map(
    (side) => {
      const [axis, edge] = side.split("-");
      return field(
        `border-${side}`,
        `Border ${axis} ${edge}`,
        "border",
        [
          `border-${side}`,
          `border-${axis}`,
          `border-${side}-width`,
          `border-${side}-color`,
          `border-${side}-style`,
        ],
        [`${edge} border`, "logical border"],
        { context: "logicalBorder", logical: true },
      );
    },
  ),
  field(
    "borderRadius",
    "Radius",
    "borderRadius",
    [
      "border-radius",
      "border-top-left-radius",
      "border-top-right-radius",
      "border-bottom-right-radius",
      "border-bottom-left-radius",
    ],
    ["corner", "corners", "rounded", "rounding"],
  ),
  ...(["start-start", "start-end", "end-start", "end-end"] as const).map(
    (corner) =>
      field(
        `border-${corner}-radius`,
        `Corner ${corner.replace("-", " ")}`,
        "borderRadius",
        [`border-${corner}-radius`],
        [
          "logical corner",
          "logical radius",
          `${corner.replace("-", " ")} corner`,
        ],
        { logical: true },
      ),
  ),
  // Outline (BC-17.5)
  field(
    "outlineWidth",
    "Outline width",
    "outline",
    ["outline", "outline-width"],
    ["focus ring", "focus indicator"],
  ),
  field(
    "outlineStyle",
    "Outline style",
    "outline",
    ["outline-style"],
    ["focus ring"],
  ),
  field(
    "outlineColor",
    "Outline color",
    "outline",
    ["outline-color"],
    ["focus ring colour"],
  ),
  field(
    "outlineOffset",
    "Outline offset",
    "outline",
    ["outline-offset"],
    ["focus ring gap"],
  ),
  // Effects
  field(
    "boxShadow",
    "Box shadow",
    "boxShadow",
    ["box-shadow"],
    ["shadow", "drop shadow", "elevation", "inset shadow"],
  ),
  field(
    "opacity",
    "Opacity",
    "filters",
    ["opacity"],
    ["transparency", "alpha", "fade"],
  ),
  field("blur", "Blur", "filters", ["filter", "blur"], ["soften"]),
  field(
    "hueRotate",
    "Hue rotate",
    "filters",
    ["filter", "hue-rotate"],
    ["colour shift", "color shift"],
  ),
  // Shape & Mask
  field(
    "shape",
    "Shape",
    "shape",
    ["clip-path"],
    ["clip", "circle", "triangle", "shape preset"],
  ),
  // Transform
  field(
    "translate",
    "Translate",
    "transform",
    ["transform", "translate"],
    ["move", "offset visually"],
  ),
  field(
    "rotate",
    "Rotate",
    "transform",
    ["transform", "rotate"],
    ["rotation", "angle"],
  ),
  field(
    "scale",
    "Scale",
    "transform",
    ["transform", "scale"],
    ["zoom", "enlarge"],
  ),
  // Motion
  field(
    "transitionProperty",
    "Transition property",
    "transition",
    ["transition", "transition-property"],
    ["animate changes", "animation"],
  ),
  field(
    "transitionDuration",
    "Duration",
    "transition",
    ["transition-duration"],
    ["speed", "time"],
  ),
  field(
    "transitionTiming",
    "Timing",
    "transition",
    ["transition-timing-function"],
    ["easing", "ease"],
  ),
  field(
    "transitionDelay",
    "Delay",
    "transition",
    ["transition-delay"],
    ["wait"],
  ),
  // Counters & Content
  field(
    "counterDefinitions",
    "Counters",
    "counters",
    ["counter", "@counter"],
    ["numbering", "counter definitions", "named counter"],
  ),
  field(
    "counterReset",
    "Reset counter",
    "counters",
    ["counter-reset"],
    ["start numbering", "restart numbering"],
  ),
  field(
    "counterIncrement",
    "Increment counter",
    "counters",
    ["counter-increment"],
    ["step", "count up"],
  ),
  field(
    "counterSet",
    "Set counter",
    "counters",
    ["counter-set"],
    ["jump to number"],
  ),
  // BC-17.6: generated content (::before / ::after / ::marker) and the ::first-letter drop cap.
  field(
    "generatedContent",
    "Generated content",
    "generatedContent",
    ["content", "counter()", "counters()"],
    [
      "pseudo element",
      "before",
      "after",
      "marker",
      "generated text",
      "decorative symbol",
      "glyph",
      "icon",
      "counter display",
      "numbering",
      "step number",
    ],
  ),
  field(
    "dropCap",
    "Drop cap",
    "dropCap",
    ["initial-letter", "float"],
    ["first letter", "initial letter", "big first letter", "drop cap"],
  ),
  // BC-17.7.B — Typography → Text, Decoration, Font features, Text shadow, Direction & writing mode.
  field(
    "textTransform",
    "Transform",
    "text",
    ["text-transform"],
    ["uppercase", "lowercase", "capitalize", "all caps"],
  ),
  field(
    "wordSpacing",
    "Word spacing",
    "text",
    ["word-spacing"],
    ["space between words"],
  ),
  field(
    "textIndent",
    "Indent",
    "text",
    ["text-indent"],
    ["first line indent", "hanging indent"],
  ),
  field(
    "whiteSpace",
    "White space",
    "text",
    ["white-space"],
    ["nowrap", "pre", "preserve spaces"],
  ),
  field(
    "textWrap",
    "Wrap",
    "text",
    ["text-wrap"],
    ["balance", "pretty", "orphan", "widow"],
  ),
  field(
    "textOverflow",
    "Overflow",
    "text",
    ["text-overflow"],
    ["ellipsis", "truncate", "..."],
  ),
  field(
    "lineClamp",
    "Line clamp",
    "text",
    ["line-clamp", "-webkit-line-clamp"],
    ["max lines", "truncate lines", "clamp"],
  ),
  field(
    "hyphens",
    "Hyphens",
    "text",
    ["hyphens"],
    ["hyphenation", "hyphenate"],
  ),
  field(
    "wordBreak",
    "Word break",
    "text",
    ["word-break"],
    ["break words", "break all"],
  ),
  field(
    "overflowWrap",
    "Overflow wrap",
    "text",
    ["overflow-wrap", "word-wrap"],
    ["break long words"],
  ),
  field(
    "lineBreak",
    "Line break",
    "text",
    ["line-break"],
    ["kinsoku", "line breaking"],
  ),
  field(
    "verticalAlign",
    "Vertical align",
    "text",
    ["vertical-align"],
    ["baseline", "superscript", "subscript", "middle"],
  ),
  field(
    "textDecorationStyle",
    "Decoration style",
    "textDecoration",
    ["text-decoration-style"],
    ["wavy", "dashed underline", "dotted underline"],
  ),
  field(
    "textDecorationColor",
    "Decoration colour",
    "textDecoration",
    ["text-decoration-color"],
    ["underline color", "underline colour"],
  ),
  field(
    "textDecorationThickness",
    "Decoration thickness",
    "textDecoration",
    ["text-decoration-thickness"],
    ["underline thickness"],
  ),
  field(
    "textUnderlineOffset",
    "Underline offset",
    "textDecoration",
    ["text-underline-offset"],
    ["underline distance"],
  ),
  field(
    "textUnderlinePosition",
    "Underline position",
    "textDecoration",
    ["text-underline-position"],
    ["underline under"],
  ),
  field(
    "textEmphasis",
    "Emphasis",
    "textDecoration",
    [
      "text-emphasis",
      "text-emphasis-style",
      "text-emphasis-color",
      "text-emphasis-position",
    ],
    ["emphasis marks", "sesame", "dots over text"],
  ),
  field(
    "fontVariantCaps",
    "Capitals",
    "fontFeatures",
    ["font-variant-caps"],
    ["small caps", "small capitals"],
  ),
  field(
    "fontVariantNumeric",
    "Numbers",
    "fontFeatures",
    ["font-variant-numeric"],
    ["tabular numbers", "old-style figures", "fractions", "slashed zero"],
  ),
  field(
    "fontVariantLigatures",
    "Ligatures",
    "fontFeatures",
    ["font-variant-ligatures"],
    ["ligature"],
  ),
  field("fontKerning", "Kerning", "fontFeatures", ["font-kerning"], ["kern"]),
  field(
    "fontStretch",
    "Width (stretch)",
    "fontFeatures",
    ["font-stretch", "font-width"],
    ["condensed", "expanded"],
  ),
  field(
    "fontOpticalSizing",
    "Optical sizing",
    "fontFeatures",
    ["font-optical-sizing"],
    ["opsz"],
  ),
  field(
    "fontFeatureSettings",
    "OpenType features",
    "fontFeatures",
    ["font-feature-settings"],
    ["opentype", "stylistic set", "ss01", "liga", "smcp"],
  ),
  field(
    "fontVariationSettings",
    "Variable font axes",
    "fontFeatures",
    ["font-variation-settings"],
    ["variable font", "wght", "axis", "grade"],
  ),
  field(
    "textShadow",
    "Text shadow",
    "textShadow",
    ["text-shadow"],
    ["glow", "text glow", "letter shadow"],
  ),
  field(
    "direction",
    "CSS direction",
    "direction",
    ["direction"],
    ["rtl", "right to left", "ltr"],
  ),
  field(
    "unicodeBidi",
    "Bidirectional text",
    "direction",
    ["unicode-bidi"],
    ["bidi", "isolate", "override"],
  ),
  field(
    "writingMode",
    "Writing mode",
    "direction",
    ["writing-mode"],
    ["vertical text", "sideways", "vertical-rl"],
  ),
  field(
    "textOrientation",
    "Text orientation",
    "direction",
    ["text-orientation"],
    ["upright", "vertical orientation"],
  ),
];

/** A recognized property the editor doesn't offer yet (never an unfinished control). */
export interface ScheduledProperty {
  label: string;
  css: readonly string[];
  aliases: readonly string[];
  checkpoint: string;
  note: string;
}

export const SCHEDULED_PROPERTIES: readonly ScheduledProperty[] = [
  {
    label: "Float and clear",
    css: ["float", "clear"],
    aliases: ["wrap text around"],
    checkpoint: "BC-17.7",
    note: "Float and clear arrive in BC-17.7.",
  },
  {
    label: "More layout",
    // BC-17.7.C implemented the Flexbox/Grid entries; multi-column and scroll snap remain.
    css: ["columns", "scroll-snap-type"],
    aliases: ["multi column", "scroll snap"],
    checkpoint: "BC-17.7",
    note: "These layout properties arrive in BC-17.7.",
  },
  {
    label: "Background layers and patterns",
    css: [
      "conic-gradient",
      "repeating-linear-gradient",
      "background-clip",
      "background-origin",
      "background-blend-mode",
    ],
    aliases: ["pattern", "multiple backgrounds", "gradient text"],
    checkpoint: "BC-17.8",
    note: "Background layers and patterns arrive in BC-17.8.",
  },
  {
    label: "Advanced effects and masks",
    css: [
      "backdrop-filter",
      "mix-blend-mode",
      "isolation",
      "mask",
      "mask-image",
      "drop-shadow",
    ],
    aliases: ["glass", "frosted", "blend mode", "masking"],
    checkpoint: "BC-17.9",
    note: "These effects and masks arrive in BC-17.9.",
  },
  {
    label: "More transforms",
    css: [
      "skew",
      "transform-origin",
      "perspective",
      "rotateX",
      "rotateY",
      "scaleX",
      "scaleY",
    ],
    aliases: ["3d", "tilt", "origin"],
    checkpoint: "BC-17.10",
    note: "These transforms arrive in BC-17.10.",
  },
  {
    label: "Animations",
    css: ["animation", "@keyframes", "animation-name", "animation-duration"],
    aliases: ["keyframes", "animate", "motion path"],
    checkpoint: "BC-17.11",
    note: "Keyframe animations arrive in BC-17.11.",
  },
  {
    label: "List markers",
    css: ["list-style", "list-style-type", "::marker"],
    aliases: ["bullets", "markers"],
    checkpoint: "BC-17.17",
    note: "List marker styling arrives in BC-17.17.",
  },
];

/** Lowercase, hyphens/underscores/dots as spaces, whitespace collapsed (so "margin-inline-start" = "margin inline start"). */
export function normalizeSearchText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[-_.:@()]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function categoryLabelOf(subsection: InspectorSubsectionId): string {
  const id: InspectorCategoryId = SUBSECTION_CATEGORY[subsection];
  return (
    INSPECTOR_CATEGORIES.find((category) => category.id === id)?.label ?? ""
  );
}

interface IndexedEntry {
  /** Every searchable text, normalized. */
  texts: readonly string[];
}

const fieldIndex: readonly (IndexedEntry & {
  field: InspectorFieldDescriptor;
})[] = INSPECTOR_FIELDS.map((entry) => ({
  field: entry,
  texts: [
    entry.label,
    ...entry.css,
    ...entry.aliases,
    SUBSECTION_LABELS[entry.subsection],
    categoryLabelOf(entry.subsection),
  ].map(normalizeSearchText),
}));

const scheduledIndex: readonly (IndexedEntry & {
  property: ScheduledProperty;
})[] = SCHEDULED_PROPERTIES.map((property) => ({
  property,
  texts: [property.label, ...property.css, ...property.aliases].map(
    normalizeSearchText,
  ),
}));

/** Every query word appears in one of the entry's texts (word order free: "start margin" finds "margin inline start"). */
function matches(entry: IndexedEntry, words: readonly string[]): boolean {
  const joined = entry.texts.join(" | ");
  return words.every((word) => joined.includes(word));
}

export type FieldAvailability =
  StylingApplicability | { status: "selection"; reason: string };

export interface InspectorSearchResult {
  query: string;
  /** Matching fields that are shown and editable, by subsection (the categories reveal these). */
  available: ReadonlyMap<
    InspectorSubsectionId,
    readonly InspectorFieldDescriptor[]
  >;
  /** Matching fields that exist but don't apply here, with the reason. */
  unavailable: readonly {
    field: InspectorFieldDescriptor;
    availability: Exclude<FieldAvailability, { status: "applicable" }>;
  }[];
  /** Matching properties scheduled for a later checkpoint. */
  scheduled: readonly ScheduledProperty[];
}

/**
 * Searches the static index. `availabilityOf` answers, for one field,
 * whether it is offered for the current selection (and if not, why).
 * Never mutates anything.
 */
export function searchInspectorFields(
  query: string,
  availabilityOf: (field: InspectorFieldDescriptor) => FieldAvailability,
): InspectorSearchResult | null {
  const normalized = normalizeSearchText(query);
  if (normalized === "") return null;
  const words = normalized.split(" ");
  const available = new Map<
    InspectorSubsectionId,
    InspectorFieldDescriptor[]
  >();
  const unavailable: {
    field: InspectorFieldDescriptor;
    availability: Exclude<FieldAvailability, { status: "applicable" }>;
  }[] = [];
  for (const entry of fieldIndex) {
    if (!matches(entry, words)) continue;
    const availability = availabilityOf(entry.field);
    if (availability.status === "applicable") {
      const list = available.get(entry.field.subsection) ?? [];
      list.push(entry.field);
      available.set(entry.field.subsection, list);
    } else unavailable.push({ field: entry.field, availability });
  }
  const scheduled = scheduledIndex
    .filter((entry) => matches(entry, words))
    .map((entry) => entry.property);
  return { query: normalized, available, unavailable, scheduled };
}
