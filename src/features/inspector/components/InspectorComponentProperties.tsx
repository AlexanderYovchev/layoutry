"use client";

import { useId, type ReactNode } from "react";
import { InspectorCategoryContext } from "@/features/inspector/components/InspectorCategoryContext";

/**
 * BC-17.4 — the unified Inspector's "Component properties" group (O3;
 * BC-17.1.3 Report 1 §7.2): content, behaviour and semantics, kept apart
 * from CSS styling. Its sections render as subsections (h4) under one h3.
 * Nothing in here is a CSS group: none of it is copied by Copy CSS, reset
 * by a styling reset, or disabled by a style lock.
 */
export function InspectorComponentProperties({
  children,
}: {
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      data-inspector-component-properties=""
      className="border-line-subtle flex flex-col overflow-x-clip border-b"
    >
      <h3
        id={headingId}
        className="border-line-subtle bg-surface-panel-secondary/40 text-fg-secondary border-b px-3 py-2 text-[11px] font-semibold tracking-wider uppercase"
      >
        Component properties
      </h3>
      <InspectorCategoryContext.Provider value={{ nested: true }}>
        {children}
      </InspectorCategoryContext.Provider>
    </section>
  );
}
