# Roadmap: Milestones

High-level milestone sequence for Layoutry. This tracks _what stage the
project is at_, not detailed task breakdowns — implementation commitments
within a milestone are scoped and approved when that milestone starts.

| Milestone | Description                                                            | Status                         |
| --------- | ---------------------------------------------------------------------- | ------------------------------ |
| M0        | Repository and product definition                                      | Complete                       |
| M1        | Technical foundation (Next.js, TypeScript, Tailwind, testing, linting) | Complete, pending final commit |
| M2        | Application shell                                                      | Next                           |
| M3        | Editor document model                                                  | Planned                        |
| M4        | Canvas rendering and selection                                         | Planned                        |
| M5        | Element insertion and manipulation                                     | Planned                        |
| M6        | CSS inspector                                                          | Planned                        |
| M7        | Component library                                                      | Planned                        |
| M8        | HTML/CSS export                                                        | In progress (EXPORT-1.4)       |
| M9        | Local project persistence                                              | Planned                        |
| M10       | Authentication and cloud projects                                      | Planned                        |
| M11       | Subscription and billing                                               | Planned                        |
| M12       | AI assistance                                                          | Planned                        |
| M13       | Production hardening and public release                                | Planned                        |

## Notes

- **M0 — Repository and product definition:** product concept, repository
  initialization, and naming (Layoutry) are settled — see
  [docs/project-idea.md](../project-idea.md).
- **M1 — Technical foundation:** the Next.js App Router + TypeScript strict
  - Tailwind + Zustand + dnd-kit + Zod + Vitest/RTL + Playwright + ESLint +
    Prettier foundation is scaffolded and passing `lint`, `typecheck`, `test`,
    `build`, and `test:e2e` — see
    [docs/reports/foundation-setup.md](../reports/foundation-setup.md). Marked
    complete pending the final commit of this working tree into version
    control.
- **M2 — Application shell:** the next milestone. Scope to be defined when
  work begins; not yet detailed here.
- **M3 and later** are placeholders for sequencing only. None of their
  implementation details are approved yet — see
  [docs/architecture/editor-domain-model.md](../architecture/editor-domain-model.md)
  for the one architectural principle already locked in for M3 (a typed,
  serializable document model as the editor's source of truth).
- **M8 — HTML/CSS export:** EXPORT-1.1 audited the codebase
  ([report](../reports/export-1.1-architecture-audit.txt)); EXPORT-1.2
  delivered the pure HTML/CSS engine, its IR and visual parity tests
  ([export-engine.md](../architecture/export-engine.md),
  [report](../reports/export-1.2-html-css-export-foundation.txt));
  EXPORT-1.3 added the interaction runtime
  ([report](../reports/export-1.3-interaction-runtime.txt)); EXPORT-1.4
  added the Export Code dialog, browser downloads and native desktop saving
  ([export-ui.md](../architecture/export-ui.md),
  [report](../reports/export-1.4-export-ui.txt)). Tailwind (EXPORT-1.5),
  React and Vue follow, each after review.
- **BC-17.7 — CSS capability expansion (stages A–H):** Stage A (model,
  format 4.3), Stage B (advanced typography, container inheritance, format
  4.4) and corrections B.1 / B.1.1 are complete. BC-17.7.B.2 implements
  owner decision **B2-OD-1 (Option A)**: every pseudo-element typography
  capability that renders visibly in Chromium plus at least one other
  engine (O15) and is practically applicable is now offered. That includes
  line clamping on a Block `::before` / `::after` generated box. The final
  property-by-target coverage is in
  `docs/reports/BC-17.7.B.2-evidence/final-coverage-matrix.txt`; the
  combinations still excluded are single-engine or inapplicable. That is
  50 new combinations; BC-17.7.B.2.1 adds 3 more on text-area placeholders.
  Owner decision **B2-OD-2 (Option A)**: a capability-registry expansion
  activates previously inactive, valid stored styling automatically, an
  intended compatibility change with no flag, schema change or migration
  (policy in `docs/architecture/project-format.md`). Cumulative coverage:
  53 newly enabled property-target combinations.
- **BC-17.7.C — Advanced Flexbox and Grid (implemented, awaiting external
  QA review):**
  - Flex additions: align-content, typed gaps, basis in any unit or
    keyword, and order.
  - Grid track editor for typed tracks: repeat, auto-fill/auto-fit,
    minmax and fit-content, validated per QA-04 before any write.
  - Named-areas matrix editor and atomic, undoable presets.
  - Auto flow, dense packing and implicit tracks.
  - Item and content alignment; subgrid, active only inside a parent Grid.
  - Grid item placement by area or end line, plus self alignment and order.
  - Multi-selection reports Shared, Mixed or Unknown (QA-03), on effective
    values from C.1.
  - The same compiler serves Design, Preview and Export, verified in three
    engines.
  - Format 4.4 is unchanged. Under B2-OD-2, stored grid and flex values in
    the frozen 4.3 fixture now render.
  - Layout set by conditional rule groups stays persisted-only (Stage E).

  - BC-17.7.C.1 QA corrections (awaiting external QA review):
    - Multi-selection compares effective (computed) values; authored track
      structure and resolved track geometry are reported separately.
    - Bulk edits change only the edited field and keep each element's
      other settings; compatible controls stay available while other
      settings differ.
    - Combined Place items / Place content / Place self write both
      longhands; no shorthand is persisted.
    - The track editor enforces the auto-repeat grammar.
    - An end line no longer clamps its start line.
    - Paste notices name a missing area or an inactive subgrid.
    - The track editor states the auto-repeat minimum.
    - Format 4.4 is unchanged.

  - BC-17.7.C.1.1 final QA corrections (committed 08092b7):
    - Effective comparison is context-aware: grid placement spans, reversed
      flex directions and wrap-reverse, percentage flex basis in column
      containers, and per-axis subgrid activity.
    - Every single-selection Flexbox/Grid control has a bulk form,
      including track lists, implicit tracks, named areas, subgrid axes,
      grid lines and spans, and flex basis.
    - An explicitly chosen value reaches every selected element, even when
      the first element already has it.
    - Implicit track sizes can be reordered.
    - The notice for an undefined named area no longer promises a location.
    - Format 4.4 is unchanged.

  - BC-17.7.C.1.2 final verification and evidence retention (awaiting
    external QA review):
    - Percentage flex basis: the main axis follows the container's
      writing mode (a row in a vertical mode runs along the height). A
      percentage equals a px length only as Unknown.
    - Subgrid is active per axis exactly when the browser computes a
      subgrid line-name list. This also covers `container-type` and
      `content-visibility`, which C.1.1 missed.
    - Both rules are probed in three engines.
    - Stage C to C.1.2 evidence is retained in tracked `-evidence/`
      folders, with a manifest.
    - Format 4.4 is unchanged.

  Reports: `docs/reports/BC-17.7.C-*.txt`, `docs/reports/BC-17.7.C.1-*.txt`,
  `docs/reports/BC-17.7.C.1.1-*.txt`, `docs/reports/BC-17.7.C.1.2-*.txt`.

- **BC-17.25 — carried-forward requirement (from BC-17.7.C.1.2):** the
  C.1 → C.1.1 multi-selection timings were single runs per version and
  size. Measurement counts and stylesheet-write behaviour are proven
  unchanged; timing equivalence is not. Re-measure with repeated runs
  (median and spread per size and version) before any regression or
  equivalence claim. This sits alongside the existing BC-17.25 items:
  measurement consolidation, small- and large-selection latency, and
  parallel Inspector test contention.
  - **Also carried (from BC-17.7.D.1.1):** D.1.1 adds one
    getComputedStyle per selection (the page root, read as an ancestor
    for definiteness) and, at pointer-down on a flex item, the
    real-layout re-verification (resize probe 5 → 7 style reads, 30 → 39
    box reads); release adds 2 box reads. Two alternating before/after
    pairs at 1,000 elements showed a consistent ~6–10% wall-time increase
    (selection +~90 ms, bulk write +~100 ms) with read counts essentially
    flat. Re-measure under BC-17.25 before any optimisation or
    equivalence claim.
  - **Also carried (from BC-17.7.D.1.2):** px resizes now verify at
    release (+2 box reads at release; no read or stylesheet write during
    moves). Three interleaved runs per version (15 resizes each) against
    8051bcd showed pointer-down and release latency within noise; this is
    no equivalence claim for the D.1.1 slowdown above, which stands.
  - **Also carried (from BC-17.7.E.1.1, registered in BC-17.7.E.1.2):** the
    exact conditional cascade costs, on the 1,000-button fixture with four
    overlapping geometry rules each, ~91% more full-compile time (≈235 →
    455 ms), ~25% more import → paint (≈1,192 → 1,487 ms) and ~26% more
    Design CSS (1.30 → 1.63 MB) against 538ade2; switching, selection and
    one-rule elements are unchanged. The earlier items above (C.1.2
    repeated-run requirement, D.1.1 +6–10%, D.1.2 release verification, the
    Stage E 23% → Default asymmetry) stand unchanged.
  - **Also carried (from BC-17.7.E.1.2, E11-QA-03):** per-element correction
    rules grow super-linearly with the number of overlapping
    geometry-authoring conditions (owner decision E12-OD-1 pending): a
    reachable 29-layer checkbox measures 240 rules / 146 KB (realistic) to
    2,201 rules / 1.94 MB (placement fields split one per rule); see the
    E.1.2 Test-and-Performance report. (Terminology, corrected in
    BC-17.7.E.2: the growth is polynomial in the number of layers, of degree
    up to 7, not exponential in it. E12-OD-1 → Option D: see BC-17.7.E.2.
    These measurements stand as the production baseline.)

- **BC-17.7.D — Advanced sizing, logical properties and resize
  integration** (awaiting external QA review; format 4.5, owner-approved):
  - Width and height are independent typed fields: any size unit, the
    width/height keywords, Stretch with its vendor fallbacks, and
    property-specific validation before any mutation. Typed min/max limits
    and typed logical sizes; logical insets in Position. Free-layout
    children stay px (bulk width/height and non-px limits are refused).
  - Width/height ↔ logical conversion, refused wherever the rendering
    would change.
  - Canvas resize (OD-4 Option A): each moved axis writes its winning
    field (the logical size where it applies) in the authored unit, using
    one measurement pass at pointer-down. A keyword or Auto becomes px,
    with a note. Measured min/max limits apply, a
    corner keeps the aspect lock, and an end-anchored axis (RTL, centred)
    writes no shift. Cancel and Undo are exact; Free layout is unchanged.
  - OD-C1-1 Option B implemented: the `min()` grid breadth (schema, track
    editor, compiler); a newly applied Auto-fill cards preset writes
    `repeat(auto-fill, minmax(min(160px, 100%), 1fr))`. Format 4.5
    (OD-D-1) with a forged-file refusal and a frozen fixture.
  - §6: percentage gaps follow the writing mode (column gap: the inline
    size; row gap: block axis, compared by identity only); identical
    records whose values can't be compared no longer fan out to one
    shared editor; Unknown says whether a value was unreadable or not
    comparable.
  - OD-C12-1 Option A recorded (documentation only).
  Reports: `docs/reports/BC-17.7.D-*.txt`; evidence
  `docs/reports/BC-17.7.D-evidence/`.
  - **BC-17.7.D.1 corrections** (awaiting external QA review; format 4.5
    unchanged). These supersede Stage D decisions D3 and D10 and its
    unapproved relative-unit px fallback:
    - Multi-selection Width/Height, min/max limits and logical sizes
      compare effective values. Identical percentages in different
      parents read Mixed; equal renders in different units read Shared;
      an unreadable or incomparable value reads Unknown, with its reason.
      Authored values stay editable and are never converted.
    - Any Unknown, whether unreadable or not comparable, blocks the
      identical-records shared editor (Layout, Flex item, Grid item and
      Size).
    - Canvas resize refuses a relative unit whose reference isn't
      definite, is zero or doesn't respond linearly. The refusal happens
      at pointer-down with guidance, and nothing is written, including
      on corners. The probe verifies its linear model across the gesture
      range, suppresses transitions and restores inline styles exactly.
    - A percentage column gap beside an equal px gap reads Unknown;
      shrink-to-fit containers lay them out differently in all three
      engines.
    - Electron format 4.5 cases were run, and the frozen-fixture exports
      were compared with 22bc826 (only the approved B2-OD-2 activation of
      4.3 typed sizes differs).
  Reports: `docs/reports/BC-17.7.D.1-*.txt`; evidence
  `docs/reports/BC-17.7.D.1-evidence/`. Committed as de422fb.
  - **BC-17.7.D.1.1 final sizing and resize corrections** (awaiting
    external QA review; format 4.5 unchanged):
    - Percentage min/max limits and percentage column gaps compare as px
      only where the reference size is definite (otherwise Unknown);
      the automatic minimum follows the formatting context (scroll
      containers, Flex main/cross axis, Grid, aspect-ratio); an
      unrendered element never reports an overridden limit.
    - Multi-selection aspect-ratio editing (BC-10 / O11): effective
      comparison, Shared / Mixed / Unknown, presets, Custom and Reset,
      one atomic validated command and one Undo step.
    - Canvas resize verifies its model up to the farthest reachable
      size, re-verifies flex items under their real grow/shrink
      (a relative unit the flex layout overrides is refused at
      pointer-down), and re-measures every relative-unit commit at
      release, undoing the whole gesture if it doesn't render. px axes
      are never refused (superseded by D.1.2, owner decision D11-OI-1).
    - Stage D and D.1 reports corrected from recovered execution records.
  Reports: `docs/reports/BC-17.7.D.1.1-*.txt`; evidence
  `docs/reports/BC-17.7.D.1.1-evidence/`. Committed as 8051bcd.
  - **BC-17.7.D.1.2 final resize integrity and sizing verification**
    (awaiting external QA review; format 4.5 unchanged):
    - Owner decision D11-OI-1 (Option B): px resizes in Flow, Flexbox and
      Grid are verified at release too; one the layout overrides is
      cancelled as a whole with guidance (grow/shrink/basis never
      changed; the D.1.1 px note is removed).
    - Corner and aspect-locked gestures verify width and height applied
      together (combined geometry); legitimate clamps commit.
    - The automatic minimum is checked case by case against Chromium,
      Firefox and WebKit (positioned and flex cross-axis boxes with an
      aspect ratio are content-based; a computed "0px" may be automatic).
    - Aspect-ratio comparison documented exactly (1e-6 rounding; the
      D.1.1 "1.7778/1" claim corrected).
    - Resize performance unchanged against 8051bcd; the BC-17.25
      carry-over (including the D.1.1 slowdown note) stands.
  Reports: `docs/reports/BC-17.7.D.1.2-*.txt`; evidence
  `docs/reports/BC-17.7.D.1.2-evidence/` (manifest, capability matrix and
  owner-decision snapshots).

- **BC-17.7.E — Conditional sizing and layout** (committed 8cb7028;
  external QA findings corrected in BC-17.7.E.1; format 4.5 unchanged):
  - States (individual, compound, ancestor) author width/height, aspect
    ratio, size limits, logical sizes, Flex/Grid container settings and
    Flex/Grid item settings with the Default controls. They are stored as
    partial records and completed from Default. Display, layout mode,
    direction, writing mode, counters and scroll stay Default-only.
    ::before/::after take their own width/height/aspect ratio.
  - E-R1: element-property writes in a state (flow offset, aspect lock,
    layout mode, …) are refused instead of reaching Default. E-R2: section
    and field resets in a state clear only the state's own fields. E-R3:
    the activated groups are no longer "awaiting-stage".
  - OD-1 Option C: no canvas resize in a non-default condition (handles
    hidden, hint shown, every entry point guarded); moves stay allowed;
    Default resize is unchanged.
  - Inapplicable state data (Flex item under a Block parent, Free
    children/hosts) is kept, explained and reactivates. B2-OD-2: stored
    typed rule limits and logical sizes now render.
  - Design (forced) = Preview (real) = Export verified on rendered
    geometry in Chromium, Firefox and WebKit.
  - BC-17.25 carry-over: at a 1,000-element selection, switching to a
    state is 17% faster than f9a3a6c but switching back to Default is 23%
    slower (round trip about equal; single element unchanged). Two O(n²)
    selection selectors were fixed in E. Pre-existing costs were observed
    and left alone: Outline's per-id array lookup, and a canvas hover
    change re-rendering the whole document tree.
  Reports: `docs/reports/BC-17.7.E-*.txt`; evidence
  `docs/reports/BC-17.7.E-evidence/`.
- **BC-17.7.E.1 — Conditional sizing and layout corrections** (external QA
  findings corrected in BC-17.7.E.1.1; format 4.5 unchanged):
  - E-OD-1 Option A (owner-approved): a Free container's own width, height and
    aspect ratio stay Default-only in a state (formalises E-D2).
  - Overlapping conditions compose like the merged element (pairwise correction
    rules; Default-equal values still count); logical sizes keep their Default
    precedence over physical ones.
  - The CSS clipboard keeps authored values equal to Default (E-D6 superseded).
  - A parent's conditional Grid item alignment reaches the child's fill in
    Design, Preview and Export; placement is never clamped.
  - Inspector sizing annotations follow the active condition.
  - Grid placement is owned per axis (column / row), with named areas owning all
    four edges.
  - A plain press no longer drops forced state geometry (selection stays put);
    the simulation suspends when a gesture starts.
  - Performance vs Stage E: switches and selection unchanged; 1,000-element Width
    write/Undo +2–4% (overlapping ranges). The BC-17.25 23% → Default note stands.
  Reports: `docs/reports/BC-17.7.E.1-*.txt`; evidence
  `docs/reports/BC-17.7.E.1-evidence/`.
- **BC-17.7.E.1.1 — Conditional cascade and placement corrections** (awaiting
  external QA review; format 4.5 unchanged; no owner decision requested):
  - Overlapping conditions are exact for any number of simultaneous conditions
    (own, compound, ancestor, parent Grid): per-property dependency ownership with
    exclusive gates, printed in a last "resolution" bucket; supersedes E.1's
    pairwise corrections. Legacy limit-only rules alone keep their legacy print.
  - Grid placement composes field by field (start, span, end line; area vs lines
    exclusive over the whole placement; never clamped), shared by store,
    compiler and Inspector; supersedes policy P.
  - A state can Inherit ("Reset placement"), use a Named area, or place by Lines
    ("None (lines)" now overrides an inherited area).
  - Inactive rules never print, never align a parent's grid items, and are never
    effective in the Inspector; the item invalidation key follows the parent's
    activity.
  - Multi-selection state edits carry only the touched fields; default-equal
    touched writes are kept; pasting lines over a state's area replaces it.
  - Performance vs E.1 (538ade2): switching, selection and incremental compile
    unchanged; one-rule elements identical; a 1,000-element stress fixture with
    four overlapping geometry rules each compiles ~1.9× slower in full (≈235 →
    455 ms, +1 rule and ~26% CSS per element), import → paint +~265 ms. The
    BC-17.25 to-Default/to-state asymmetry is unchanged.
  Reports: `docs/reports/BC-17.7.E.1.1-*.txt`; evidence
  `docs/reports/BC-17.7.E.1.1-evidence/`.
- **BC-17.7.E.1.2 — Conditional cascade final corrections** (committed
  0a5de26; owner decision E12-OD-1 → Option D, investigated in BC-17.7.E.2;
  format 4.5 unchanged):
  - E11-OD-1 Option B (owner-approved): legacy limit-only / logical-only state
    rules render the merged element (a state max limit composes with the Flow
    containment; a state None clears a Default max); E-D4 / E11-D4 superseded.
    One frozen export changes as authorized (project-4.2-flow-sizes).
  - The line clamp keeps clipping under conditional sizes and corrections
    (supersedes E11-D6); overflow composes per axis across Default and states,
    and the resolver treats each overflow axis separately.
  - Very large exports no longer overflow the call stack.
  - Scalability: exact resolution measured on a reachable stress fixture;
    super-linear growth demonstrated (E12-OD-1: bound, guard, keep or
    re-architect).
  Reports: `docs/reports/BC-17.7.E.1.2-*.txt`; evidence
  `docs/reports/BC-17.7.E.1.2-evidence/`.
- **BC-17.7.E.2 — Scalable conditional cascade architecture feasibility**
  (prototype and browser experiments only; production compiler, schemas,
  migrations and Inspector unchanged; format 4.5; awaiting external
  architecture QA and explicit implementation authorisation; no Stage F):
  - Custom-property composition (CPC): each condition layer declares the
    geometry fields it authors as custom properties in its own rule, the
    native cascade picks each field's highest active author, and one derived
    declaration per contested property — tabulated from the production
    recipe — composes the final value. Only contested properties change;
    every other element compiles byte-identically (13 frozen fixtures).
  - Every mandatory contract holds in the simulator (22 exhaustive cases,
    1,372-config clamp sweep) and in Chromium, Firefox and WebKit (Design
    forced states, Preview and Export native states), except where production
    itself departs from the merged element (PD-1, known-issues).
  - Output is linear in the number of layers (stress element 146 KB → ~4 KB;
    pathological 1.94 MB → ~5 KB); 100-copy stress document full compile
    ~5.1 s → ~0.21 s. Not uniformly better: the 1,000-button four-rule
    fixture's exported CSS is ~27% larger and Chromium's sheet flush ~48%
    slower there (prototype-only static-page timings).
  - Open owner decisions E2-OD-1…4 (PD-1 semantics, external CSS beneath a
    contested property, export readability, implementation authorisation).
  Reports: `docs/reports/BC-17.7.E.2-*.txt`; evidence
  `docs/reports/BC-17.7.E.2-evidence/`.

Defects found during checkpoints but out of their scope are tracked in
[known-issues.md](./known-issues.md).

This file should be updated as milestones complete or scope is approved —
not used to pre-commit to unapproved implementation details.
