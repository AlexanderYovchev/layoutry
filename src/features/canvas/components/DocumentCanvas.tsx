"use client";

import { CanvasInteractionBoundary } from "@/features/canvas/components/CanvasInteractionBoundary";
import { useDocumentStyleSheet } from "@/features/canvas/hooks/useDocumentStyleSheet";
import { ForcedStateSimulation } from "@/features/canvas/hooks/useForcedStateSimulation";
import { useRef } from "react";
import { documentDefaultClasses } from "@/features/canvas/utils/documentDefaultStyles";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";

/**
 * The page sheet: a fixed-identity "desktop page" artboard rendered from
 * the editor's document model. Width is capped at 1440px but yields to
 * the available workspace width so the canvas never forces horizontal
 * scrolling; height grows with content and the Workspace region (which
 * owns overflow) scrolls it.
 *
 * `data-document-surface` marks the boundary between editor chrome and
 * the user's document (UI-1.4.1): Tailwind's `dark:` variant never
 * applies on or inside it (see globals.css), and the sheet sets the
 * document's own theme-independent baseline — white background, the
 * default sans stack, zinc-950 text, and a light color-scheme so native
 * form controls and scrollbars inside the page never follow the editor
 * theme. The border and shadow are the editor's frame around the page,
 * so they do follow the theme. Editor-only: the attribute lives on this
 * DOM wrapper, never in the document model, so it can't reach export.
 *
 * BC-17.3: `data-ly-sheet` is this surface's scope token; the generated
 * document stylesheet (useDocumentStyleSheet) styles only descendants of
 * the element carrying it, so its rules can never reach editor chrome.
 */
export function DocumentCanvas() {
  const document = useEditorStore((state) => state.document);
  const { scope, surface, styleRef, initialCss } = useDocumentStyleSheet();
  // BC-17.5: Design-only forced state simulation for the Inspector's styling
  // state, in its own null-rendering child so a selection change re-renders
  // only it, never the document subtree.
  const surfaceRef = useRef<HTMLDivElement>(null);

  return (
    <>
      {/* The generated document stylesheet: server-rendered with the first document so the page is styled before hydration; afterwards the host owns its rules through the CSSOM and React never changes its text. */}
      <style
        ref={styleRef}
        data-ly-document-styles={surface}
        data-ly-sheet={scope}
      >
        {initialCss}
      </style>
      <div
        ref={surfaceRef}
        data-document-surface=""
        data-ly-sheet={scope}
        // Sheet chrome (shadow, border, rounding, presentation width/height)
        // first; the page's own surface (background, font, text color, color
        // scheme) comes from the shared defaults HTML/CSS export also emits.
        className={`animate-fade-in-up border-line shadow-page relative min-h-500 w-full max-w-360 shrink-0 rounded-md border ${documentDefaultClasses(["page-surface"])}`}
      >
        <CanvasInteractionBoundary document={document} />
      </div>
      <ForcedStateSimulation surfaceRef={surfaceRef} surface={surface === "design" ? "design" : "preview"} />
    </>
  );
}
