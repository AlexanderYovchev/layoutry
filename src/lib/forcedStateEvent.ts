/**
 * BC-17.5.1 — the window event the Design state simulation dispatches
 * after it has changed which elements carry data-ly-force (canvas), so
 * anything that reads computed styles (the Inspector's effective values)
 * re-reads them after the simulation, never before it. Shared by exactly
 * those two consumers; carries no data.
 */
export const FORCED_STATE_CHANGE_EVENT = "layoutry:forced-state-change";
