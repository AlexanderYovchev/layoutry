"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { inspectorFieldClassName } from "@/features/inspector/components/inspectorFieldClassName";
import { InspectorBulkNumberField } from "@/features/inspector/components/InspectorBulkNumberField";
import { InspectorEffectiveSegmentedRow } from "@/features/inspector/components/InspectorEffectiveSegmentedRow";
import { InspectorPropertyRow } from "@/features/inspector/components/InspectorPropertyRow";
import { InspectorUnitSelect } from "@/features/inspector/components/InspectorUnitSelect";
import type { LayoutRecordPatch } from "@/features/editor/commands/layoutPatchCommands";
import type { EditorElementNode } from "@/features/editor/types/document";
import { DEFAULT_FLEX_CHILD_SETTINGS, type FlexChildSettings } from "@/features/editor/types/flowLayout";
import { FLEX_BASIS_KEYWORDS, MAX_SIZE_MAGNITUDE, SIZE_UNITS, type SizeUnit } from "@/features/editor/types/sizing";
import type { SharedValue } from "@/features/inspector/types/sharedValue";
import { pxFieldValue } from "@/features/inspector/utils/effectiveCss";

const KEYWORD_LABELS: Readonly<Record<string, string>> = {
  content: "Content",
  "min-content": "Min-content",
  "max-content": "Max-content",
  "fit-content": "Fit-content",
};

function modeOf(value: string): "Auto" | "Fixed" | "Content" {
  if (value === "auto") return "Auto";
  return FLEX_BASIS_KEYWORDS.some((keyword) => keyword === value) ? "Content" : "Fixed";
}

interface InspectorBulkFlexBasisRowsProps {
  nodes: readonly EditorElementNode[];
  /** The selection's EFFECTIVE flex-basis (a percentage of a possibly indefinite column height is Unknown, C1-QA-01). */
  basis: SharedValue<string>;
  write: (patch: LayoutRecordPatch<FlexChildSettings>) => void;
}

/**
 * BC-17.7.C.1.1 (C1-QA-02) — Basis for a multi-selection of flex items,
 * with the single-selection forms: Auto, a Fixed length in any size unit
 * (px stays the legacy number, as the single section stores it) or a
 * content keyword. The row shows the effective basis (Shared / Mixed /
 * Unknown); each choice writes only `basis` on every element (per-field
 * patch, one Undo step), never the rest of a record.
 */
export function InspectorBulkFlexBasisRows({ nodes, basis, write }: InspectorBulkFlexBasisRowsProps) {
  const selectionKey = nodes.map((node) => node.id).join(" ");
  const [fixedOpen, setFixedOpen] = useState(false);
  const [unit, setUnit] = useState<SizeUnit>("px");
  // Inspector staleness rule: the opened length field belongs to one selection.
  const [seenKey, setSeenKey] = useState(selectionKey);
  if (seenKey !== selectionKey) {
    setSeenKey(selectionKey);
    setFixedOpen(false);
    setUnit("px");
  }

  const authored = nodes.some((node) => node.flexChild !== undefined && node.flexChild.basis !== DEFAULT_FLEX_CHILD_SETTINGS.basis);
  const sameMode = basis.kind === "same" ? modeOf(basis.value) : undefined;
  const showLength = fixedOpen || sameMode === "Fixed";
  const lengthShared: SharedValue<number> =
    basis.kind !== "same" ? basis : unit === "px" && pxFieldValue(basis.value) !== undefined ? { kind: "same", value: pxFieldValue(basis.value) ?? 0 } : { kind: "same-other", label: basis.value };

  return (
    <>
      <InspectorEffectiveSegmentedRow
        label="Basis"
        help="Every element's starting size along the main direction, before grow and shrink. A choice sets only the basis on every element."
        options={["Auto", "Fixed", "Content"]}
        shared={basis}
        optionOf={modeOf}
        authored={authored}
        onSelect={(option) => {
          if (option === "Fixed") {
            setFixedOpen(true);
            return;
          }
          setFixedOpen(false);
          write({ set: { basis: option === "Auto" ? "auto" : { keyword: "content" } } });
        }}
      />
      {showLength && (
        <InspectorPropertyRow label="Basis length" state={basis.kind === "mixed" ? "mixed" : "set"}>
          <div className="flex min-w-0 items-center gap-1">
            <InspectorBulkNumberField
              ariaLabel="Basis length"
              shared={lengthShared}
              min={0}
              max={MAX_SIZE_MAGNITUDE}
              onCommit={(value) => write({ set: { basis: unit === "px" ? value : { value, unit } } })}
            />
            <InspectorUnitSelect<SizeUnit> unit={unit} allowedUnits={SIZE_UNITS} label="Basis length unit" onChange={setUnit} />
          </div>
        </InspectorPropertyRow>
      )}
      {sameMode === "Content" && basis.kind === "same" && (
        <label className="flex min-w-0 items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
          Basis keyword
          <select
            aria-label="Basis keyword"
            value={basis.value}
            onChange={(event) => {
              const keyword = FLEX_BASIS_KEYWORDS.find((entry) => entry === event.target.value);
              if (keyword) write({ set: { basis: { keyword } } });
            }}
            className={cn(inspectorFieldClassName, "w-28 px-1 text-xs")}
          >
            {FLEX_BASIS_KEYWORDS.map((keyword) => (
              <option key={keyword} value={keyword}>
                {KEYWORD_LABELS[keyword]}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  );
}
