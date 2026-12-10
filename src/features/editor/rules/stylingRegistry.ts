import { getElementCapabilities } from "@/features/editor/rules/elementCapabilities";
import type { EditorElementNode } from "@/features/editor/types/document";
import { getProgressVariant } from "@/features/editor/types/progress";
import {
  stateAtomRank,
  type StateAtom,
  type StyleRuleGroupKey,
  type StyleTargetId,
  type StylingProfileId,
} from "@/features/editor/types/styleRules";

/**
 * BC-17.2 — the styling capability registry (BC-17.1.3 Report 1 §5,
 * Report 2). It answers, for a node: which styling profile it has, which
 * targets it offers, which state atoms and curated compounds each target
 * takes, and which groups (and, for some pseudo-elements, which fields)
 * apply. It describes CSS APPLICABILITY. Whether the editor can already
 * AUTHOR something is a separate question (stylingAuthoring below): in
 * BC-17.2 nothing new is authorable, so the registry exposes no UI.
 *
 * Single source of truth: element-target groups are DERIVED from
 * elementCapabilities (the same booleans the Inspector already uses), plus
 * the few groups the capability set has no flag for (spacing, outline,
 * counters, size). Nothing here duplicates a capability flag.
 */

// --- Profiles --------------------------------------------------------------

const TAG_PROFILES: Readonly<Record<string, StylingProfileId>> = {
  page: "page",
  body: "body",
  div: "container",
  section: "container",
  header: "container",
  footer: "container",
  main: "container",
  article: "container",
  aside: "container",
  nav: "container",
  figure: "container",
  form: "container",
  label: "container",
  fieldset: "container",
  h1: "text",
  h2: "text",
  h3: "text",
  h4: "text",
  h5: "text",
  h6: "text",
  p: "text",
  blockquote: "text",
  figcaption: "text",
  legend: "text",
  button: "button",
  a: "link",
  hr: "divider",
  ul: "list",
  ol: "list",
  li: "list-item",
  input: "field",
  textarea: "textarea",
  select: "select",
  option: "option",
  progress: "progress-native",
  table: "table",
  caption: "table-caption",
  thead: "table-section",
  tbody: "table-section",
  tfoot: "table-section",
  tr: "table-row",
  th: "table-cell",
  td: "table-cell",
  img: "media-image",
  video: "media-video",
  audio: "media-audio",
  iframe: "embed",
  svg: "svg",
  dialog: "dialog",
};

/** Every tag with a profile (registryCoverage tests compare it with KNOWN_ELEMENT_TAGS). */
export const PROFILED_TAGS: readonly string[] = Object.keys(TAG_PROFILES);

/** The node's styling profile, from its tag, input type and Progress variant; undefined for an unknown tag. */
export function resolveStylingProfile(
  node: Pick<EditorElementNode, "tag" | "inputType" | "progressVariant">,
): StylingProfileId | undefined {
  const profile = TAG_PROFILES[node.tag];
  if (profile === "field" && node.inputType === "checkbox")
    return "toggle-checkbox";
  if (profile === "field" && node.inputType === "radio") return "toggle-radio";
  if (profile === "progress-native" && getProgressVariant(node) === "custom")
    return "progress-custom";
  return profile;
}

// --- Groups ----------------------------------------------------------------

/** The groups a box-generating pseudo-element or structural/role target can take. */
const BOX_GROUPS: readonly StyleRuleGroupKey[] = [
  "typography",
  "background",
  "border",
  "borderRadius",
  "boxShadow",
  "filters",
  "display",
  "position",
  "spacing",
  "sizeConstraints",
  "logicalSize",
  "transform",
  "transition",
  "outline",
  "counters",
];

/**
 * Element-target groups the capability flags don't cover yet but the
 * corrected matrix makes applicable (Report 2 A5: inherited container
 * typography, BC-17.7). Listed explicitly so the extension is visible.
 */
const PROFILE_GROUP_EXTENSIONS: Partial<
  Record<StylingProfileId, readonly StyleRuleGroupKey[]>
> = {
  container: ["typography"],
  list: ["typography"],
  dialog: ["typography"],
};

function elementGroups(
  node: Pick<EditorElementNode, "tag">,
  profile: StylingProfileId,
): ReadonlySet<StyleRuleGroupKey> {
  const capabilities = getElementCapabilities(node.tag);
  const groups = new Set<StyleRuleGroupKey>();
  const flags: [boolean, StyleRuleGroupKey][] = [
    [capabilities.supportsTypography, "typography"],
    [capabilities.supportsBackground, "background"],
    [capabilities.supportsBorder, "border"],
    [capabilities.supportsBorder, "outline"],
    [capabilities.supportsBorderRadius, "borderRadius"],
    [capabilities.supportsBoxShadow, "boxShadow"],
    [capabilities.supportsShape, "shape"],
    [capabilities.supportsFilters, "filters"],
    [capabilities.supportsDisplay, "display"],
    [capabilities.supportsPosition, "position"],
    [capabilities.supportsTransition, "transition"],
    [capabilities.supportsTransform, "transform"],
    [capabilities.supportsMediaFit, "mediaFit"],
    [capabilities.resizableX || capabilities.resizableY, "sizeConstraints"],
    [capabilities.resizableX || capabilities.resizableY, "logicalSize"],
    // BC-17.7.E — conditional sizing and layout (Report: Implementation-and-Capability-Coverage §2).
    [capabilities.resizableX || capabilities.resizableY, "size"],
    [capabilities.supportsAspectRatio, "aspectRatio"],
    // Only containers lay out children (the same rule as the Inspector's Content Layout subsection).
    [capabilities.supportsChildLayout && capabilities.canContainChildren, "flowLayout"],
    [capabilities.selectable && profile !== "option", "flexChild"],
    [capabilities.selectable && profile !== "option", "gridChild"],
  ];
  for (const [supported, group] of flags) if (supported) groups.add(group);
  if (profile !== "option") {
    groups.add("spacing");
    groups.add("counters");
  }
  for (const group of PROFILE_GROUP_EXTENSIONS[profile] ?? [])
    groups.add(group);
  return groups;
}

type FieldAllowList = Partial<Record<StyleRuleGroupKey, readonly string[]>>;

interface TargetGroups {
  groups: readonly StyleRuleGroupKey[];
  /** Only these fields of a listed group apply (CSS Pseudo-Elements allow-lists, Report 1 §10.3). */
  fields?: FieldAllowList;
}

const FONT_FIELDS = [
  "fontFamily",
  "fontSize",
  "fontWeight",
  "fontStyle",
] as const;

/**
 * BC-17.6 — ::before/::after take every box group, but not the drop-cap
 * fields: float/clear on them arrive with element float (BC-17.7, the
 * shared §5.6 predicate), and initial-letter only applies to
 * ::first-letter.
 */
const BOX_TYPOGRAPHY_FIELDS = [
  ...FONT_FIELDS,
  "color",
  "textAlign",
  "lineHeight",
  "letterSpacing",
  "textDecorationLine",
  "direction",
  "unicodeBidi",
  "writingMode",
  "textOrientation",
  // BC-17.7.B: generated boxes take the Stage B typography like any element
  // (O15 probes: text-shadow and vertical-align render in all three engines).
  // BC-17.7.B.2 (B2-OD-1): line clamping too, on a BLOCK generated box only
  // (the winning-display plan, canvas lineClampPlan).
  "lineClamp",
  "textTransform",
  "wordSpacing",
  "textIndent",
  "whiteSpace",
  "textWrap",
  "textOverflow",
  "hyphens",
  "wordBreak",
  "overflowWrap",
  "lineBreak",
  "verticalAlign",
  "textShadow",
  "textDecorationStyle",
  "textDecorationColor",
  "textDecorationThickness",
  "textUnderlineOffset",
  "textUnderlinePosition",
  "textEmphasis",
  "fontVariantCaps",
  "fontVariantNumeric",
  "fontVariantLigatures",
  "fontKerning",
  "fontStretch",
  "fontOpticalSizing",
  "fontFeatureSettings",
  "fontVariationSettings",
] as const;
const DISPLAY_FIELDS_NO_FLOAT = [
  "display",
  "visibility",
  "overflow",
  "overflowX",
  "overflowY",
  "pointerEvents",
  "cursor",
  "userSelect",
] as const;
const BEFORE_AFTER_FIELDS: FieldAllowList = {
  typography: BOX_TYPOGRAPHY_FIELDS,
  display: DISPLAY_FIELDS_NO_FLOAT,
};

/**
 * BC-17.7.B (O15) — a field offered on a target that one engine doesn't
 * render there: shown by the Inspector next to the field. (Fields that render
 * in at most one engine are not offered at all.)
 */
const BLOCK_ONLY_NOTE =
  "Applies only when this pseudo-element's Display is Block or Inline block (an inline generated box has no lines of its own).";
const GENERATED_BOX_BLOCK_NOTES: Readonly<Record<string, string>> = {
  textIndent: BLOCK_ONLY_NOTE,
  textWrap: BLOCK_ONLY_NOTE,
  textOverflow: `${BLOCK_ONLY_NOTE} Text overflow also needs Overflow hidden and no wrapping.`,
  // BC-17.7.B.2 (B2-OD-1): the clamp needs a Block generated box (an inline one is never switched to a box).
  lineClamp:
    "Clamps only while this pseudo-element's winning Display is Block (set Display to Block); an inline generated box is never turned into a box.",
  // BC-17.7.B.1.1 (B1-QA-04): the inverse — vertical-align positions an inline box in its line.
  verticalAlign:
    "Applies only while this pseudo-element's Display is Inline (the default) or Inline block; a block generated box isn't aligned in a line.",
};

const WEBKIT_KERNING =
  "Safari (WebKit) on Windows showed no kerning change here (the same on ordinary text); Chrome and Firefox apply it to";
const MARKER_TEXT_ONLY =
  "Shows on marker TEXT (a custom marker); a plain bullet or number may show no change, and Safari (WebKit) draws its native marker in place of custom marker text.";

export const TARGET_FIELD_NOTES: Readonly<
  Partial<Record<StyleTargetId, Readonly<Record<string, string>>>>
> = {
  // BC-17.7.B.1 (B-QA-05): three-engine probes — these lay out the lines of a block container,
  // so an inline generated box (the default) shows no change; every other Stage B field renders.
  before: GENERATED_BOX_BLOCK_NOTES,
  after: GENERATED_BOX_BLOCK_NOTES,
  "first-line": {
    textTransform:
      "Safari (WebKit) doesn't apply text transform to the first line; Chrome and Firefox do.",
    // BC-17.7.B.2 (B2-OD-1, O15 evidence: BC-17.7.B.1.1 matrix).
    fontKerning: `${WEBKIT_KERNING} the first line.`,
  },
  "first-letter": {
    fontVariantNumeric:
      "Safari (WebKit) doesn't apply number forms to the first letter; Chrome and Firefox do.",
    fontFeatureSettings:
      "Safari (WebKit) doesn't apply OpenType features to the first letter; Chrome and Firefox do.",
  },
  placeholder: {
    textIndent:
      "Firefox doesn't indent placeholder text; Chrome and Safari do.",
    textEmphasis:
      "Firefox doesn't draw emphasis marks on placeholder text; Chrome and Safari do.",
    fontKerning: `${WEBKIT_KERNING} placeholder text.`,
    // BC-17.7.B.2.1 (B2-QA-03): offered on a Text area's placeholder only.
    wordBreak:
      "Firefox doesn't apply word breaking to placeholder text; Chrome and Safari do (text areas only).",
    lineBreak:
      "Firefox doesn't apply line breaking rules to placeholder text; Chrome and Safari do (text areas only).",
  },
  marker: {
    textTransform:
      "Safari (WebKit) doesn't apply text transform to list markers; Chrome and Firefox do.",
    wordSpacing:
      "Firefox doesn't apply word spacing to list markers; Chrome and Safari do.",
    // BC-17.7.B.2 (B2-OD-1): marker typography is context-dependent (narrow probe).
    textShadow: `${MARKER_TEXT_ONLY} Safari (WebKit) draws no marker text shadow; Chrome and Firefox do.`,
    textEmphasis: `${MARKER_TEXT_ONLY} Safari (WebKit) draws no emphasis marks on markers; Chrome and Firefox do.`,
    direction: `${MARKER_TEXT_ONLY} Safari (WebKit) keeps the marker's direction; Chrome and Firefox follow it.`,
    fontVariantCaps: MARKER_TEXT_ONLY,
    fontVariationSettings: MARKER_TEXT_ONLY,
    textOrientation:
      "Applies only in a vertical writing mode (set on the list item).",
  },
  selection: {
    textDecorationStyle:
      "Safari (WebKit) doesn't draw decoration styles on selected text; Chrome and Firefox do.",
    textDecorationColor:
      "Safari (WebKit) doesn't draw decoration colours on selected text; Chrome and Firefox do.",
    // BC-17.7.B.2 (B2-OD-1).
    textDecorationThickness:
      "Safari (WebKit) doesn't draw decoration thickness on selected text; Chrome and Firefox do.",
    textUnderlineOffset:
      "Safari (WebKit) doesn't apply underline offsets to selected text; Chrome and Firefox do.",
  },
};

/**
 * BC-17.7.B.2.1 (B2-QA-03): a TEXT AREA's placeholder wraps over several
 * lines, so line-layout properties that do nothing in a single-line field's
 * placeholder render there (narrow three-engine probe,
 * BC-17.7.B.2.1-evidence/textarea-placeholder-probe.mjs): white space in
 * Chromium, Firefox and WebKit; word-break and line-break in Chromium and
 * WebKit (Firefox note). They are offered on the text-area placeholder
 * only, never on an input's. Text overflow stays excluded (it needs
 * overflow: hidden, which a placeholder can't take); hyphens, overflow-wrap,
 * line clamp, vertical-align and the direction family render in no more
 * than one engine there.
 */
const MULTILINE_PLACEHOLDER_TYPOGRAPHY = [
  "whiteSpace",
  "wordBreak",
  "lineBreak",
] as const;

function withMultilinePlaceholderFields(
  fields: FieldAllowList | undefined,
): FieldAllowList {
  return {
    ...fields,
    typography: [
      ...(fields?.typography ?? []),
      ...MULTILINE_PLACEHOLDER_TYPOGRAPHY,
    ],
  };
}

const NON_ELEMENT_TARGET_GROUPS: Readonly<
  Record<Exclude<StyleTargetId, "element">, TargetGroups>
> = {
  // BC-17.7.E: ::before/::after are box-generating, so their own width, height and aspect ratio apply (not the structural/role targets).
  before: { groups: [...BOX_GROUPS, "size", "aspectRatio"], fields: BEFORE_AFTER_FIELDS },
  after: { groups: [...BOX_GROUPS, "size", "aspectRatio"], fields: BEFORE_AFTER_FIELDS },
  placeholder: {
    groups: ["typography", "filters"],
    fields: {
      typography: [
        ...FONT_FIELDS,
        "color",
        "letterSpacing",
        "textDecorationLine",
        // BC-17.7.B (O15: Chromium, Firefox and WebKit render them).
        "textShadow",
        "textTransform",
        "wordSpacing",
        "textDecorationStyle",
        // BC-17.7.B.2 (B2-OD-1): O15 in the B.1.1 matrix and the B.2 narrow
        // probe (font fields with a variable font on the input).
        "textIndent",
        "textWrap",
        "textDecorationColor",
        "textDecorationThickness",
        "textUnderlineOffset",
        "textUnderlinePosition",
        "textEmphasis",
        "fontVariantCaps",
        "fontVariantNumeric",
        "fontVariantLigatures",
        "fontKerning",
        "fontStretch",
        "fontFeatureSettings",
        "fontVariationSettings",
      ],
      filters: ["opacity"],
    },
  },
  // BC-17.6.1 (QA-01, O15): counter-reset/increment/set declared ON ::marker
  // take effect in no engine (Chromium and WebKit compute "none"; Firefox
  // keeps the value but the numbering doesn't change), so Marker offers no
  // counter operations. Its generated content may still REFERENCE counters.
  // Older rules holding counters stay stored and inactive (not printed).
  marker: {
    groups: ["typography"],
    // BC-17.7.B (O15): text-transform renders in Chromium and Firefox, word
    // spacing in Chromium and WebKit (notes). BC-17.7.B.2: text shadow and
    // emphasis render on marker TEXT in Chromium and Firefox (Stage B's probe
    // used a plain number marker, which no engine shadows); decoration on
    // ::marker renders in no engine, so it isn't offered.
    fields: {
      typography: [
        ...FONT_FIELDS,
        "color",
        "textTransform",
        "wordSpacing",
        // BC-17.7.B.2 (B2-OD-1): O15 on marker TEXT (B.1.1 matrix + B.2 narrow
        // probe: custom/inside markers; context note). Direction and
        // orientation stay Default-only (the store refuses them in a state).
        "textShadow",
        "textEmphasis",
        "fontVariantCaps",
        "fontVariantNumeric",
        "fontVariantLigatures",
        "fontKerning",
        "fontStretch",
        "fontFeatureSettings",
        "fontVariationSettings",
        "direction",
        "textOrientation",
      ],
    },
  },
  selection: {
    groups: ["typography", "background"],
    fields: {
      // BC-17.7.B (O15): text-shadow in all three engines; decoration style
      // and colour in Chromium and Firefox (WebKit note).
      typography: [
        "color",
        "textDecorationLine",
        "textShadow",
        "textDecorationStyle",
        "textDecorationColor",
        // BC-17.7.B.2 (B2-OD-1): Chromium and Firefox (WebKit note).
        "textDecorationThickness",
        "textUnderlineOffset",
      ],
      background: ["color"],
    },
  },
  backdrop: { groups: ["background", "filters"] },
  "first-line": {
    groups: ["typography", "background"],
    fields: {
      typography: [
        ...FONT_FIELDS,
        "color",
        "letterSpacing",
        "lineHeight",
        "textDecorationLine",
        // BC-17.7.B (O15): text-shadow, word spacing, decoration style in all
        // three engines; text-transform in Chromium and Firefox (WebKit note).
        // vertical-align isn't applicable to ::first-line (spec; renders only
        // in Firefox), so it isn't offered.
        "textShadow",
        "wordSpacing",
        "textDecorationStyle",
        "textTransform",
        // BC-17.7.B.2 (B2-OD-1): O15 (B.1.1 matrix; features/numeric in the
        // B.2 narrow probe with fractions on the first line).
        "textDecorationColor",
        "textDecorationThickness",
        "textUnderlineOffset",
        "textUnderlinePosition",
        "fontVariantCaps",
        "fontVariantNumeric",
        "fontVariantLigatures",
        "fontKerning",
        "fontStretch",
        "fontFeatureSettings",
        "fontVariationSettings",
      ],
    },
  },
  "first-letter": {
    groups: [
      "typography",
      "background",
      "border",
      "borderRadius",
      "boxShadow",
      "spacing",
      // BC-17.6: the drop-cap layout control (float side); initial-letter lives in typography.
      "display",
    ],
    fields: {
      typography: [
        ...FONT_FIELDS,
        "color",
        "lineHeight",
        "letterSpacing",
        "textDecorationLine",
        "initialLetter",
        // BC-17.7.B (O15: all three engines).
        "textShadow",
        "textTransform",
        "verticalAlign",
        // BC-17.7.B.2 (B2-OD-1): O15 (B.1.1 matrix).
        "textDecorationStyle",
        "textDecorationColor",
        "textDecorationThickness",
        "textUnderlineOffset",
        "textUnderlinePosition",
        "fontVariantCaps",
        "fontVariantNumeric",
        "fontStretch",
        "fontFeatureSettings",
        "fontVariationSettings",
      ],
      display: ["float"],
    },
  },
  "progress.track": {
    groups: ["background", "border", "borderRadius", "boxShadow", "filters"],
  },
  "progress.fill": {
    groups: ["background", "border", "borderRadius", "boxShadow", "filters"],
  },
  "progress.segment": {
    groups: ["background", "border", "borderRadius", "boxShadow"],
  },
  "progress.label": {
    groups: ["typography", "background", "border", "borderRadius", "spacing"],
  },
  "toggle.box": {
    groups: [
      "background",
      "border",
      "borderRadius",
      "boxShadow",
      "transform",
      "transition",
    ],
  },
  "toggle.indicator": {
    groups: [
      "background",
      "border",
      "borderRadius",
      "boxShadow",
      "transform",
      "transition",
    ],
  },
  "select.arrow": { groups: ["background"] },
  "search.cancel": { groups: ["display", "background"] },
  "number.spin": { groups: ["display", "background"] },
  scrollbar: { groups: ["background", "border", "borderRadius"] },
  "scrollbar.thumb": { groups: ["background", "border", "borderRadius"] },
  "scrollbar.track": { groups: ["background", "border", "borderRadius"] },
  "table.headerRow": {
    groups: ["typography", "background", "border", "spacing"],
  },
  "table.bodyRow": {
    groups: ["typography", "background", "border", "spacing"],
  },
  "table.altRow": { groups: ["typography", "background", "border", "spacing"] },
  "table.cell": { groups: ["typography", "background", "border", "spacing"] },
  "table.headerCell": {
    groups: ["typography", "background", "border", "spacing"],
  },
  "table.caption": {
    groups: ["typography", "background", "border", "spacing"],
  },
  "list.first": { groups: BOX_GROUPS },
  "list.last": { groups: BOX_GROUPS },
  "group.first": { groups: BOX_GROUPS },
  "group.last": { groups: BOX_GROUPS },
  "pagination.page": { groups: BOX_GROUPS },
  "pagination.current": { groups: BOX_GROUPS },
  "pagination.prevNext": { groups: BOX_GROUPS },
  "pagination.disabled": { groups: BOX_GROUPS },
  "pagination.ellipsis": { groups: BOX_GROUPS },
  "tabs.tab": { groups: BOX_GROUPS },
  "tabs.panel": { groups: BOX_GROUPS },
  "tabs.list": { groups: BOX_GROUPS },
  "nav.link": { groups: BOX_GROUPS },
  "nav.current": { groups: BOX_GROUPS },
  "nav.cta": { groups: BOX_GROUPS },
  "breadcrumb.separator": { groups: BOX_GROUPS },
};

// --- Targets and states -----------------------------------------------------

const POINTER: readonly StateAtom[] = ["hover", "active"];
const FOCUSABLE: readonly StateAtom[] = [
  "hover",
  "focus",
  "focus-visible",
  "active",
];
const FIELD_STATES: readonly StateAtom[] = [
  ...FOCUSABLE,
  "invalid",
  "required",
  "read-only",
  "placeholder-shown",
  "disabled",
];

const PROFILE_ATOMS: Readonly<Record<StylingProfileId, readonly StateAtom[]>> =
  {
    page: [],
    body: [],
    container: [...POINTER, "focus-within"],
    text: POINTER,
    button: [...FOCUSABLE, "disabled", "expanded"],
    link: [...FOCUSABLE, "disabled", "current", "expanded"],
    list: [...POINTER, "focus-within"],
    "list-item": POINTER,
    field: FIELD_STATES,
    textarea: FIELD_STATES,
    select: [...FOCUSABLE, "invalid", "required", "disabled"],
    option: [],
    "toggle-checkbox": [
      ...FOCUSABLE,
      "checked",
      "indeterminate",
      "invalid",
      "required",
      "disabled",
    ],
    "toggle-radio": [
      ...FOCUSABLE,
      "checked",
      "invalid",
      "required",
      "disabled",
    ],
    "progress-native": ["hover", "indeterminate"],
    "progress-custom": ["hover", "indeterminate"],
    "media-image": ["hover"],
    "media-video": ["hover", "focus-within"],
    "media-audio": ["hover", "focus-within"],
    embed: ["hover"],
    svg: ["hover"],
    table: ["hover"],
    "table-section": ["hover"],
    "table-row": ["hover"],
    "table-cell": ["hover"],
    "table-caption": ["hover"],
    dialog: ["open", "focus-within"],
    divider: ["hover"],
  };

const TEXT_FIELD_INPUT_TYPES: ReadonlySet<string> = new Set([
  "text",
  "email",
  "password",
  "search",
  "url",
  "tel",
  "number",
]);
const SCROLLBAR_TARGETS: readonly StyleTargetId[] = [
  "scrollbar",
  "scrollbar.thumb",
  "scrollbar.track",
];
const TEXT_PSEUDOS: readonly StyleTargetId[] = [
  "before",
  "after",
  "selection",
  "first-line",
  "first-letter",
];

function profileTargets(
  node: Pick<EditorElementNode, "inputType" | "component">,
  profile: StylingProfileId,
): StyleTargetId[] {
  switch (profile) {
    case "page":
      return ["element", "selection"];
    case "container":
      return [
        "element",
        ...TEXT_PSEUDOS,
        ...SCROLLBAR_TARGETS,
        "group.first",
        "group.last",
      ];
    case "text":
      return ["element", ...TEXT_PSEUDOS];
    case "button":
    case "link":
    case "divider":
      return ["element", "before", "after", "selection"];
    case "list":
      return ["element", "before", "after", "list.first", "list.last"];
    case "list-item":
      return ["element", ...TEXT_PSEUDOS, "marker"];
    case "field": {
      const type = node.inputType ?? "text";
      return [
        "element",
        ...(TEXT_FIELD_INPUT_TYPES.has(type) ? (["placeholder"] as const) : []),
        ...(type === "search" ? (["search.cancel"] as const) : []),
        ...(type === "number" ? (["number.spin"] as const) : []),
      ];
    }
    case "textarea":
      return ["element", "placeholder", ...SCROLLBAR_TARGETS];
    case "select":
      return ["element", "select.arrow"];
    case "toggle-checkbox":
    case "toggle-radio":
      return ["element", "toggle.box", "toggle.indicator"];
    case "progress-native":
      return ["element", "progress.track", "progress.fill"];
    case "progress-custom":
      return [
        "element",
        "progress.track",
        "progress.fill",
        "progress.segment",
        "progress.label",
      ];
    case "table":
      return [
        "element",
        "before",
        "after",
        "table.headerRow",
        "table.bodyRow",
        "table.altRow",
        "table.cell",
        "table.headerCell",
        "table.caption",
      ];
    case "dialog":
      return ["element", "before", "after", "backdrop", ...SCROLLBAR_TARGETS];
    default:
      return ["element"];
  }
}

/** Role-group targets a component root adds (Report 1 §5.2), with their own atoms. */
const PAGINATION_ROLE_TARGETS: readonly (readonly [
  Exclude<StyleTargetId, "element">,
  readonly StateAtom[],
])[] = [
  ["pagination.page", ["hover", "focus-visible", "active", "current"]],
  ["pagination.current", ["hover", "focus-visible"]],
  ["pagination.prevNext", ["hover", "focus-visible", "active", "disabled"]],
  ["pagination.disabled", []],
  ["pagination.ellipsis", []],
];

/** Curated compound states (N6), in canonical order, per (profile or role-group target). */
const CURATED_COMPOUNDS: Readonly<
  Partial<
    Record<StylingProfileId | StyleTargetId, readonly (readonly StateAtom[])[]>
  >
> = {
  "toggle-checkbox": [
    ["hover", "checked"],
    ["focus-visible", "checked"],
  ],
  "toggle-radio": [
    ["hover", "checked"],
    ["focus-visible", "checked"],
  ],
  field: [["focus", "invalid"]],
  textarea: [["focus", "invalid"]],
  "pagination.page": [
    ["hover", "current"],
    ["focus-visible", "current"],
  ],
};

/** Atoms an ancestor scope may use (O6): states another element can be in. */
export const ANCESTOR_ATOMS: readonly StateAtom[] = [
  "hover",
  "active",
  "focus-visible",
  "focus-within",
  "checked",
  "disabled",
  "current",
  "expanded",
  "open",
  "selected",
];

export interface TargetCapability {
  target: StyleTargetId;
  atoms: readonly StateAtom[];
  compounds: readonly (readonly StateAtom[])[];
  groups: ReadonlySet<StyleRuleGroupKey>;
  fields?: FieldAllowList;
}

export interface StylingCapabilities {
  profile: StylingProfileId;
  targets: ReadonlyMap<StyleTargetId, TargetCapability>;
}

/** Everything the registry offers for this node, or undefined for an unknown tag. */
export function getStylingCapabilities(
  node: Pick<
    EditorElementNode,
    "tag" | "inputType" | "progressVariant" | "component"
  >,
): StylingCapabilities | undefined {
  const profile = resolveStylingProfile(node);
  if (!profile) return undefined;
  const baseAtoms = PROFILE_ATOMS[profile];
  const compounds = CURATED_COMPOUNDS[profile] ?? [];
  const targets = new Map<StyleTargetId, TargetCapability>();
  for (const target of profileTargets(node, profile)) {
    if (target === "element") {
      targets.set(target, {
        target,
        atoms: baseAtoms,
        compounds,
        groups: elementGroups(node, profile),
      });
      continue;
    }
    const spec = NON_ELEMENT_TARGET_GROUPS[target];
    targets.set(target, {
      target,
      atoms: baseAtoms,
      compounds,
      groups: new Set(spec.groups),
      fields:
        target === "placeholder" && profile === "textarea"
          ? withMultilinePlaceholderFields(spec.fields)
          : spec.fields,
    });
  }
  if (node.component === "pagination") {
    for (const [target, atoms] of PAGINATION_ROLE_TARGETS) {
      targets.set(target, {
        target,
        atoms,
        compounds: CURATED_COMPOUNDS[target] ?? [],
        groups: new Set(NON_ELEMENT_TARGET_GROUPS[target].groups),
      });
    }
  }
  return { profile, targets };
}

/** The atoms a profile's own element can be in (used to check ancestor conditions). */
export function profileAtoms(profile: StylingProfileId): readonly StateAtom[] {
  return PROFILE_ATOMS[profile];
}

export function isCuratedCompound(
  capability: TargetCapability,
  atoms: readonly StateAtom[],
): boolean {
  const sorted = [...atoms]
    .sort((a, b) => stateAtomRank(a) - stateAtomRank(b))
    .join("+");
  return capability.compounds.some((compound) => compound.join("+") === sorted);
}

/** All targets any variant of this element offers (to tell "inactive in this variant" from "never applicable"). */
export function targetsAcrossVariants(
  node: Pick<
    EditorElementNode,
    "tag" | "inputType" | "progressVariant" | "component"
  >,
): ReadonlySet<StyleTargetId> {
  if (node.tag !== "progress")
    return new Set(getStylingCapabilities(node)?.targets.keys() ?? []);
  return new Set([
    ...(getStylingCapabilities({
      ...node,
      progressVariant: "native",
    })?.targets.keys() ?? []),
    ...(getStylingCapabilities({
      ...node,
      progressVariant: "custom",
    })?.targets.keys() ?? []),
  ]);
}

// --- Authoring availability ------------------------------------------------

/**
 * Which BC-17 foundation features the editor can already AUTHOR. The
 * registry above says what CSS applies; this says what the build offers.
 * Everything was false in BC-17.2 — later checkpoints switch features on
 * as their UI and rendering land — so representing a capability in the
 * registry never exposes an unfinished control. BC-17.4 switches on the
 * counter operations/definitions (P-4) and the logical twins of spacing,
 * size, borders and corners (P-2); CSS direction/writing mode stay off
 * (BC-17.7), as do state rules (17.5), pseudo content (17.6), outline
 * (17.5), Progress variants (17.12) and keyframes/presets.
 */
export const STYLING_AUTHORING_AVAILABILITY = {
  styleRules: true,
  pseudoContent: false,
  counters: true,
  logicalProperties: true,
  direction: false,
  outline: true,
  progressVariants: false,
  styleAssets: false,
} as const satisfies Record<string, boolean>;

export type StylingFeature = keyof typeof STYLING_AUTHORING_AVAILABILITY;

export function isStylingFeatureAuthorable(feature: StylingFeature): boolean {
  return STYLING_AUTHORING_AVAILABILITY[feature];
}
