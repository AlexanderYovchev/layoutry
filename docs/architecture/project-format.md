# Project File Format (`.layoutry`)

Layoutry's canonical, versioned project format (PROJECT-1.1). One format
serves browser storage (PROJECT-1.2, see
[project-storage.md](./project-storage.md)), desktop `.layoutry` files
(PROJECT-1.3) and future cloud storage. The decision is recorded in
[ADR-0003](../decisions/ADR-0003-versioned-project-format.md).

- **Code:** `src/features/project/`. Public API: `src/features/project/index.ts`.
- **Document schema:** `src/features/editor/schemas/editorDocumentSchema.ts`.

## Structure (format version 4, revision 5)

```json
{
  "format": "layoutry-project",
  "formatVersion": 4,
  "formatRevision": 3,
  "project": {
    "id": "0b7f1c2e-5c1a-4c8e-9a51-2f4d6f0d9e11",
    "name": "Untitled Project",
    "createdAt": "2026-10-26T09:30:00.000Z",
    "updatedAt": "2026-10-26T09:30:00.000Z"
  },
  "document": { "id": "page-root", "tag": "page", "children": [] }
}
```

- `document` is the editor's own authored tree (`EditorElementNode`, root
  tag `"page"`), stored unchanged. There is no second document model.
- **Encoding:** UTF-8 JSON, two-space indentation, trailing newline.
  Object keys are sorted (the envelope keeps the order shown above). The
  same project always produces byte-identical output.
- **Undefined properties are omitted.** Absent and undefined mean the same
  thing in the editor model.
- **Extension:** `.layoutry`.
- **Media type:** `application/vnd.layoutry.project+json`.

## What is persisted, and what is not

| Persisted (authored)                                                                                                                           | Not persisted (session / app state)                                                                       |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| The whole element tree: ids, tags, nesting and child order                                                                                     | Selection; hover and drag state                                                                           |
| Text, display names, `htmlId` and `className`                                                                                                  | Undo/redo history (`past`, `future`) and in-progress `transactionSnapshot`                                |
| Layout: Flow/Free mode, Flex/Grid container and child settings, free geometry, Flow size (`size` + `flowOffset`, revision 3; `dimensions` before), size constraints, aspect ratio, child-resize policy | Clipboard                                                                                                 |
| Styles: spacing, typography, background (image and gradient), border, radius, shape, shadows, filters, display/visibility, position            | Design/Preview mode and Preview runtime visibility                                                        |
| Media, form, progress and SVG attributes, including the SVG vector scene                                                                       | SVG edit-mode state (editing node, selected objects, tool, draft)                                         |
| Interactions, initial Preview visibility, transitions, transforms, style locks; accessibility fields and component markers (format 3)       | Snap guides; the Snap on/off preference; panel widths and collapse state (`localStorage`); editor notices |
| Project metadata: id, name, created/updated timestamps                                                                                         | File paths, storage locations, user or account ids, subscription data, generated HTML/CSS                 |

## Serialization (`serializeProject`)

- Pure:
  - it never mutates its input, regenerates ids or changes timestamps;
  - `touchProjectMetadata` updates `updatedAt` only when a caller asks.
- It throws `ProjectSerializationError` rather than write a file this
  build could not load back:
  - the document's integrity is checked first, which is safe on cyclic
    in-memory input;
  - non-finite numbers and non-plain objects are refused;
  - the finished text is run through the real loader before it is
    returned.

## Loading (`parseProjectFile`)

Pure and total. It never throws on bad input, never touches editor
state, and returns either `{ ok: true, project }` or
`{ ok: false, error: { code, message, path? } }`. It never returns a
partially valid document. Callers that read bytes (the browser import and
the desktop main process) decode them as strict UTF-8 first: a byte order
mark is skipped, and bytes that aren't UTF-8 are refused
(`invalid-encoding`) rather than silently replaced (PROJECT-1.5). The
pipeline then runs in this order:

1. **Size limit** on the raw text, checked before parsing.
2. **`JSON.parse`.** Invalid JSON gives `invalid-json`.
3. **Iterative structure scan**, using an explicit stack rather than
   recursion. It checks JSON depth, the total number of values, and the
   forbidden keys `__proto__`, `constructor` and `prototype`, failing with
   `too-complex` or `forbidden-key`. Hostile depth therefore never reaches
   recursive code.
4. **Format identification:** `format` must be `"layoutry-project"`,
   otherwise `not-a-project`.
5. **Version dispatch** (see the migration policy below).
6. **Strict Zod schema.** Unknown fields are rejected everywhere. Types,
   enums and finite numbers are enforced (`1e999`, which parses to
   Infinity, is rejected). Tags must be known editor tags. Element and
   project ids must match `[A-Za-z0-9_-]{1,128}`. Project names must
   not be blank or contain control characters (the same rule the Rename
   dialog uses, `rules/projectName.ts`). Timestamps must be ISO 8601 UTC. URL fields reuse the Inspector's own checks: no `javascript:`
   in `href`, `src` or `poster`, and no CSS-breaking characters in
   background images. Format 3's accessibility fields are validated too:
   `ariaLabel` is 1–250 characters, not blank, with no control
   characters; `ariaCurrent` is one of the WAI-ARIA tokens except
   "false"; `disabled` can only be `true`; `component` is a known
   marker. Failures give `invalid-structure`, with a path.
7. **Document integrity** (`integrity`, or `too-complex` for limits):
   - the root is `"page"`, and `"page"` appears nowhere else;
   - element ids are unique;
   - only container tags have children;
   - every interaction targets an existing element;
   - accessibility fields and component markers sit only on tags that can
     have them (`rules/accessibilityAttributes.ts`, BC-09.2);
   - ids are unique within each shadow, gradient-stop, SVG-object and
     interaction list;
   - depth and element-count limits hold.

Deliberately **not** enforced, so that no legitimate project is ever
rejected:

- Inspector value ranges (for example spacing 0–500), because the
  Inspector clamps on input and out-of-range values are harmless.
- Parent-specific child rules (for example `ul` → `li`).
- `createdAt ≤ updatedAt`, which clock changes can legitimately violate.

## Limits (`DEFAULT_PROJECT_LIMITS`)

| Limit                 | Value            | Why                                                                                      |
| --------------------- | ---------------- | ---------------------------------------------------------------------------------------- |
| File size             | 16 Mi characters | The starter page is about 5 KB. The headroom is for inline `data:` URLs in image fields. |
| Elements              | 20,000           | Far beyond what the Canvas can usefully show; bounds validation and render cost.         |
| Element nesting depth | 100              | Real layouts rarely exceed 20–30; keeps recursive validation and renderers safe.         |
| JSON depth            | 216              | Two JSON levels per element, plus at most about 6 for settings objects.                  |
| JSON values           | 2,000,000        | Bounds total validation work.                                                            |

The tests confirm that a 5,000-element project loads in well under 2 s,
and that 100,000-level nested JSON is rejected without a stack overflow.

## Versioning and migration policy

- `formatVersion` is an integer. Version 4 is current (BC-17.2), at
  `formatRevision` 0. Versions 1 (PROJECT-1.1 to BC-05.2), 2 (BC-05.3 to
  BC-08.5) and 3 (BC-09.2 to BC-17.1.3) still open through the migrations
  below; their canonical bytes are pinned by files written by that code
  (see "Compatibility fixtures").
- **`formatRevision` (format 4 and later):** an integer ≥ 0, the schema
  revision within the version. BC-17 is built in revisions (owner decision
  N9: no public release until BC-17 completes, but development files must
  keep opening): every later schema change, even a purely additive
  optional field, is one registered step (4, r) → (4, r + 1) in
  `PROJECT_REVISION_MIGRATIONS`. The revision number is the ONLY signal that
  a step has run — never the presence or absence of a field — so a user who
  resets data a step created is never migrated again. A format 4 file with
  a missing, negative or non-integer revision is refused
  (`invalid-structure`); a revision newer than this build is refused with
  `unsupported-version`, never stripped. Formats 1–3 have no revision; a
  format 1–3 file that claims one is refused as forged.
- **Revision 1 (BC-17.5.2, owner decision D2): component-root identity.**
  The element field `component` (format 3: `"pagination"` only) now
  holds the family of every composed Resource Panel component on its
  composition root: `card`, `stat-card`, `navbar`, `breadcrumbs`,
  `sidebar-navigation`, `site-footer`, `button-group`,
  `dropdown-button`, `form-field`, `search-bar`, `newsletter-signup`,
  `contact-form`, `login-form`, `badge`, `avatar-with-text`,
  `metadata-row`, `progress-bar`, `collapsible`, `modal`, `alert`,
  `toast`, `popover`, `tabs`, `drawer` (closed enum,
  `types/accessibility.ts` `ComponentMarker`; each value has exactly
  one root tag, checked by integrity). It is written only by
  `createElementNode` at insertion, never inferred, and never rendered
  or exported. The (4,0) → (4,1) step changes no content: compositions
  inserted before revision 1 stay unmarked (their Parent and profile
  states keep working; their Component-scope rules stay inactive).
  Revision 0 files are migrated in memory and protected on save like any
  older format (Save As / Overwrite / Cancel).
- **Revision 2 (BC-17.6): the ::first-letter drop cap.** Two optional
  fields, both authorable only in a `first-letter` style rule (the
  registry's per-target field allow-list): `display.float`
  (`left` | `right` | `inline-start` | `inline-end`) and
  `typography.initialLetter` (`{ lines: 2–10, sink?: 1–lines }`,
  integers; a sink deeper than the line count is refused). The
  (4,1) → (4,2) step changes no content: no revision 1 file can contain
  either field. Generated content (`StyleRule.content`), counters and
  the other seven pseudo-element targets were already part of revision
  0 (BC-17.2) and are unchanged; BC-17.6 only makes them authorable.
  Frozen fixture: `project-4.2-pseudo-elements.layoutry`.
- **Revision 5 (BC-17.7.D, OD-C1-1 Option B, owner-approved): the min()
  grid breadth.** A typed grid track breadth `{ kind: "min", lengths:
  [SizeLength, SizeLength] }` (exactly two lengths in a size unit; printed
  `min(a, b)`), accepted wherever an inflexible breadth is (a track, or a
  minmax() minimum or maximum). A newly applied **Auto-fill cards** preset
  writes `repeat(auto-fill, minmax(min(160px, 100%), 1fr))`. The
  (4,4) → (4,5) step changes no content and never converts an existing
  track; a file claiming revision 4 or older that already holds a min()
  breadth anywhere in the document (element template or implicit tracks,
  rule, keyframe stop or preset — a deep scan, since "min" is the only
  such kind) is refused as forged (`migration-failed`). Stage D's typed
  width/height, typed limits, typed logical sizes and logical insets
  needed no format change: revision 3 already stores them. Frozen fixture:
  `project-4.5-grid-min.layoutry`.
- **Revision 4 (BC-17.7.B, B-R1): sideways writing modes.** The
  typography writing-mode enum gains `sideways-rl` and `sideways-lr`,
  added only after a three-engine visual check (Chromium, Firefox and
  WebKit rotate every glyph and progress the lines as specified). The
  (4,3) → (4,4) step changes no content; a file claiming revision 3 or
  older that already holds a sideways writing mode (element, rule, keyframe
  stop or preset) is refused as forged (`migration-failed`). Stage B's
  typography controls, the OD-3 container inheritance bridge and the
  pseudo-element allow-list expansion needed no other format change: they
  activate fields revision 3 already stores. Frozen fixture:
  `project-4.4-typography.layoutry`.
- **Revision 3 (BC-17.7.A): the BC-17.7 styling model.** The one shape
  change: a Flow element's resize is no longer one px record
  `dimensions` {preferredWidth, preferredHeight, offsetX, offsetY} but the
  independent `size` {width?, height?} (typed, property-specific
  SizeValue: a length ≥ 0 in px/%/rem/em/vw/vh/dvh/svh/lvh/dvw/svw/lvw, or
  auto/min-content/max-content/fit-content/stretch) plus `flowOffset`
  {x, y} (only when non-zero). The (4,2) → (4,3) step relocates every
  record exactly (both axes px, same numbers; a zero offset pair dropped)
  in one bounded traversal. BC-17.7.A.1 correction: every record revision
  2 accepted (four finite numbers — including negative sizes, sizes above
  1,000,000 px, which the Inspector could write, and offsets of any size)
  migrates unchanged; persistence and authoring are separate (a node's px
  size axis and `flowOffset` carry any finite number; other units and
  rule-group sizes keep the authoring range). The step refuses
  (`migration-failed`) only a forged file carrying revision 3 content — an
  element field, a rule group, a group field or a revision 3 form of an
  existing field, in elements, rules or style assets; a malformed record
  is left for the strict schema (`invalid-structure`, as before 4.3).
  Everything else is
  additive and optional: typed min/max (legacy px numbers stay valid),
  typed logical sizes, typed gaps and flex-basis, flex/grid order, Grid
  track lists (≤ 24 entries, ≤ 12 tracks and count ≤ 12 per repeat, ≤ 96
  expanded, one auto-repeat of fixed sizes), named areas (≤ 12 × 12,
  rectangular), auto-flow/dense, auto rows/columns, end lines, item
  alignment, subgrid; the Normal Flow display mode, float none and clear,
  multi-column (`columns`); typography extensions (text-shadow list ≤ 8
  with ids and enabled flags, font features and font variations kept
  separate, text-wrap, line clamp, decoration, variants, …); elliptical
  radii (physical and logical); `borderImage` (gradient or image source)
  and box-decoration-break; `scroll` (snap, padding, margin, behavior,
  overscroll, standard scrollbar colour/width and typed WebKit parts);
  image cursors; and the StyleRule groups size, aspectRatio, flowLayout
  (partial flex/grid), flexChild, gridChild, columns, scroll and
  borderImage. Until their BC-17.7 stage these are persisted-only: kept,
  validated and round-tripped, but not rendered or offered (a stored rule
  holding them is inactive with the reason "awaiting-stage"; the Inspector
  shows a "saved value" note instead of overwriting one). BC-17.7.E
  activated the rule groups size, aspectRatio, flowLayout, flexChild and
  gridChild (rendered, authored in the Inspector; format unchanged). Under
  B2-OD-2 the typed size limits and typed logical sizes a rule already
  stored now print too; columns, scroll and borderImage stay persisted-only
  until BC-17.7.F / G. Scroll padding
  is non-negative, scroll margin signed (A.1). Frozen fixtures:
  `project-4.2-flow-sizes.layoutry` (a 4.2 original with its 6b9a041
  export files) and `project-4.3-styling-model.layoutry`.
- **Format 4 vs 3 (BC-17.2): the styling foundation.** Format 4 revision 0
  only adds optional data, so every format 3 document means exactly the
  same in format 4. New element fields: `styleRules` (typed per-target,
  per-state rules), `styleAssets` (document keyframes, counters and project
  presets; root only), `outline`, `counters`, `logicalSize`, `dir`,
  `progressVariant`, `progressSegments`, `progressLabel` (Progress only).
  New group fields: `spacing.marginLogical`/`paddingLogical`,
  `position.insetLogical`, `border.borderLogical`,
  `borderRadius.radiusLogical`, `typography.direction`/`unicodeBidi`/
  `writingMode`/`textOrientation`. None of it renders yet (BC-17.3+). The
  3 → 4 step rewrites nothing and inserts no default; it refuses a format
  1–3 file that already contains any of these fields. Integrity adds:
  document-unique style rule ids, one rule per (target, canonical state),
  counter references that resolve, unique asset ids and names, assets only
  on the root, Progress data only on Progress (`editor/rules/
  stylingIntegrity.ts`). See `docs/reports/BC-17.2-*` and the BC-17.1.3
  architecture reports.
- **Format 3 vs 2 (BC-09.2):** format 3 only adds four optional element
  fields, so every format 2 document means exactly the same in format 3:
  - `ariaLabel`: an accessible name (`aria-label`) on a landmark-capable
    container (nav, header, footer, main, aside, section, form), a link or
    a button;
  - `ariaCurrent`: `aria-current` on a link. "page" also makes the link
    non-navigable: it renders without its href, which stays stored;
  - `disabled` (`true` only): a disabled link renders without its href as
    `role="link" aria-disabled="true"`; a disabled button gets the native
    `disabled` attribute in Preview and Export (`aria-disabled` on the
    Design Canvas, where a native disabled button couldn't be selected);
  - `component`: a component marker, today only "pagination" on a nav,
    set by the Pagination factory and never inferred.
  They are not a free attribute bag: nothing else can be expressed, so no
  event handler or arbitrary attribute can reach the HTML. The 2 → 3 step
  rewrites nothing (no node, id or value changes, and an old Pagination
  is not converted). It refuses a format 1 or 2 file that already
  contains one of these fields: no older build wrote one, so such a file
  is hand-made, and accepting it would let a file claim an old version.
- **Format 2 vs 1:** the only difference is spacing. In format 1 every
  `spacing.margin` and `spacing.padding` box had four required numbers,
  and 0 meant "no declaration". In format 2 every side and both boxes are
  optional: an absent side is unset, and 0 is an authored `margin: 0` or
  `padding: 0`. The format 1 → 2 step removes every 0 side, then every
  empty box, and keeps the `spacing` record itself, so old projects export
  byte-for-byte the same HTML and CSS.
- **Newer than this build:** refused with `unsupported-version`, and a
  message telling the user to update Layoutry. Loading it best-effort
  would silently drop its new fields on the next save.
- **Missing, non-integer or below 1:** refused.
- **Older than this build:** upgraded by `migrateProjectFile`
  (`utils/projectFormatMigrations.ts`, PROJECT-1.5), one step at a time
  (v1 → v2 → …), each step a `FormatMigration` in
  `PROJECT_FORMAT_MIGRATIONS`. Today it has three steps, 1 → 2 (BC-05.3),
  2 → 3 (BC-09.2) and 3 → 4 (BC-17.2), then the format 4 revision steps
  ((4,0) → (4,1), BC-17.5.2; (4,1) → (4,2), BC-17.6; (4,2) → (4,3),
  BC-17.7.A; (4,3) → (4,4), BC-17.7.B).

### Inactive styling and capability expansion (owner decision B2-OD-2)

Inactive styling is **computed, never persisted**. A stored, valid value
is inactive when the capability registry doesn't apply it in the node's
current state, for example a pseudo-element field outside that target's
allow-list. It is kept, validated and saved unchanged, but not compiled.

When a later version **expands the capability registry**, previously
inactive, valid authored styling that the registry now accepts **activates
automatically** (B2-OD-2, Option A, approved in BC-17.7.B.2.1):

- All authored data is preserved. Nothing is rewritten, stripped or
  flagged.
- No suppression flag, schema change or migration is added for it, and the
  format revision does not change because of it.
- The resulting appearance change is an **intended compatibility change**.
  Each expansion documents it in its checkpoint report.
- Such values can exist in editor-saved files. Older versions couldn't
  author them through their controls, but they preserved them when opening
  and saving externally authored projects.

Precedent and evidence: BC-17.7.B (persisted-only typography activated),
BC-17.7.B.2 (pseudo-element allow-lists widened) and BC-17.7.E (state-rule
sizing and layout groups, typed rule size limits and logical sizes). The historical 4.4
fixture comparison is in
`docs/reports/BC-17.7.B.2.1-evidence/activation/`.

### Grid track extension: min() (owner decision OD-C1-1) — implemented in 4.5

Owner decision **OD-C1-1, Option B** (approved in BC-17.7.C.1.1) schedules
a Grid track model extension for **BC-17.7.D**. It is implemented as
revision 5 (the owner approved the revision in BC-17.7.D); see Revision 5
above.

- The typed track model gains `min()` as a track breadth. The schema,
  the Inspector track editor and the compiler change together.
- A newly applied **Auto-fill cards** preset then writes
  `repeat(auto-fill, minmax(min(160px, 100%), 1fr))`, so a container
  narrower than 160px no longer overflows.
- **Existing authored tracks are preserved exactly.** Nothing converts
  `minmax(160px, 1fr)` or any other stored track automatically.
- Multi-selection, the CSS clipboard, Undo/Redo and Design/Preview/Export
  parity must hold, verified in Chromium, Firefox and WebKit.
- If the extension requires a format revision, it follows the migration
  contract below and needs owner approval before implementation.

Tracks authored before 4.5 (including an earlier Auto-fill preset's
`minmax(160px, 1fr)`) keep their 160px minimum; the track editor
explains it and offers min() to cap a track at its container.

### Migration contract

Every future migration must:

- **carry every authored field forward**, never dropping content it
  doesn't understand;
- **be pure and deterministic:** no I/O, no clock, no random ids;
- **throw** on input it can't upgrade rather than guess;
- **set `formatVersion`** to its target version (checked).

The dispatcher guarantees the rest, and tests pin it with synthetic
versions (`projectFormatMigrations.test.ts`):

- the caller's object is never modified (migrations run on a clone);
- a throwing or sloppy migration fails the load with `migration-failed`
  and no partial result;
- a gap in the chain is `unsupported-version`, never a skipped step;
- the result goes through the target version's strict schema and the
  integrity check, exactly like a file written in that version.

**Failure is non-destructive by construction.** Loading never writes:
a failed migration leaves the file, library record or recovery record
exactly as it was, and the open just reports the error.

**Rollback.** Nothing is rewritten on load, so there is nothing to roll
back. The original stays on disk until the user saves.

**Upgrading an older native file (BC-05.4, format 3 since BC-09.2).**
Saving writes the current format, which older builds refuse ("made by a
newer version"). So the first Save to a desktop file that was read in an
older format (1 or 2) asks first:

- **Save As… (recommended, focused):** writes a new file and keeps the
  original byte-for-byte;
- **Overwrite Original:** replaces it, on this explicit choice only;
- **Cancel:** writes nothing.

The rule lives in the main process, so no save path can skip it (Save,
the close prompt's Save, saving restored recovery work):

- every file token records the format version of the file as the window
  last read or wrote it, including a recovery restore's original;
- a write that would raise that version returns `older-format` and
  writes nothing, unless the renderer passes `upgradeFormat` (sent only
  after Overwrite Original).

A Save dialog destination needs no second prompt, because Windows already
confirmed replacing it. After a successful save the file is in the current
format, so the prompt never repeats. Recovery snapshots never write to the
original file. The rule compares versions, so it needed no change for
format 3. BC-17.2 extends it to revisions: each token also records the
file's `formatRevision`, and a write is an upgrade when it raises the
version, or keeps the version and raises the revision
(`raisesProjectFormat`). A format 1–3 file asks before becoming format 4;
a format (4, r) file asks before becoming (4, r + 1); the same revision
saves straight back.

**Browser storage (BC-09.2 review).** Browser library projects are outside
this rule (the BC-05.4 product decision covers desktop files), and they
need no prompt:
- one origin serves one deployed build, so after an update every tab
  that loads the app is the new build;
- a browser never writes back to a file it imported: Save writes the
  library record, and Download always writes a new file;
- an older build still open in another tab that meets a format 3 library
  or recovery record refuses it with the same "newer version" message and
  doesn't change it, so nothing is lost;
- browser recovery records hold their own copy of the project text and
  are migrated in memory on restore, like any open.

### Adding a revision (format 4)

1. Bump `CURRENT_PROJECT_FORMAT_REVISION`.
2. Update the schema(s) and `projectFileV4Schema`'s revision literal.
3. Append `{ from: r - 1, migrate }` to `PROJECT_REVISION_MIGRATIONS`
   (identity unless data changes shape; it sets `formatRevision`).
4. Add a frozen fixture written by the new revision, and keep every older
   fixture (including `project-4.0-styling-foundation.layoutry`) passing.

### Adding a version

1. Bump `CURRENT_PROJECT_FORMAT_VERSION`.
2. Add a `projectFileV{n}Schema` and switch `parseProjectFile` to it.
3. Append `{ from: n - 1, migrate }` to `PROJECT_FORMAT_MIGRATIONS`.
4. Add a frozen fixture written by the new version, and keep every
   older fixture passing.

Dropping support for an old version means raising
`OLDEST_SUPPORTED_FORMAT_VERSION`; those files then get
`unsupported-version`.

Any new authored field in `EditorElementNode` requires a format version
bump, because the strict schema would otherwise reject documents
containing it. The schema's compile-time drift guards (`assertSameType`)
make `npm run typecheck` fail until the schema matches the TypeScript
model, which forces that decision.

### Other versioned data

| Data                         | Version                                                              | Newer version found                               |
| ---------------------------- | -------------------------------------------------------------------- | ------------------------------------------------- |
| Browser library (IndexedDB)  | `layoutry-projects` v1                                               | `VersionError` → "reload this page"; never opened |
| Browser recovery (IndexedDB) | `layoutry-recovery` v1, separate from the library                    | same                                              |
| Recovery records             | `recoveryVersion` 1 (record only; the text inside is a project file) | "made by a newer version of Layoutry", kept       |
| Native files                 | the project format above, as UTF-8 bytes                             | refused, file untouched                           |

IndexedDB upgrades only ever add stores (`onupgradeneeded` creates what is
missing). A blocked upgrade (an old tab still open) is reported, never
forced.

### Compatibility fixtures

`test/fixtures/persistence/` holds byte-exact data written by earlier
checkpoints:

- a PROJECT-1.1 `.layoutry` file with every element type;
- PROJECT-1.2 library records;
- PROJECT-1.4 browser and desktop recovery records;
- a BC-05.3 format 2 file with authored and unset spacing zeros;
- a format 2 file written by the BC-08.5 code with the old Pagination
  (Previous/Next Buttons, no marker), plus its exported files, which a
  format 3 build must still export byte for byte;
- the first format 3 file (BC-09.2): the new Pagination and the other
  accessibility fields;
- the first format 4.0 file (BC-17.2): every styling-foundation field.

Tests check that each still opens without rewriting anything. Format 1
and 2 files are migrated in memory; a format 2 file re-saves to the same
bytes apart from its `formatVersion`, and the format 3 file to the very
same bytes. See that folder's README. Never regenerate a fixture; add a new
one.

## Applying a loaded project (restoration contract)

```ts
const result = parseProjectFile(text); // pure; nothing changes yet
if (result.ok)
  useEditorStore.getState().replaceDocument(result.project.document);
else showError(result.error); // the current document is untouched
```

`replaceDocument` is a single store update, so subscribers never see a
half-applied load.

- **Swapped in:** `document`, and `persistedDocument` (the saved
  baseline) is set to the same document.
- **Reset:** selection, undo/redo history, the in-progress transaction,
  notices, Preview runtime visibility, SVG editing state and snap guides.
  The mode returns to Design.
- **Kept:** the clipboard and the Snap preference, both app-level.

A store test fails whenever a new store field is added without deciding
which group it belongs to.

## Unsaved changes (dirty state)

`selectHasUnsavedChanges(state)` is `document !== persistedDocument`.
This works because:

- every committed edit creates a new document object;
- undo and redo restore the exact snapshot objects, so edit → save →
  undo is dirty, and → redo is clean again.

Selection, Preview and panel changes never affect it.

`markDocumentPersisted(document)` must receive the exact object that was
serialized, so edits made during an asynchronous save still count as
unsaved.

Manually re-typing the old value is reported as dirty. That's the safe
direction.

Renames are tracked separately by the project session store (PROJECT-1.2);
see [project-storage.md](./project-storage.md#project-identity-and-dirty-state).

## File locations are not project content

A desktop file's location (PROJECT-1.3) is session state only: an opaque
token in the project store. The file never contains its own path, so
`.layoutry` files stay portable between folders and machines.

## Platform boundaries

The project feature is pure TypeScript with no filesystem, Node, DOM or
network access. It uses only `JSON`, Zod and Web Crypto (`randomUUID`,
falling back to `getRandomValues` outside secure contexts). It runs
identically in the browser, the Electron renderer and Node tests.

Storage is the caller's job:

- **Browser storage (PROJECT-1.2):** IndexedDB, in the renderer — see
  [project-storage.md](./project-storage.md).
- **Desktop files (PROJECT-1.3):** read and written by the Electron main
  process behind a narrow, validated preload API. The renderer still parses
  with `parseProjectFile`.
- **Cloud (later):** project metadata intentionally carries no owner or
  account fields.

## Known limitations

- Browser Save/Open arrived in PROJECT-1.2; native desktop files are
  PROJECT-1.3. There is no autosave: PROJECT-1.4 keeps separate recovery
  snapshots instead. A snapshot carries this same canonical text inside a
  small record with its own `recoveryVersion`; that version describes
  only the record, and the text inside is loaded (and migrated) by
  `parseProjectFile` like any file — see
  [project-recovery.md](./project-recovery.md#recovery-record).
- PROJECT-1.2 tightened project names (no control characters). A file
  hand-edited to put one in the name opens in PROJECT-1.1 and not later.
  PROJECT-1.1 had no way to rename, so no file it wrote is affected.
- Inline `data:` URLs count toward the 16 Mi limit. Very large embedded
  images will need asset storage later.
