# Known Issues and Stabilization Backlog

Defects and rough edges found during checkpoints but left out of their scope.
Each entry says where it was found, its impact, and what a fix would
involve. Remove an entry when it is fixed, naming the fixing checkpoint in
its report.

## Open

### Editor shortcuts act on the document behind open modal dialogs

- **Found:** EXPORT-1.4, 2026-10-28
  ([report](../reports/export-1.4-export-ui.txt), sections H and AJ).
- **What happens:** while any modal dialog is open (Export Code, the project
  dialogs, Help), document-editing shortcuts still reach the editor. Undo
  (Ctrl+Z), Redo, Cut, Paste, Duplicate and Delete change the document
  behind the dialog. `useEditorKeyboardShortcuts` listens on `window` and
  skips only text-input targets and Preview mode; a dialog's buttons don't
  count as either.
- **Impact:** the document can change unseen while a dialog has focus. Export
  is protected: its stale-preview check disables copy, download and save
  until Regenerate (a browser test relies on exactly this). Project dialogs
  aren't, though Save serializes the document at save time.
- **Suggested fix:** in the shortcut handler, return early while a modal
  dialog is open (`document.querySelector("dialog[open]")`, or an event
  target inside a `dialog`). Test that Ctrl+Z inside each dialog leaves the
  document unchanged, and that shortcuts work again after closing it.
- **Scope:** small; editor feature only.

### An effective-values spec addresses Structure rows by a stale accessible name

- **Found:** BC-17.7.D, 2026-12-08
  (`docs/reports/BC-17.7.D-Test-and-Verification.txt`, regression run).
- **What happens:** `e2e/multi-selection-effective-values.spec.ts` ("an
  element scrolled far out of view and elements hidden by CSS are still
  read") clicks the Structure row `treeitem` named exactly "Hidden A". The
  row's accessible name now includes its drag handle's label ("Hidden A
  Drag Hidden A"), so the locator never matches and the test times out.
  Not caused by BC-17.7.D: BC-17.7.D.1 reproduced the same failure (same
  accessible name) on committed baseline 22bc826 under equivalent
  conditions (`docs/reports/BC-17.7.D.1-evidence/baseline/`).
- **Impact:** test only. The product behaviour (hidden elements are read)
  is not exercised by this test until it is fixed.
- **Suggested fix:** address the row by `data-structure-row-id` (as the perf
  specs do) instead of its accessible name.
- **Scope:** small; one spec.

### A conditional-cascade correction overrides an element's document default (PD-1)

- **Found:** BC-17.7.E.2, 2026-12-11
  (`docs/reports/BC-17.7.E.2-Prototype-and-Correctness-Evidence.txt`,
  three-engine conformance; evidence `docs/reports/BC-17.7.E.2-evidence/browser/`).
- **What happens:** when an E.1.x correction restores a property to its
  Default value, it prints the CSS initial value instead of what lies beneath
  (the element's document default). Example: a rule-less paragraph in a Grid
  whose Hover centres its items and whose Focus-within sets them back to
  stretch. Under Focus-within the paragraph gets `max-width: none` and fills
  its 640 px column, instead of keeping its 65ch measure (520 px; 560.625 px
  in the exported font). Same in Chromium, Firefox and WebKit, in Design,
  Preview and Export (natively reachable by focusing a button in the grid).
- **Impact:** a visible width difference from the merged element in that
  combination of parent states; any property with a document default can be
  affected the same way.
- **Suggested fix:** take the "restore" value from what lies beneath (document
  default / base reset), not from the CSS initial value. The custom-property
  composition proposed in BC-17.7.E.2 does this by construction; owner
  decision E2-OD-1 decides whether the change ships with it.
- **Scope:** compiler only (geometryCascadeResolution corrections).
