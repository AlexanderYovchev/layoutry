import {
  CURRENT_PROJECT_FORMAT_REVISION,
  CURRENT_PROJECT_FORMAT_VERSION,
  REVISIONED_FORMAT_VERSION,
  type ProjectLoadError,
} from "@/features/project/types/projectFile";
import { FORMAT_4_4_WRITING_MODES } from "@/features/editor/types/logicalProperties";

/**
 * Upgrades a parsed `.layoutry` file object one format version, from
 * `from` to `from + 1`, and returns the upgraded object with its
 * `formatVersion` set to `from + 1`.
 *
 * The migration contract (docs/architecture/project-format.md):
 * - carry every authored field forward — never drop content it doesn't
 *   understand;
 * - be pure and deterministic: no I/O, no clock, no random ids;
 * - throw on input it can't upgrade, rather than guessing;
 * - leave validation to the target version's strict schema, which runs
 *   afterwards exactly as for a file written in that version.
 */
export interface FormatMigration {
  from: number;
  migrate: (file: Record<string, unknown>) => Record<string, unknown>;
}

const SPACING_SIDES = ["top", "right", "bottom", "left"] as const;

/**
 * Format 1 → 2 (BC-05.3): spacing zeros become unset sides.
 *
 * Format 1 stored margin and padding as four required numbers and wrote
 * no CSS for a 0, so a 0 there always meant "no declaration": a button
 * with padding 0 still rendered its own default padding. Format 2 makes
 * every side optional and treats 0 as an authored declaration. Reading a
 * format 1 zero as authored would therefore change how old projects look
 * (that button would lose its padding), so this step removes every zero
 * side, and then every box left with no side. Non-zero sides are kept
 * exactly. The spacing record itself is always kept, even when empty,
 * because its presence is what switched off the pre-3.5 container default
 * padding in format 1 and still does in format 2 (elementStyleRecipes).
 * The result renders byte-for-byte the same CSS as before.
 *
 * Only plain-object `spacing.margin` / `spacing.padding` boxes with a
 * numeric 0 are touched; anything malformed is left for the format 2
 * schema to reject, as the migration contract requires. Iterative, so
 * nesting depth (already bounded by the structure scan) never matters.
 */
function migrateSpacingZerosToUnset(
  file: Record<string, unknown>,
): Record<string, unknown> {
  const pending: unknown[] = [file.document];
  while (pending.length > 0) {
    const node = pending.pop();
    if (!isPlainObject(node)) continue;
    const spacing = node.spacing;
    if (isPlainObject(spacing)) {
      for (const box of ["margin", "padding"] as const) {
        const edges = spacing[box];
        if (!isPlainObject(edges)) continue;
        for (const side of SPACING_SIDES) {
          if (edges[side] === 0) delete edges[side];
        }
        if (Object.keys(edges).length === 0) delete spacing[box];
      }
    }
    if (Array.isArray(node.children)) pending.push(...node.children);
  }
  return { ...file, formatVersion: 2 };
}

/** The element fields format 3 added (BC-09.2). No format 1 or 2 file can contain them. */
export const FORMAT_3_ELEMENT_FIELDS = [
  "ariaLabel",
  "ariaCurrent",
  "disabled",
  "component",
] as const;

/**
 * Format 2 → 3 (BC-09.2): accessibility fields and component markers.
 *
 * Format 3 only ADDS optional element fields, so every format 2 document
 * is already a valid format 3 document with the same meaning: nothing is
 * rewritten, no id changes, and existing Paginations are NOT turned into
 * the new component (they have no marker and keep their buttons).
 *
 * The one check: an older file must not already contain a format 3
 * field. A format 2 build could never have written one, so such a file is
 * hand-edited or forged, and accepting it would let a file claim an old
 * version to skip the first-save upgrade prompt while carrying new data.
 * It throws, which fails the load with `migration-failed` and leaves the
 * file untouched. Iterative, like the 1 → 2 step.
 */
function migrateToAccessibilityFields(
  file: Record<string, unknown>,
): Record<string, unknown> {
  const pending: unknown[] = [file.document];
  while (pending.length > 0) {
    const node = pending.pop();
    if (!isPlainObject(node)) continue;
    for (const field of FORMAT_3_ELEMENT_FIELDS) {
      if (Object.hasOwn(node, field))
        throw new Error(
          `the file claims an older format but contains "${field}", which only format 3 has`,
        );
    }
    if (Array.isArray(node.children)) pending.push(...node.children);
  }
  return { ...file, formatVersion: 3 };
}

/** The element fields format 4 revision 0 added (BC-17.2). No format 1–3 file can contain them. */
export const FORMAT_4_ELEMENT_FIELDS = [
  "styleRules",
  "styleAssets",
  "outline",
  "counters",
  "logicalSize",
  "dir",
  "progressVariant",
  "progressSegments",
  "progressLabel",
] as const;

/** The fields format 4 added inside existing groups (P-2 logical twins and direction). */
export const FORMAT_4_GROUP_FIELDS: readonly (readonly [
  group: string,
  field: string,
])[] = [
  ["spacing", "marginLogical"],
  ["spacing", "paddingLogical"],
  ["position", "insetLogical"],
  ["border", "borderLogical"],
  ["borderRadius", "radiusLogical"],
  ["typography", "direction"],
  ["typography", "unicodeBidi"],
  ["typography", "writingMode"],
  ["typography", "textOrientation"],
];

/**
 * Format 3 → 4 (BC-17.2): the styling foundation.
 *
 * Format 4 revision 0 only ADDS optional fields (style rules, assets,
 * outline, counters, logical twins, direction, Progress variant data), so
 * every format 3 document is already a valid format 4 document with the
 * same meaning: nothing is rewritten, no id changes, no default is
 * inserted, no physical value becomes logical. Only the version metadata
 * changes: formatVersion 4 and formatRevision 0.
 *
 * The one check, as for 2 → 3: an older file must not already contain a
 * format 4 field or a formatRevision. An older build could never have
 * written one, so such a file is forged or hand-edited, and accepting it
 * would let it skip the first-save upgrade prompt while carrying new
 * data. It throws: the load fails with `migration-failed` and the file is
 * untouched. Iterative.
 */
function migrateToStylingFoundation(
  file: Record<string, unknown>,
): Record<string, unknown> {
  if (Object.hasOwn(file, "formatRevision"))
    throw new Error(
      'the file claims an older format but contains "formatRevision", which only format 4 has',
    );
  const pending: unknown[] = [file.document];
  while (pending.length > 0) {
    const node = pending.pop();
    if (!isPlainObject(node)) continue;
    for (const field of FORMAT_4_ELEMENT_FIELDS) {
      if (Object.hasOwn(node, field))
        throw new Error(
          `the file claims an older format but contains "${field}", which only format 4 has`,
        );
    }
    for (const [group, field] of FORMAT_4_GROUP_FIELDS) {
      const settings = node[group];
      if (isPlainObject(settings) && Object.hasOwn(settings, field))
        throw new Error(
          `the file claims an older format but contains "${group}.${field}", which only format 4 has`,
        );
    }
    if (Array.isArray(node.children)) pending.push(...node.children);
  }
  return { ...file, formatVersion: 4, formatRevision: 0 };
}

/** Every format-version migration this build knows, oldest first. */
export const PROJECT_FORMAT_MIGRATIONS: readonly FormatMigration[] = [
  { from: 1, migrate: migrateSpacingZerosToUnset },
  { from: 2, migrate: migrateToAccessibilityFields },
  { from: 3, migrate: migrateToStylingFoundation },
];

/**
 * One schema revision step inside a revisioned format version: from
 * revision `from` to `from + 1`, returning the file with
 * `formatRevision` set to `from + 1` (and the same formatVersion). The
 * same contract as FormatMigration: carry everything forward, pure,
 * throw rather than guess, validation afterwards.
 */
export interface RevisionMigration {
  from: number;
  migrate: (file: Record<string, unknown>) => Record<string, unknown>;
}

/**
 * (4,0) → (4,1), BC-17.5.2 (owner decision D2): revision 1 widens the
 * ComponentMarker vocabulary (every composed Resource Panel family can
 * carry its root identity). Every revision-0 marker ("pagination") stays
 * valid, so the step carries the document forward untouched. It never
 * classifies existing unmarked compositions: identity is never inferred
 * from structure, names or styling, so an old Card stays an ordinary
 * container (its Parent / Container-profile states keep working).
 */
function migrateToComponentIdentity(
  file: Record<string, unknown>,
): Record<string, unknown> {
  return { ...file, formatRevision: 1 };
}

/**
 * Every format 4 revision step this build knows, oldest first. Later BC-17
 * checkpoints append (4,1)→(4,2), … here, each with its own frozen fixtures.
 */
/**
 * (4,1) → (4,2), BC-17.6: two optional typed fields for the ::first-letter
 * drop cap (display.float, typography.initialLetter). No revision 1 file
 * can contain them, so the step carries the document forward untouched.
 */
function migrateToDropCap(
  file: Record<string, unknown>,
): Record<string, unknown> {
  return { ...file, formatRevision: 2 };
}

/**
 * The element fields revision 3 (BC-17.7.A) introduces. No revision ≤ 2
 * build could write them, so finding one in an older file means it is
 * forged or hand-edited; the step refuses it (as 3 → 4 does for format 4
 * fields) instead of letting it skip the first-save upgrade prompt.
 */
export const FORMAT_4_3_ELEMENT_FIELDS = [
  "size",
  "flowOffset",
  "columns",
  "scroll",
  "borderImage",
] as const;

/**
 * BC-17.7.A.1 (A-QA-01) — every other piece of content revision 3 added, as
 * frozen lists (this step must keep recognising exactly what revision 2
 * could not hold, whatever later revisions add; projectFormatV4r3.test.ts
 * checks them against the schema's extension field sets). Field names:
 */
export const FORMAT_4_3_RULE_GROUP_KEYS = [
  "size",
  "aspectRatio",
  "flowLayout",
  "flexChild",
  "gridChild",
  "columns",
  "scroll",
  "borderImage",
] as const;
export const FORMAT_4_3_TYPOGRAPHY_FIELDS = [
  "textTransform",
  "wordSpacing",
  "whiteSpace",
  "textWrap",
  "textOverflow",
  "lineClamp",
  "textShadow",
  "textDecorationStyle",
  "textDecorationColor",
  "textDecorationThickness",
  "textUnderlineOffset",
  "textUnderlinePosition",
  "fontVariantCaps",
  "fontVariantNumeric",
  "fontVariantLigatures",
  "fontKerning",
  "fontStretch",
  "fontOpticalSizing",
  "fontFeatureSettings",
  "fontVariationSettings",
  "textIndent",
  "hyphens",
  "wordBreak",
  "overflowWrap",
  "lineBreak",
  "verticalAlign",
  "textEmphasis",
] as const;
export const FORMAT_4_3_GRID_CONTAINER_FIELDS = [
  "template",
  "areas",
  "autoFlow",
  "autoRows",
  "autoColumns",
  "justifyItems",
  "alignItems",
  "justifyContent",
  "alignContent",
  "subgrid",
] as const;
export const FORMAT_4_3_GRID_CHILD_FIELDS = [
  "columnEnd",
  "rowEnd",
  "area",
  "justifySelf",
  "alignSelf",
  "order",
] as const;
/** Units only revision 3's typed sizes have (revision ≤ 2 logical sizes used CssUnit). */
const FORMAT_4_3_ONLY_UNITS = new Set([
  "dvh",
  "svh",
  "lvh",
  "dvw",
  "svw",
  "lvw",
]);

const hasAny = (settings: unknown, fields: readonly string[]) =>
  isPlainObject(settings) &&
  fields.some((field) => Object.hasOwn(settings, field));
const isTypedValue = (value: unknown) =>
  value !== undefined && typeof value !== "number";

/**
 * The first revision 3 content in one set of styling groups (an element's
 * base groups, or a rule's / keyframe stop's / preset's `groups`), or null:
 * new fields AND new forms of existing fields (the values revision 2's
 * strict schema refused). Malformed shapes are left for the schema.
 */
function revision3GroupContent(groups: Record<string, unknown>): string | null {
  const typography = groups.typography;
  if (hasAny(typography, FORMAT_4_3_TYPOGRAPHY_FIELDS))
    return "a 4.3 typography field";
  if (
    isPlainObject(typography) &&
    (typography.textAlign === "start" || typography.textAlign === "end")
  )
    return "typography.textAlign start/end";
  const display = groups.display;
  if (isPlainObject(display)) {
    if (Object.hasOwn(display, "clear")) return "display.clear";
    if (display.float === "none") return 'display.float "none"';
    if (isPlainObject(display.cursor)) return "an image cursor";
  }
  const radius = groups.borderRadius;
  if (isPlainObject(radius)) {
    const corners = [
      radius.topLeft,
      radius.topRight,
      radius.bottomRight,
      radius.bottomLeft,
    ];
    const logical = radius.radiusLogical;
    if (isPlainObject(logical))
      corners.push(
        logical.startStart,
        logical.startEnd,
        logical.endStart,
        logical.endEnd,
      );
    if (
      corners.some(
        (corner) => isPlainObject(corner) && Object.hasOwn(corner, "x"),
      )
    )
      return "an elliptical radius";
  }
  const constraints = groups.sizeConstraints;
  if (
    isPlainObject(constraints) &&
    [
      constraints.minWidth,
      constraints.minHeight,
      constraints.maxWidth,
      constraints.maxHeight,
    ].some(isTypedValue)
  )
    return "a typed size constraint";
  const logicalSize = groups.logicalSize;
  if (
    isPlainObject(logicalSize) &&
    Object.values(logicalSize).some(
      (value) =>
        isPlainObject(value) &&
        (Object.hasOwn(value, "keyword") ||
          (typeof value.unit === "string" &&
            FORMAT_4_3_ONLY_UNITS.has(value.unit))),
    )
  )
    return "a typed logical size";
  const layout = groups.flowLayout;
  if (isPlainObject(layout)) {
    if (layout.display === "normal") return 'flowLayout.display "normal"';
    for (const container of [layout.flex, layout.grid])
      if (
        isPlainObject(container) &&
        (isTypedValue(container.rowGap) || isTypedValue(container.columnGap))
      )
        return "a typed gap";
    if (hasAny(layout.grid, FORMAT_4_3_GRID_CONTAINER_FIELDS))
      return "a 4.3 grid container field";
  }
  const flexChild = groups.flexChild;
  if (
    isPlainObject(flexChild) &&
    (Object.hasOwn(flexChild, "order") || isPlainObject(flexChild.basis))
  )
    return "a 4.3 flex item field";
  if (hasAny(groups.gridChild, FORMAT_4_3_GRID_CHILD_FIELDS))
    return "a 4.3 grid item field";
  return null;
}

/** The first revision 3 content in a rule-shaped `groups` (rule, keyframe stop, preset payload), or null. */
function revision3RuleGroupsContent(groups: unknown): string | null {
  if (!isPlainObject(groups)) return null;
  for (const key of FORMAT_4_3_RULE_GROUP_KEYS)
    if (Object.hasOwn(groups, key)) return `a "${key}" rule group`;
  return revision3GroupContent(groups);
}

function revision3RulesContent(rules: unknown): string | null {
  if (!Array.isArray(rules)) return null;
  for (const rule of rules) {
    const found = isPlainObject(rule)
      ? revision3RuleGroupsContent(rule.groups)
      : null;
    if (found) return found;
  }
  return null;
}

function revision3KeyframesContent(keyframes: unknown): string | null {
  if (!Array.isArray(keyframes)) return null;
  for (const definition of keyframes) {
    if (!isPlainObject(definition) || !Array.isArray(definition.stops))
      continue;
    for (const stop of definition.stops) {
      const found = isPlainObject(stop)
        ? revision3RuleGroupsContent(stop.groups)
        : null;
      if (found) return found;
    }
  }
  return null;
}

/** The first revision 3 content anywhere in one element (its own fields, groups, rules and style assets), or null. */
export function revision3ElementContent(
  node: Record<string, unknown>,
): string | null {
  for (const field of FORMAT_4_3_ELEMENT_FIELDS)
    if (Object.hasOwn(node, field)) return `"${field}"`;
  const own =
    revision3GroupContent(node) ?? revision3RulesContent(node.styleRules);
  if (own) return own;
  const assets = node.styleAssets;
  if (!isPlainObject(assets)) return null;
  const keyframes = revision3KeyframesContent(assets.keyframes);
  if (keyframes) return keyframes;
  if (Array.isArray(assets.presets))
    for (const preset of assets.presets) {
      const payload = isPlainObject(preset) ? preset.payload : undefined;
      if (!isPlainObject(payload)) continue;
      const found =
        revision3RuleGroupsContent(payload.groups) ??
        revision3RulesContent(payload.rules) ??
        revision3KeyframesContent(payload.keyframes);
      if (found) return found;
    }
  return null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * (4,2) → (4,3), BC-17.7.A: independent Width/Height. Revision ≤ 2 stored
 * a Flow element's resize as one px record, `dimensions` {preferredWidth,
 * preferredHeight, offsetX, offsetY}; revision 3 stores the independent
 * `size` {width?, height?} (typed SizeValue) and the separate
 * `flowOffset` {x, y} (only when non-zero). The step relocates the record
 * exactly: both axes become px lengths with the same numbers, a non-zero
 * offset pair is kept as flowOffset, a zero pair is dropped (the renderer
 * treated 0 and absent identically). Nothing else changes: ids, rule ids,
 * component markers, counters, every other field are carried as they are,
 * so the generated CSS is byte-identical.
 *
 * Every historically valid record migrates (A.1, A-QA-01): revision ≤ 2
 * accepted exactly four finite numbers (strict, all required), and so does
 * this step — fractional, zero, negative, very large values and offsets of
 * any size are relocated with their numbers unchanged (node.size's px axis
 * and flowOffset carry any finite number), so the printed CSS is the same
 * bytes and renders the same. No value is clamped, defaulted or dropped.
 *
 * Throws (load fails with `migration-failed`, file untouched) only when
 * the file already carries revision 3 content (forged or hand-edited): a
 * revision 3 element field, rule group, group field, or a revision 3 form
 * of an existing field, in the element, its rules or its style assets
 * (revision3ElementContent) — the same "an older build could not have
 * written it" refusal as 2 → 3 and 3 → 4. A `dimensions` record that
 * revision ≤ 2 itself refused (not exactly four finite numbers) is left
 * untouched for the strict schema, which refuses it (invalid-structure),
 * as the migration contract prescribes for malformed input.
 *
 * One bounded, iterative traversal of the document (depth and node count
 * are already bounded by the structure scan that runs before migrations).
 */
function migrateToIndependentSize(
  file: Record<string, unknown>,
): Record<string, unknown> {
  const pending: unknown[] = [file.document];
  while (pending.length > 0) {
    const node = pending.pop();
    if (!isPlainObject(node)) continue;
    const newer = revision3ElementContent(node);
    if (newer)
      throw new Error(
        `the file claims format revision 2 or older but contains ${newer}, which only revision 3 has`,
      );
    const dimensions = node.dimensions;
    // A record revision ≤ 2 itself refused (not exactly four finite numbers)
    // is left as it is: the strict revision 3 schema then refuses the file
    // with invalid-structure — the very code 6b9a041 gave it (A.1 oracle).
    if (
      isPlainObject(dimensions) &&
      Object.keys(dimensions).length === 4 &&
      isFiniteNumber(dimensions.preferredWidth) &&
      isFiniteNumber(dimensions.preferredHeight) &&
      isFiniteNumber(dimensions.offsetX) &&
      isFiniteNumber(dimensions.offsetY)
    ) {
      const { preferredWidth, preferredHeight, offsetX, offsetY } = dimensions;
      delete node.dimensions;
      node.size = {
        width: { value: preferredWidth, unit: "px" },
        height: { value: preferredHeight, unit: "px" },
      };
      // -0 is a zero offset too (the renderer printed it as 0).
      if (offsetX !== 0 || offsetY !== 0)
        node.flowOffset = { x: offsetX + 0, y: offsetY + 0 };
    }
    if (Array.isArray(node.children)) pending.push(...node.children);
  }
  return { ...file, formatRevision: 3 };
}

/** Whether a typography group holds a writing mode only revision 4 has. */
function hasRevision4WritingMode(groups: unknown): boolean {
  if (!isPlainObject(groups)) return false;
  const typography = groups.typography;
  return (
    isPlainObject(typography) &&
    typeof typography.writingMode === "string" &&
    FORMAT_4_4_WRITING_MODES.includes(typography.writingMode)
  );
}

/** Whether one element (its groups, rules and style assets) holds revision 4 content. */
export function revision4ElementContent(
  node: Record<string, unknown>,
): boolean {
  if (hasRevision4WritingMode(node)) return true;
  const ruleGroups = (rules: unknown) =>
    Array.isArray(rules) &&
    rules.some(
      (rule) => isPlainObject(rule) && hasRevision4WritingMode(rule.groups),
    );
  const stopGroups = (keyframes: unknown) =>
    Array.isArray(keyframes) &&
    keyframes.some(
      (definition) =>
        isPlainObject(definition) &&
        Array.isArray(definition.stops) &&
        definition.stops.some(
          (stop) => isPlainObject(stop) && hasRevision4WritingMode(stop.groups),
        ),
    );
  if (ruleGroups(node.styleRules)) return true;
  const assets = node.styleAssets;
  if (!isPlainObject(assets)) return false;
  if (stopGroups(assets.keyframes)) return true;
  return (
    Array.isArray(assets.presets) &&
    assets.presets.some((preset) => {
      const payload = isPlainObject(preset) ? preset.payload : undefined;
      return (
        isPlainObject(payload) &&
        (hasRevision4WritingMode(payload.groups) ||
          ruleGroups(payload.rules) ||
          stopGroups(payload.keyframes))
      );
    })
  );
}

/**
 * (4,3) → (4,4), BC-17.7.B (B-R1): the sideways-rl / sideways-lr writing
 * modes. Content-neutral — every revision 3 value means the same in
 * revision 4. Refuses (migration-failed, file untouched) a file that claims
 * revision 3 or older but already holds a sideways writing mode anywhere
 * (element, rules, style assets): an older build could not have written it.
 */
function migrateToSidewaysWritingModes(
  file: Record<string, unknown>,
): Record<string, unknown> {
  const pending: unknown[] = [file.document];
  while (pending.length > 0) {
    const node = pending.pop();
    if (!isPlainObject(node)) continue;
    if (revision4ElementContent(node))
      throw new Error(
        "the file claims format revision 3 or older but contains a sideways writing mode, which only revision 4 has",
      );
    if (Array.isArray(node.children)) pending.push(...node.children);
  }
  return { ...file, formatRevision: 4 };
}

/**
 * Whether `value` holds, anywhere, a typed min() grid breadth
 * ({ kind: "min", lengths: [...] } — the only "min" kind in the model, in
 * element, rule, keyframe and preset grid tracks alike).
 */
export function hasRevision5Content(value: unknown): boolean {
  const pending: unknown[] = [value];
  while (pending.length > 0) {
    const entry = pending.pop();
    if (Array.isArray(entry)) {
      pending.push(...entry);
      continue;
    }
    if (!isPlainObject(entry)) continue;
    if (entry.kind === "min" && Array.isArray(entry.lengths)) return true;
    pending.push(...Object.values(entry));
  }
  return false;
}

/**
 * (4,4) → (4,5), BC-17.7.D (OD-C1-1 Option B, owner-approved): the typed
 * min() grid breadth (e.g. the Auto-fill cards preset's
 * minmax(min(160px, 100%), 1fr)). Content-neutral — every revision 4 value
 * means the same in revision 5, and existing tracks are never converted.
 * Refuses (migration-failed, file untouched) a file that claims revision 4
 * or older but already holds a min() breadth anywhere: an older build could
 * not have written it.
 */
function migrateToMinGridBreadth(file: Record<string, unknown>): Record<string, unknown> {
  if (hasRevision5Content(file.document))
    throw new Error(
      "the file claims format revision 4 or older but contains a min() grid track size, which only revision 5 has",
    );
  return { ...file, formatRevision: 5 };
}

export const PROJECT_REVISION_MIGRATIONS: readonly RevisionMigration[] = [
  { from: 0, migrate: migrateToComponentIdentity },
  { from: 1, migrate: migrateToDropCap },
  { from: 2, migrate: migrateToIndependentSize },
  { from: 3, migrate: migrateToSidewaysWritingModes },
  { from: 4, migrate: migrateToMinGridBreadth },
];

/** The oldest format this build still opens. */
export const OLDEST_SUPPORTED_FORMAT_VERSION = 1;

export interface MigrationOptions {
  currentVersion: number;
  oldestVersion: number;
  migrations: readonly FormatMigration[];
  /**
   * Revisions inside one format version (BC-17.2). Applied when the file
   * reaches `formatVersion`; omitted for chains that have no revisions.
   */
  revisions?: {
    formatVersion: number;
    currentRevision: number;
    migrations: readonly RevisionMigration[];
  };
}

const DEFAULT_OPTIONS: MigrationOptions = {
  currentVersion: CURRENT_PROJECT_FORMAT_VERSION,
  oldestVersion: OLDEST_SUPPORTED_FORMAT_VERSION,
  migrations: PROJECT_FORMAT_MIGRATIONS,
  revisions: {
    formatVersion: REVISIONED_FORMAT_VERSION,
    currentRevision: CURRENT_PROJECT_FORMAT_REVISION,
    migrations: PROJECT_REVISION_MIGRATIONS,
  },
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The version dispatcher (PROJECT-1.1, made a step chain in PROJECT-1.5).
 * Brings a parsed file object to the current format one step at a time.
 *
 * Loading never writes anything, so a failed migration can't touch the
 * file it came from: the open simply fails with a clear error. Files
 * newer than this build are refused (never "best-effort" loaded), because
 * silently ignoring their new fields would lose data on the next save.
 */
export function migrateProjectFile(
  raw: object,
  options: MigrationOptions = DEFAULT_OPTIONS,
): { ok: true; value: unknown } | { ok: false; error: ProjectLoadError } {
  const version: unknown = Reflect.get(raw, "formatVersion");
  if (
    typeof version !== "number" ||
    !Number.isInteger(version) ||
    version < 1
  ) {
    return {
      ok: false,
      error: {
        code: "not-a-project",
        message: "The project file has no valid format version.",
        path: "formatVersion",
      },
    };
  }
  if (version > options.currentVersion) {
    return {
      ok: false,
      error: {
        code: "unsupported-version",
        message: `This project was saved by a newer version of Layoutry (format ${version}). Update Layoutry to open it.`,
        path: "formatVersion",
      },
    };
  }
  const noLongerSupported = {
    ok: false as const,
    error: {
      code: "unsupported-version" as const,
      message: `Project format ${version} is no longer supported.`,
      path: "formatVersion",
    },
  };
  if (version < options.oldestVersion) return noLongerSupported;

  // BC-17.2: a file already in a revisioned version must carry a valid
  // revision, and one newer than this build is refused (never stripped).
  const revisions = options.revisions;
  const revisioned =
    revisions !== undefined && version === revisions.formatVersion;
  let revision = 0;
  if (revisioned) {
    const value: unknown = Reflect.get(raw, "formatRevision");
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0)
      return {
        ok: false,
        error: {
          code: "invalid-structure",
          message:
            "The project file has no valid format revision (a whole number, 0 or more).",
          path: "formatRevision",
        },
      };
    if (value > revisions.currentRevision)
      return {
        ok: false,
        error: {
          code: "unsupported-version",
          message: `This project was saved by a newer version of Layoutry (format ${version}, revision ${value}). Update Layoutry to open it.`,
          path: "formatRevision",
        },
      };
    revision = value;
  }
  if (
    version === options.currentVersion &&
    (!revisioned || revision === revisions.currentRevision)
  )
    return { ok: true, value: raw };

  // The caller's object is never modified, whatever a migration does.
  let file: unknown = structuredClone(raw);
  for (let step = version; step < options.currentVersion; step += 1) {
    const migration = options.migrations.find(
      (candidate) => candidate.from === step,
    );
    if (!migration || !isPlainObject(file)) return noLongerSupported;
    try {
      file = migration.migrate(file);
    } catch (error) {
      return migrationFailed(version, error);
    }
    if (!isPlainObject(file) || file.formatVersion !== step + 1)
      return migrationFailed(
        version,
        new Error(
          `format ${step} → ${step + 1} produced no format ${step + 1} file`,
        ),
      );
  }
  return applyRevisionSteps(file, version, options);
}

/**
 * Brings a file that has reached the revisioned version to the current
 * revision, one registered step at a time. A missing step is a gap
 * (refused, never skipped); a step that throws or doesn't produce the
 * next revision fails the load without touching the file.
 */
function applyRevisionSteps(
  migrated: unknown,
  originalVersion: number,
  options: MigrationOptions,
): { ok: true; value: unknown } | { ok: false; error: ProjectLoadError } {
  const revisions = options.revisions;
  if (
    revisions === undefined ||
    options.currentVersion !== revisions.formatVersion ||
    !isPlainObject(migrated)
  )
    return { ok: true, value: migrated };
  let file: Record<string, unknown> = migrated;
  const start = file.formatRevision;
  if (typeof start !== "number" || !Number.isInteger(start) || start < 0)
    return migrationFailed(
      originalVersion,
      new Error(`format ${revisions.formatVersion} has no format revision`),
    );
  for (let step = start; step < revisions.currentRevision; step += 1) {
    const migration = revisions.migrations.find(
      (candidate) => candidate.from === step,
    );
    if (!migration)
      return {
        ok: false,
        error: {
          code: "unsupported-version",
          message: `Project format ${revisions.formatVersion} revision ${step} is no longer supported.`,
          path: "formatRevision",
        },
      };
    let next: Record<string, unknown>;
    try {
      next = migration.migrate(file);
    } catch (error) {
      return migrationFailed(originalVersion, error);
    }
    if (
      !isPlainObject(next) ||
      next.formatVersion !== revisions.formatVersion ||
      next.formatRevision !== step + 1
    )
      return migrationFailed(
        originalVersion,
        new Error(
          `revision ${step} → ${step + 1} produced no revision ${step + 1} file`,
        ),
      );
    file = next;
  }
  return { ok: true, value: file };
}

function migrationFailed(
  version: number,
  error: unknown,
): { ok: false; error: ProjectLoadError } {
  const detail = error instanceof Error ? ` (${error.message})` : "";
  return {
    ok: false,
    error: {
      code: "migration-failed",
      message: `This project uses an older format (${version}) that Layoutry couldn't upgrade${detail}. The file itself was not changed.`,
      path: "formatVersion",
    },
  };
}
