# Export Engine (HTML/CSS)

Layoutry's Export Engine turns the authored document into source code. It
reads the typed document model, never the rendered DOM. EXPORT-1.2 delivered
the foundation: a pure HTML/CSS exporter and a target-independent
intermediate representation (IR). EXPORT-1.3 added the
[interaction runtime](#interaction-runtime-export-13), so interactive
components work in the exported page. EXPORT-1.4 put it in front of users:
File › Export Code…, downloads and native desktop saving
([export-ui.md](./export-ui.md)). Tailwind, React and Vue will become
printers over that same IR. The decisions behind this design are in
[ADR-0008](../decisions/ADR-0008-export-shared-styling-and-ir.md) and
[ADR-0009](../decisions/ADR-0009-export-interaction-runtime.md).

**Visual fidelity is the primary acceptance criterion.** An exported page
must look like the page the user built on the Canvas, in Preview.

## Pipeline

```text
EditorElementNode (authored document)
  └─ buildExportDocument()          src/features/export/utils/buildExportDocument.ts
       limits → schema → traversal → shared style recipes → validation
       = ExportDocument (IR)         src/features/export/types/exportIr.ts
  ├─ printExportStylesheet()        base reset + page + defaults + element rules
  └─ printExportHtml()              HTML5 document, embedded or linked CSS
= exportHtmlCss(document, { mode }) → { ok, files, diagnostics }
```

Everything here is pure and deterministic. There is no DOM, no React
runtime, no filesystem, no store, no Electron and no account or billing
state. The public API is `src/features/export/index.ts`:

```ts
exportHtmlCss(document, { mode: "standalone" | "separate", title?, lang? })
// → { ok: boolean, files: { path, content, mediaType }[], diagnostics }
buildExportDocument(document) // → { ok: true, document: ExportDocument } | { ok: false, diagnostics }
```

| Page                       | standalone                                         | separate                                                |
| -------------------------- | -------------------------------------------------- | ------------------------------------------------------- |
| Static (no interactions)   | `index.html` (CSS in `<style>`), no script         | `index.html` + `styles.css`, no script                  |
| Interactive                | `index.html` (CSS in `<style>`, runtime in `<script>`) | `index.html` + `styles.css` + `script.js`           |

All paths are relative, and nothing is loaded from a CDN. Both modes print
the same IR, the very same stylesheet text and the very same runtime, so
they render and behave identically. Tests check this byte for byte and in
a browser.

## Shared styling — one set of design rules

The Canvas and the export compose a node's appearance from the same code.
It lives in the canvas feature and is exposed through
`src/features/canvas/index.ts`, which re-exports only pure modules (never
React components).

| Module | What it owns |
| --- | --- |
| `canvas/utils/resolve*Style.ts` (pre-existing) | One CSS section each: node → style object. |
| `canvas/utils/elementStyleRecipes.ts` | For each element family: which resolvers apply, in which order, and which default presentations the node gets. Previously this was inlined in each element component. |
| `canvas/utils/documentDefaultStyles.ts` | Every default presentation the Canvas applies (heading size, button look, legacy padding, page surface, …). Each entry holds the Tailwind `classes` the Canvas renders **and** the exact CSS `declarations` export emits. |

Canvas element components now call the recipes:

- `style={recipe.style}`
- `className={cn(documentDefaultClasses(recipe.defaults), <editor-only state>, node.className)}`

The Canvas output is unchanged. The full existing suite passed after the
refactor.

Two guards keep the two sides from drifting:

- `documentDefaultStyles.test.ts` compiles every entry's `classes` with the
  repo's own Tailwind and checks that the result equals its `declarations`,
  after Tailwind's own cascade order.
- `canvasExportParity.test.tsx` renders the real Canvas components in Preview.
  For every node of every fixture, and all 81 catalog entries, it asserts
  that the export has the same tag, inline style, default classes,
  attributes and text.

Editor-only state stays in the components and is never exported. That
covers drag opacity, editing outlines and cursors, `readonly` guards,
`data-node-*` attributes, event handlers, media interaction shields, the
empty-image placeholder icon, and SVG's drag-to-draw `user-select: none`.

## The IR

`ExportDocument` is in `src/features/export/types/exportIr.ts`:

- `root: ExportElement` — the page root.
- `ExportElement` has these fields:
  - `tag`;
  - `sourceNodeId`;
  - a stable `styleKey` (`node-<n>` in document order, `node-<n>-media`,
    `node-<n>-shape-<i>`);
  - `defaultStyles` (ids into the shared table);
  - `declarations` (ordered, validated CSS);
  - `attributes` (validated, unescaped; `true` = boolean attribute);
  - `authoredClassNames`;
  - `children`.
- `ExportText` holds raw text. Printers escape it for their own syntax.
- `interactions` — authored click bindings, kept for the EXPORT-1.3 runtime.
- `assets` — every URL the page loads, classified as remote, relative, data
  or packaged.
- `assetFiles` — the image files a "separate" export ships in `assets/`
  (BC-07.3, below); empty otherwise.
- `diagnostics`.

### Packaged images (BC-07.3)

`buildExportDocument(document, limits, { packageImages })` turns embedded
images into files. `exportHtmlCss` enables it for **separate files only**: a
single HTML file must stay complete, so it keeps every image embedded.

- **Eligible:** an image-context source (`<img src>`, `<video poster>`, CSS
  `background-image`) that is a base64 `data:` URL declaring PNG, JPEG, GIF
  or WebP (plus the aliases `image/jpg`, `image/pjpeg`, `image/apng`). SVG,
  AVIF, BMP and non-base64 data URLs are exported as before.
- **Validation** (`utils/packageEmbeddedImages.ts`):
  - strict base64 (alphabet, padding, length);
  - decoded size bounded before decoding (16 MiB);
  - then `sniffRasterImage` (`src/lib`, shared with uploads): signature,
    header structure and completeness. The bytes decide the format and the
    extension; a declared type that disagrees is an info diagnostic
    (`embedded-image-type-mismatch`).
- **Failure is never silent (BC-07.4).** A source that declares a supported
  type but fails validation is `embedded-image-invalid`:
  - Separate files: an **error**, so the export is refused and the element
    is named. A "portable" site never ships a broken image or a misleading
    file.
  - Single HTML file: a **warning** that it will show as a broken image. The
    source is exported exactly as authored, as before BC-07; an image source
    can't run script.
  - Types it doesn't package (SVG, AVIF, BMP, non-base64) stay embedded in
    both modes, as before. They are inert in every image context (`<img>`,
    `poster`, `background-image`); scripts in an SVG image never run. A
    `data:text/html` source is still dropped by the URL policy.
- **Deduplication** is by the exact decoded bytes: identical images are one
  file however often, and however spelled, they appear. Each distinct URL
  is decoded once.
- **Names** are the engine's, never the user's:
  `assets/image-001.png`, `image-002.jpg`, … numbered in document order, so
  the same document always gives the same names and bytes.
- **Rewriting** happens in the IR: the packaged path replaces the URL
  before printing, so attribute and CSS escaping are the printers' normal
  ones. The authored document is never changed.

The IR describes the authored design only. It contains no class names, no
escaping and no file layout. That makes it the input for every future
printer: a Tailwind printer maps `declarations` to utilities, React maps
`attributes` to props, and Vue maps the tree to a template.

## HTML generation rules

- The document is `<!DOCTYPE html>`, `<html lang>`, UTF-8 charset, a
  viewport meta and `<title>`. The page root is the body's only child. No
  script is ever emitted.
- Elements use their real tags: semantic sectioning, `h1`–`h6`, lists,
  tables, forms, media, `svg`, `dialog`, `hr` and `progress`. A legacy
  `body` node and the virtual `page` root become `<div>`s. A tag with no
  Canvas renderer (`blockquote`) becomes an unstyled `<div>` around its
  children, matching the Canvas `FallbackElement`, and is diagnosed.
- Image, video, audio and iframe keep the Canvas structure: an outer layout
  frame `<div>` around the genuine media element. The authored id and class
  go on the inner element.
- A Video Embed (an iframe marked by `controls`, see
  `features/editor/types/videoEmbed.ts`) exports its provider player
  (BC-08.3), configured by `resolveVideoEmbedPlayerConfig`
  (`src/lib/videoEmbed/`), the same function Preview uses: the unchanged
  BC-02.3 sandbox, `allow="fullscreen"` for fullscreen-capable providers,
  `referrerpolicy="strict-origin-when-cross-origin"`, `loading="lazy"`,
  `src` = the player without autoplay, and `data-ly-video-src` = the
  authored player. The interaction runtime (included whenever a player is
  present) removes a player while it is hidden, not rendered, or computed
  `visibility: hidden`/`collapse` (Preview's rule, BC-08.5) and mounts
  a fresh one when shown, from `data-ly-video-src` unless the viewer
  prefers reduced motion. A missing or invalid source exports the empty
  frame with `video-embed-invalid`; any player adds the one-per-page info
  `video-embed-needs-website`. A Vimeo player also gets `encrypted-media`
  (BC-08.3.1, approved for validated Vimeo players only). Generic Embed
  markup is unchanged; when the runtime is present it applies the same
  remove-while-hidden / fresh-when-shown rule to generic iframes, and never
  touches a frame that stays shown.
- Attribute order is fixed: `id`, `class`, then the element's own
  attributes in recipe order. Boolean attributes print bare (`checked`,
  `controls`, `open`, `hidden`). Void elements have no end tag. SVG
  children self-close.
- Text and attribute values are escaped (`& < > " '`). A `<textarea>`
  value that starts with a newline gets the extra newline the HTML parser
  strips.
- **Whitespace:** React renders no whitespace between elements, and a
  space between inline-level siblings (links, buttons, inputs) would shift
  them. Children are therefore printed on their own indented lines only
  where whitespace provably cannot render:
  - a flex or grid container (judged by its final `display`);
  - table structure, `select` and `svg`.
  Everywhere else children are printed back to back.
- **Preview semantics:**
  - authored transitions are emitted;
  - `autoplay` is emitted as authored;
  - a node authored hidden in Preview gets `hidden`;
  - a dialog that starts closed has no `open`, and one that starts open
    gets `open` (non-modal, until the EXPORT-1.3 runtime).

## CSS generation rules

The stylesheet is printed in cascade order:

1. A base reset: a curated subset of Tailwind v4.3.2 Preflight, with MIT
   attribution, covering the rules that affect elements the editor can
   produce. Then the editor root's font smoothing on `html`.
2. `body` takes the shared `page-surface` default: white background, the
   Tailwind sans stack, zinc-950 text, `color-scheme: light`.
3. `.ly-<default>` rules for the default presentations the page uses, in
   shared table order (plus the legacy body's `@media` rule and the
   dialog `::backdrop`).
4. `.ly-node-<n>` rules, one per element with authored styles, in
   document order.

Every generated selector is a single class, so source order alone decides
the cascade. Defaults precede authored rules, exactly as the Canvas's inline
styles beat its default classes. Values come from the recipes through
React's own rules (`serializeStyleObject`): `px` for non-zero numbers
except React's unitless list, and key order kept so shorthand/longhand
overrides resolve identically. Nothing is rounded. Colors keep their
authored notation, and theme colors use Tailwind's exact `oklch()` values.

**Typography inheritance and line clamping (BC-17.7.B, B.1).** These come
from the one shared compiler, so Design, Preview and Export agree:

- *Container inheritance bridge (OD-3).* A container, list or dialog that
  sets colour, font family, font style, letter or word spacing, text
  transform, alignment or line height prints one rule for its
  descendants, `:where(.<container> *):not(.ly-bridge-none) { … inherit }`.
  It ranks above built-in default presentations and below anything a
  descendant sets itself. A state rule on the container prints the same
  rule under that state. The `.ly-bridge-none` class is never assigned;
  it only gives the rule its (0,1,0) specificity.
- *Form controls are bridged (B-OD-1, Option B).* Buttons, inputs,
  selects, textareas and options inside a container take its bridged
  typography. A control's own typography still wins. No background is
  compensated, so a light container colour on a light control is the
  author's choice.
- *Font size and weight are never bridged (B-OD-2, Option A).* A
  container's own font size and weight print on the container. Plain CSS
  inheritance then carries them. Headings and paragraphs keep their
  built-in sizes. `em` and `%` sizes resolve against the container (nested
  containers compound) and `rem` doesn't. Elements with no built-in weight
  inherit the container's weight. This is verified in Chromium, Firefox
  and WebKit.
- *Line clamp (B-QA-02).* The `-webkit-line-clamp` sequence (display
  `-webkit-box`, vertical orientation, the clamp, and `overflow: hidden`
  unless the same source sets an overflow) is printed **last** in its
  rule, after that source's own block display. It applies only where its
  source renders block, and never on list items, inline text, controls or
  containers. Some other rule of the element may set a non-block display
  that wins while both match: a higher-ranked rule, or a lower-ranked one
  when the clamp's source sets no display. In that case the clamp is its
  own rule. That rule's selector adds one zero-specificity
  `:where(:not(<that rule's state>))` per such rule, so the selector size
  is bounded by the element's own rules. While that rule matches, its
  display renders and no clamp declaration remains. When it stops
  matching, the clamp applies again.

**Class names.** Everything generated uses the reserved `ly-` prefix.
Authored classes using it are dropped with a diagnostic. Numbers come from
document order, never from random editor ids, so identical documents give
identical names.

## Defaults and reset policy (what is exported)

What the Canvas shows **on the authored page** is exported, including its
defaults:

- the Preflight baseline;
- each element's default look (every heading is `text-3xl` semibold, the
  button is a dark pill, links are blue and underlined, form controls,
  tables);
- the legacy fallbacks for unset fields (container `p-8`, flex column with
  `gap-4`, faint `zinc-100` border, `rounded-lg`, media placeholder frame
  and dashed border);
- the page surface.

What frames the page **inside the editor** is not exported:

- the sheet's `max-width: 1440px`, `min-height`, border, shadow and rounded
  corners;
- the workspace and its padding;
- zoom, selection, hover and resize overlays;
- snap guides, the media shields and the empty-image placeholder icon.

The exported page is fluid. It is as wide as the browser and is never
pinned to the editor's presentation width.

## Security policy

Project files are untrusted. Export applies the project's own boundaries
first: element and depth limits (scanned iteratively), then the strict
editor schema. Either failure refuses the export with no files. After that:

- **URLs**, by context (`exportUrlPolicy.ts`). Scheme detection mirrors
  the browser URL parser: tabs and newlines are stripped anywhere, and
  C0/space are trimmed.
  - Links allow `http`, `https`, `mailto`, `tel`, fragments and relative paths.
  - Images allow `http`, `https`, relative paths and `data:image/*`.
  - Media allow `http`, `https`, relative paths and `data:video|audio/*`.
  - Iframes allow `http`, `https` and relative paths only.
  - `javascript:`, `vbscript:`, `data:text/html` and the rest are refused.
    A link falls back to the Canvas's own `#`; media lose the attribute.
  - `blob:` and `file:` are refused as non-portable.
- **CSS values** (`validateExportCssValue.ts`). Every value must be free of
  `; { } < > \ ! @`, comments and control characters, and its parentheses
  and quotes must be balanced. Color properties must be a real color
  syntax (hex, functional notation including `oklch`/`color-mix`, named
  colors). `font-family` must be a valid family list. Background-image
  URLs are re-checked and re-serialized with CSS string escaping (`<`
  becomes `\3c `). An invalid value is dropped, which is also what the
  browser does with it on the Canvas. The embedded stylesheet is
  re-checked for `</style` before printing.
- **Markup.** Attribute names are generated, but are still checked: no
  `on*` handlers, a strict name syntax, and `data-*`/`aria-*` allowed.
  Authored ids with whitespace are dropped. Duplicate ids are kept with a
  warning. SVG paint must be `none` or a valid color.
- **Authored accessibility fields (BC-09.2, format 3).** `ariaLabel`,
  `ariaCurrent` and `disabled` are exported by the same
  `resolveAccessibilityAttributes` (`editor/rules/accessibilityAttributes.ts`)
  that the Preview uses, so both write the same attributes. A link that is
  disabled or the current page (`aria-current="page"`) is exported with
  no `href` at all, so it can't navigate even without JavaScript; a
  disabled link also gets `role="link" aria-disabled="true"`, a disabled
  button the native `disabled`. Values are escaped by the printer like
  any attribute. None of this needs a script: a Pagination exports as
  plain HTML.
- **Disabled controls are never triggers (BC-09.2.1).** A node with
  `disabled` runs no click interaction anywhere. The one rule,
  `canActivateInteractions`, is read by Preview's executor, its trigger
  ARIA and its outside-click dismissal, and by `buildExportBehaviors`,
  which leaves such a node out of the trigger list (an info diagnostic,
  `disabled-trigger`). So the exported runtime never sees it: no
  `data-ly-on-click`, `aria-controls` or `aria-expanded`, whatever
  activates it (mouse, Enter, a script's `click()`).
  BC-09.3 extends the rule to a marked Pagination's current page and its
  ellipsis (never to `aria-current` elsewhere, e.g. a Navbar's active link).

## Diagnostics

`{ code, severity, nodeId?, property?, message }`. The severities are:

- `error` — export refused, `files: []`. Causes: an invalid document, over
  the limits, or an unsafe attribute name.
- `warning` — something authored was dropped or replaced, or cannot behave
  fully. Examples: `unsafe-url`, `invalid-color`, `missing-media-source`,
  `ignored-children`, `unsupported-trigger` (bindings on the page root,
  which Preview never runs), `non-operable-trigger` (a click trigger that
  isn't a button, link or form control, so keyboards can't reach it).
- `info` — the output is complete but worth knowing about. Examples:
  `relative-url` (the file must ship next to the page) and
  `control-characters-removed`.

## Visual parity testing

Visual and behavioral parity are tested at four levels:

1. **Translation**
   (`canvas/utils/documentDefaultStyles.test.ts`): each default's
   declarations equal its compiled Tailwind classes.
2. **Structure and style, jsdom**
   (`export/utils/canvasExportParity.test.tsx`): real Canvas components in
   Preview, compared node by node with the IR through the same CSSOM.
3. **Rendering, Chromium** (`e2e/export-visual-parity.spec.ts`). Each
   fixture in `test/fixtures/export/` is imported into the real editor
   through the project import, and Preview is entered. Then:
   - the page sheet is pinned to a whole-pixel 800 px width (presentation
     width only);
   - the document surface is screenshotted;
   - both export modes are rendered in a clean page at 800 px, with the
     same browser and device scale factor, offline assets only;
   - pixels are compared, along with 89 computed properties and the
     bounding rectangle per element, and the inherited page-root style.
   Colors are compared as painted RGBA, because the app's CSS build
   rewrites theme `oklch()` colors as equivalent `lab()` values.

   Results, screenshots and diff images are written to
   `test-results/export-parity/`. The thresholds are:
   - zero computed-style or geometry differences;
   - identical screenshot size;
   - at least 99% of pixels within 8/255 per channel.

   99% is a quality floor: every remaining difference was inspected.
4. **Behavior, Chromium** (`e2e/export-interactions.spec.ts`, EXPORT-1.3).
   - **Scenario:** one page holding every interactive component
     (`test/fixtures/export/exportInteractionDocument.ts`, with two of
     each, a dropdown inside a modal and a popover in a container) runs
     the same 31-step scenario of real clicks and key presses in the
     editor's Preview and in both export modes.
   - **After every step:** the visibility of every target and the focused
     node must match.
   - **Visual states:** in-flow states compare the whole page as above.
     Modal, drawer and toast compare the floating element itself (pixels
     and computed styles, with rects relative to the element) plus its
     anchoring in its window (centered, right edge, or bottom-right
     offsets).
   - **Same viewport:** the export page gets the editor window's height,
     and the editor's side panels and status bar are hidden first, so they
     don't paint over fixed content.
   - **Other checks in the spec:** offline `file://` use, keyboard and
     ARIA, axe, and runtime performance.

## Interaction runtime (EXPORT-1.3)

The editor has exactly one interaction model, and every interactive
component is built from it. A node carries click bindings that **show**,
**hide** or **toggle** another node, and a node may start hidden in
Preview. Dropdown, Popover, Collapsible, Tabs, Modal, Drawer, Manual Toast
and Dismissible Alert are only compositions of those bindings
(`editor/factories/*Compositions.ts`). The export therefore reproduces the
**Preview executor itself**, not nine component behaviors. Nothing is
inferred from component names, so a user-authored binding works exactly
like a catalog one.

**Pipeline.** `buildExportBehaviors` (inside `buildExportDocument`) turns
the bindings into behavior descriptors on `ExportDocument.behaviors`
(`types/exportBehavior.ts`):

- **Targets** are every node a binding points at, plus every dialog that
  is open at load. Each gets a generated integer token, its kind
  (element or dialog), its initial visibility, and an id assistive
  technology can reference.
- **Triggers** hold their actions in authored order. They also record the
  targets they make dismissible (toggled and initially hidden), the target
  `aria-expanded` mirrors, and whether they open a dialog.
- **`nodesInsideTriggers`** marks click boundaries (see the rules below).

The HTML printer writes these as data attributes (`data-ly-target`,
`data-ly-on-click`, `data-ly-dismiss`, `data-ly-expands`, `data-ly-node`).
A **constant** runtime (`utils/exportInteractionRuntime.ts`, 3.6 KB, 1.1 KB
gzipped) reads them. Descriptors hold no code and no authored strings, so a
React or Vue printer can turn them into component state instead.

**Rules reproduced from Preview**:

| Rule | Source |
| --- | --- |
| A target starts hidden when authored hidden (`hidden` in the static HTML, so there is no flash). show/hide/toggle change it, applied in authored order. | `executeInteractionsForNode` |
| A click first hides every shown dismissible target it landed outside of (outside both the trigger and the target). Then it runs the actions of the **nearest** node only: a click on a node nested inside a trigger doesn't fire that trigger. | `CanvasInteractionBoundary`, `dismissibleTargets.ts` |
| Escape hides the **first** shown dismissible target in document order. | `CanvasInteractionBoundary` |
| A dialog target opens with `showModal()`. Its backdrop click and native Escape close it, and its Escape never reaches the page. A dialog open at load is re-opened modally. | `DialogElement` |

**Accessibility.** These are derived only from what the bindings really do:

- `aria-controls` on every trigger.
- `aria-expanded` (kept in sync) on button and link triggers that toggle,
  which is the disclosure pattern used by Dropdown, Popover and
  Collapsible.
- `aria-haspopup="dialog"` on dialog openers.
- Native dialog focus: focus moves into the modal and returns to the
  opener on close.
- After Escape dismissal, focus returns to the trigger when it was inside
  the dismissed target.
- Triggers are native buttons, so Enter and Space work.
- No roles are invented. Basic Tabs gets no `tab`/`tablist` roles, because
  the editor has no tab keyboard model; Manual Toast gets no live region,
  because the editor defines none.

**Security.** The runtime is a fixed string with no `eval`, `Function`,
`innerHTML` or timers, checked by a test. It is the same in every export.
Document data reaches it only as generated digits and the three action
keywords, and malformed tokens are ignored. Authored ids are used only for
`aria-controls`, and only when they are valid and unique. Generated ids use
the reserved `ly-` prefix, which authored ids may no longer use. The
embedded script is refused if it contains `</script` or `<!--`.

**CSP.** The separate mode (`script.js` from the same origin) works under
`script-src 'self'`. Standalone uses one inline script, which needs
`'unsafe-inline'` or the script's hash.

**Offline.** No network, Node.js, Electron or preload API is involved. Both
modes are tested from `file://` with all network requests blocked.

**Browsers.** The runtime uses `<dialog>.showModal()` (Chromium 37+, Firefox
98+, Safari 15.4+), `Element.closest` and the `hidden` attribute. It does
not use the Popover API: popovers in the editor are ordinary in-flow
panels, and the native top-layer popover would change their layout.

## Known limitations

- **Hidden versus removed:** Preview unmounts a hidden node, while export
  sets `hidden`. They look and lay out the same. One difference remains:
  the Canvas's re-mount resets unsaved form input inside a re-shown panel,
  and export keeps it.
- **Links inside interactive components** navigate in the exported page
  (for example, `href="#"` scrolls to the top). The Canvas suppresses all
  link navigation while editing.
- **Focus when a control hides its own container** (Dismiss, toast Close)
  falls back to the page, as on the Canvas. No focus target is invented.
- **Fixed-position content on the Canvas** (a toast) can be painted under
  the editor's own panels near the window edge. That is an editor
  presentation limit; the export shows it as authored.
- **No responsive rules exist** in the document model, so none are
  exported. The only media query is the legacy body's `sm:` padding,
  reproduced as-is.
- **Viewport-relative positioning:** `vw`/`vh` and `position: fixed`
  resolve against the browser window on both sides. Inside the editor
  that window is not the page sheet, so these can differ from the Canvas
  by design.
- **Fonts:** authored `font-family` names are not loaded. Both the Canvas
  and the export fall back to installed fonts.
- **Image `alt`** reproduces the Canvas, which uses the element's display
  name. A dedicated `alt` field needs a schema change.
- **Canvas-only React artifacts** that are not reproduced:
  - `value=""` on a checkbox or radio with no authored value (export keeps
    the browser's standard `on`);
  - `muted` set as a DOM property rather than an attribute (export writes
    the attribute).
- **Authored classes** are copied verbatim. On the Canvas, `tailwind-merge`
  can let an authored class that matches a Tailwind utility override a
  default. Export never does this.
- **Large exports** (20,000 elements) take about 0.3–0.5 s and produce
  about 3.5 MB of output on the main thread. EXPORT-1.4 measured this in
  the export dialog and kept it there (see
  [export-ui.md](./export-ui.md#performance)).

## Future integration points

- **Tailwind (EXPORT-1.5):**
  - map `ExportElement.declarations` to utilities;
  - use `defaultStyles` directly, since their `classes` already exist.
- **React / Vue:** print the same tree, and `attributes` as props or
  template attributes. `behaviors` maps directly to component state:
  - one visibility flag per target token;
  - click handlers from `triggers[].actions`;
  - outside-click and Escape effects from `dismissibleTargetTokens`;
  - a `ref` with `showModal()` for dialog targets.
  The same rules apply as in the HTML runtime.
- **Export UI and delivery (done, EXPORT-1.4):** the dialog calls
  `exportHtmlCss`; the result's `assets` (every referenced URL, by kind)
  tells the UI what stays on the internet. Entitlement checks sit at the UI
  action, never inside the generator. See [export-ui.md](./export-ui.md).
