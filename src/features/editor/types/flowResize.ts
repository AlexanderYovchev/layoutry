import type { FlowOffset, SizeLength } from "@/features/editor/types/sizing";

/**
 * BC-17.7.D (OD-4 Option A) — what one Flow resize frame writes, per
 * physical axis: the field that WINS on that axis (the authored logical
 * inline/block size, else the authored width/height, else width/height)
 * and its new length in the authored unit. An axis the handle doesn't move
 * is absent (left exactly as it was), and the overridden twin is never
 * written.
 */
export type FlowSizeField = "width" | "height" | "inlineSize" | "blockSize";

export interface FlowAxisWrite {
  field: FlowSizeField;
  value: SizeLength;
}

export interface FlowResizeWrite {
  width?: FlowAxisWrite;
  height?: FlowAxisWrite;
  /** The west/north resize shift after this frame (a zero shift is removed). */
  offset: FlowOffset;
}
