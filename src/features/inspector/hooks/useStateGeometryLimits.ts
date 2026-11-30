"use client";

import { useMemo } from "react";
import {
  STATE_GEOMETRY_REASONS,
  stateGeometryLimits,
  type StateGeometryLimit,
} from "@/features/editor/commands/stateStylingCommands";
import {
  selectStylingCondition,
  selectStylingTarget,
  useEditorStore,
} from "@/features/editor/stores/useEditorStore";
import {
  findNodeById,
  findParentId,
} from "@/features/editor/utils/findNodeById";

export type StateGeometryLimits = Partial<Record<StateGeometryLimit, string>>;

const LIMIT_KEYS = Object.keys(STATE_GEOMETRY_REASONS).filter(
  (key): key is StateGeometryLimit => key in STATE_GEOMETRY_REASONS,
);

/**
 * BC-17.5.1 — the geometry the edited state can't hold for these elements
 * (any of them: the store refuses a multi-selection edit all-or-nothing),
 * from the same table the store boundary refuses with. Empty in Default.
 * Subscribes to a primitive key, so sections re-render only when the
 * limits themselves change (not on every document edit).
 */
export function useStateGeometryLimits(
  ids: readonly string[],
): StateGeometryLimits {
  const joined = ids.join("|");
  const key = useEditorStore((state) => {
    const condition = selectStylingCondition(state);
    const target = selectStylingTarget(state);
    if (!condition && target === "element") return "";
    const found = new Set<StateGeometryLimit>();
    for (const id of joined.split("|")) {
      const node = findNodeById(state.document, id);
      if (!node) continue;
      const parentId = findParentId(state.document, id);
      const parent = parentId
        ? findNodeById(state.document, parentId)
        : undefined;
      for (const limit of LIMIT_KEYS)
        if (stateGeometryLimits(node, parent, condition, target)[limit])
          found.add(limit);
    }
    return LIMIT_KEYS.filter((limit) => found.has(limit)).join(",");
  });
  return useMemo(() => {
    const limits: StateGeometryLimits = {};
    for (const limit of LIMIT_KEYS)
      if (key.split(",").includes(limit))
        limits[limit] = STATE_GEOMETRY_REASONS[limit];
    return limits;
  }, [key]);
}
