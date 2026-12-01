"use client";

/**
 * BC-17.7.A — stands in for a control whose stored value uses a form this
 * version can keep but not yet edit (a format 4.3 value: a sizing keyword, a
 * new unit, a typed gap, an image cursor…). The control is withheld so an
 * edit can never overwrite the saved value; the value itself is preserved.
 */
export function InspectorSavedValueNote({ label }: { label: string }) {
  return (
    <p
      role="note"
      aria-label={`${label} uses a saved value`}
      className="text-fg-secondary px-0.5 text-[11px]"
    >
      <span className="text-fg-primary font-medium">{label}:</span> uses a saved
      value this version keeps but can&apos;t edit yet.
    </p>
  );
}
