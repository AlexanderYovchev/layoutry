"use client";

/**
 * BC-17.5.1 — stands in for a control the edited state can't hold (the
 * store would refuse the write), with the precise reason, so the Inspector
 * never offers an edit that can't land.
 */
export function InspectorStateLimitNote({
  label,
  reason,
}: {
  label: string;
  reason: string;
}) {
  return (
    <p
      role="note"
      aria-label={`${label} not available in this state`}
      className="text-fg-secondary px-0.5 text-[11px]"
    >
      <span className="text-fg-primary font-medium">{label}:</span> {reason}
    </p>
  );
}
