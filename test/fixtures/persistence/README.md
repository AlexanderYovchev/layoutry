# Frozen persistence fixtures (PROJECT-1.5)

Byte-exact data as earlier Layoutry checkpoints wrote it. Tests check
that every later build still opens it, without rewriting the file. Format
1, 2 and 3 files are migrated to the current format (4, revision 0) in
memory on open (BC-05.3, BC-09.2, BC-17.2); an older file re-saves to the
same bytes apart from its version metadata (`"formatVersion": 4,` plus
`"formatRevision": 0,`), and a format 4.0 file to the very same bytes.
Never regenerate or reformat these files: a change that breaks them is
a compatibility break. Add a new fixture instead. `.gitattributes` turns
off line-ending conversion here, because sizes and SHA-256 hashes are part
of the data.

| File | Written by | How |
| --- | --- | --- |
| `project-1.1-every-element.layoutry` | PROJECT-1.1 (`04ad3d8`) | `serializeProject` at that commit, run in a temporary worktree: every insertable element plus the kitchen-sink node |
| `native-site-original-1.3.layoutry` | PROJECT-1.3/1.4 serializer | the bytes a native Save writes (UTF-8 text, no wrapper) |
| `indexeddb-library-1.2.json` | PROJECT-1.2 repository (`0fcafaf`, unchanged since) | raw `summaries`/`documents` object stores of `layoutry-projects` v1, dumped after a real `repository.write` |
| `indexeddb-recovery-1.4.json` | PROJECT-1.4 browser recovery storage (`5489ae3`) | raw `summaries`/`texts` stores of `layoutry-recovery` v1, dumped after a real snapshot write |
| `22222222222222222222222222222222-4.layoutry-recovery` | PROJECT-1.4 desktop recovery store (`5489ae3`) | a real `createRecoveryStore().write` (header line + project text) |
| `project-2-spacing-zero.layoutry` | BC-05.3 (format 2) | `serializeProject` in a throwaway test: authored zero padding/margin, mixed sides, an unset button and an empty spacing record |
| `project-2-legacy-pagination.layoutry` | BC-08.5 code (`c6a0448`, format 2), frozen at the start of BC-09.2 | `serializeProject` in a throwaway test: Basic Navbar, Breadcrumbs, the pre-BC-09.2 Pagination preset (Previous/Next Buttons, no marker) with a click interaction on Next, and its target Paragraph |
| `project-2-legacy-pagination.export.index.html`, `.export.styles.css`, `.export.script.js` | same commit and run | `exportHtmlCss(document, { mode: "separate" })` of that file: what an old Pagination must still export byte for byte |
| `project-4.0-styling-foundation.layoutry` | BC-17.2 (format 4, revision 0) | `serializeProject` in a throwaway test: document counter, keyframes and project preset assets; style rules (hover, focus-visible, disabled, parent hover, ::before content with a counter, Progress parts); counter operations; outline; logical twins (padding, radius, inset, border, inline size); direction/writing mode; a custom Progress with segments and a formatted label. Every later revision step must keep opening it |
| `project-4.2-pseudo-elements.layoutry` | BC-17.6 (format 4, revision 2) | `serializeProject` in a throwaway test: all eight style targets (::before/::after with parts content: glyph + alternative text, an Empty ::after, counter() in decimal-leading-zero and upper-roman, counters() with a separator; a Hover ::after; ::placeholder, ::marker, ::selection, ::first-line, ::backdrop on a dialog), a floated (inline-start) and an initial-letter (3 lines, sink 2) ::first-letter drop cap, and counter reset/increment (by 2)/set operations. Re-saves to the very same bytes |
| `project-4.2-pseudo-corrections.layoutry` | BC-17.6.1 (format 4, revision 2) | `serializeProject` in a throwaway test: a Basic Card component root (with a Component-hover ::after), ::before/::after content in Default, Hover and Parent hover (glyph + alternative text, counter(), counters()), ::marker content in Default and Hover, counter reset/increment/set, a floated, a Hover-only floated and an initial-letter ::first-letter, and inactive authored rules (a ::marker on a list item with an authored display, an Element rule in a state a div can't be in). Re-saves to the very same bytes; the desktop spec reopens and saves it |
| `project-4.2-flow-sizes.layoutry` | 6b9a041 (BC-17.6.1, format 4, revision 2), frozen at the start of BC-17.7.A | `serializeProject` in a throwaway test run in a temporary 6b9a041 worktree: Flow `dimensions` records (a zero offset, a south-east offset 12/−8, a west shift −20), a resized and an unsized paragraph, a resized Flex child and button, a Flex basis child, a resized Grid child, a resized Free container with a Free child, a Hover rule with size constraints, logical size, radius and cursor, and a resized section with a south offset (no authored dialog: PRJ-K1 would block the desktop spec's Ctrl+S). Migrates to 4.3 by relocating each record to `size` + `flowOffset`; the desktop spec protects it on save |
| `project-4.2-flow-sizes.export.index.html`, `.export.styles.css` | same commit and run | `exportHtmlCss(document, { mode: "separate" })`: what the migrated file must still export byte for byte |
| `project-4.3-styling-model.layoutry` | BC-17.7.A (format 4, revision 3) | `serializeProject` in a throwaway test: px, relative, keyword and single-axis Flow sizes, typed limits and logical sizes, every typography extension (two text shadows, features and variations), typed gaps and bases, order, Grid template/repeat/minmax/fit-content/auto-fill, areas, auto-flow dense, auto rows, end lines, area placement, subgrid, Normal Flow with columns, float and clear, elliptical radii, border-image, scroll/scrollbar parts, an image cursor, and every new StyleRule group. Re-saves to the very same bytes; the desktop spec reopens and saves it |
| `project-4.4-typography.layoutry` | BC-17.7.B (format 4, revision 4) | `serializeProject` in a throwaway test: a Card container with Default and Hover typography (the OD-3 inheritance bridge) over a heading, a paragraph with its own colour and a list, a paragraph with every Stage B typography field (two text shadows, one disabled; features and variation axes kept separate), ::first-line and ::placeholder typography rules, a Hover variation-axis rule, a line clamp, and the `sideways-lr` / `sideways-rl` writing modes only revision 4 can hold. Re-saves to the very same bytes apart from its revision. Since BC-17.7.D it is an older revision: the desktop spec checks its first save is protected |
| `project-4.5-grid-min.layoutry` | BC-17.7.D (format 4, revision 5) | `serializeProject` in a throwaway test: an Auto-fill cards Grid (`repeat(auto-fill, minmax(min(160px, 100%), 1fr))`) with min() implicit rows and an auto-fit min() Hover rule — the min() breadth only revision 5 can hold — plus typed width/height (50%, Fit content), typed limits (10rem, Max content), a vertical-rl element with typed logical sizes and a logical inline-start inset. Re-saves to the very same bytes; the desktop spec opens and saves it without a prompt |
| `project-3-pagination.layoutry` | BC-09.2 (format 3) | `serializeProject` in a throwaway test: the new Pagination (marker, aria-label, aria-current, disabled Previous), a labelled header with a disabled button, and an aria-current="step" link |

Tests: `src/features/project/utils/legacyProjectFiles.test.ts`,
`src/features/project/utils/projectFormatV4r3.test.ts` (BC-17.7.A),
`src/features/project/utils/projectFormatV4r4.test.ts` (BC-17.7.B),
`src/features/project/utils/projectFormatV4r5.test.ts` (BC-17.7.D),
`src/features/project/commands/projectDesktopWorkflow.test.ts` (first-save
protection for format 1 and 2 originals), `test/fixtures/legacyPagination.ts`,
`src/features/project/storage/legacyStorageRecords.test.ts`,
`desktop/recovery/legacyRecoveryRecord.test.ts`.
