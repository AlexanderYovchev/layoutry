import { canResizeElement } from "@/features/editor/rules/elementCapabilities";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { FlowAxisWrite, FlowResizeWrite } from "@/features/editor/types/flowResize";
import { getResizeConstraintsForTag } from "@/features/editor/types/layout";
import type { SizeLength } from "@/features/editor/types/sizing";

/** A px length raised to the tag's resize floor (other units are written as resolved). */
function floored(value: SizeLength, minimum: number): SizeLength {
  return value.unit === "px" && value.value < minimum ? { value: minimum, unit: "px" } : value;
}

function writeAxis(node: EditorElementNode, write: FlowAxisWrite, minimum: number): EditorElementNode {
  const value = floored(write.value, minimum);
  if (write.field === "width" || write.field === "height")
    return { ...node, size: { ...node.size, [write.field]: value } };
  return { ...node, logicalSize: { ...node.logicalSize, [write.field]: value } };
}

/** One Flow resize frame applied to `node` (see FlowResizeWrite); never touches an axis it doesn't name. */
export function withFlowResizeWrite(node: EditorElementNode, write: FlowResizeWrite): EditorElementNode {
  if (!canResizeElement(node.tag)) return node;
  const floor = getResizeConstraintsForTag();
  let next = node;
  if (write.width) next = writeAxis(next, write.width, floor.minWidth);
  if (write.height) next = writeAxis(next, write.height, floor.minHeight);
  next = { ...next };
  if (write.offset.x !== 0 || write.offset.y !== 0) next.flowOffset = { x: write.offset.x, y: write.offset.y };
  else delete next.flowOffset;
  return next;
}

/** applies withFlowResizeWrite to `nodeId` inside `root` (same root when it doesn't exist). */
export function applyFlowResizeWrite(root: EditorElementNode, nodeId: string, write: FlowResizeWrite): EditorElementNode {
  if (root.id === nodeId) return withFlowResizeWrite(root, write);
  if (!root.children) return root;
  let changed = false;
  const children = root.children.map((child) => {
    const next = applyFlowResizeWrite(child, nodeId, write);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...root, children } : root;
}
