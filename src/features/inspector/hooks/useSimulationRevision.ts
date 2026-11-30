"use client";

import { useEffect, useState } from "react";
import { FORCED_STATE_CHANGE_EVENT } from "@/lib/forcedStateEvent";

/**
 * BC-17.5.1 — a number that changes every time the Design state simulation
 * changes which elements carry data-ly-force. A computed-style reader puts
 * it in its effect dependencies, so it re-reads AFTER the simulation has
 * applied or removed a state (selecting Hover changes computed values
 * without changing the document).
 */
export function useSimulationRevision(): number {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const bump = () => setRevision((value) => value + 1);
    window.addEventListener(FORCED_STATE_CHANGE_EVENT, bump);
    return () => window.removeEventListener(FORCED_STATE_CHANGE_EVENT, bump);
  }, []);
  return revision;
}
