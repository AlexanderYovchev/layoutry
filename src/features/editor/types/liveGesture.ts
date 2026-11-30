/**
 * BC-17.3 — what a live geometry gesture writes for one node (BC-17.1.3
 * Report 1 §8.11): a Free child's left/top/width/height, a Flow/Flex/Grid
 * element's size family, or a gradient's background layer list. The
 * generated stylesheet keeps the committed value; the node paints the live
 * slice inline (canvas/styling/liveGestureOverride.ts).
 */
export type LiveGestureSlice =
  | "free-geometry"
  | "flow-size"
  | "background-image"
  /**
   * BC-17.5.1: a live write routed into a state rule. No inline slice is
   * painted (inline styling would beat every state, including a
   * higher-ranked one that really applies); the generated sheet compiles
   * this node from the LIVE document instead, so the browser cascade picks
   * the effective declaration under the active simulation. Only this
   * node's chunk changes per frame.
   */
  | "style-rule";
