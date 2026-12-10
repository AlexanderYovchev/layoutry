import type { ElementSize } from "@/features/editor/types/sizing";
import type { AspectRatioValue } from "@/features/editor/types/aspectRatio";
import type { BackgroundSettings } from "@/features/editor/types/background";
import type { BorderSettings } from "@/features/editor/types/border";
import type { BorderRadiusSettings } from "@/features/editor/types/borderRadius";
import type { BoxShadowSettings } from "@/features/editor/types/boxShadow";
import type {
  CopiedCounterContext,
  CounterOperations,
} from "@/features/editor/types/counters";
import type { LogicalSizeSettings } from "@/features/editor/types/logicalProperties";
import type { OutlineSettings } from "@/features/editor/types/outline";
import type {
  StyleCondition,
  StyleRule,
  StyleRuleGroups,
  StyleTargetId,
} from "@/features/editor/types/styleRules";
import type { DisplaySettings } from "@/features/editor/types/display";
import type { FilterSettings } from "@/features/editor/types/filters";
import type {
  FlexChildSettings,
  FlowLayoutSettings,
  GridChildSettings,
} from "@/features/editor/types/flowLayout";
import type { ChildResizePolicy } from "@/features/editor/types/layout";
import type { MediaFitSettings } from "@/features/editor/types/mediaFit";
import type { PositionSettings } from "@/features/editor/types/position";
import type { ShapePreset } from "@/features/editor/types/shape";
import type { SizeConstraints } from "@/features/editor/types/sizeConstraints";
import type { ElementSpacing } from "@/features/editor/types/spacing";
import type { TransformSettings } from "@/features/editor/types/transform";
import type { TransitionSettings } from "@/features/editor/types/transition";
import type { TypographySettings } from "@/features/editor/types/typography";

/**
 * BC-11.2 — Copy/Paste CSS. A snapshot of one element's AUTHORED CSS
 * settings (never computed values), keyed by CSS group. A group is present
 * only when the source authored something in it; inside a group, only the
 * fields the source authored are present. Values are the document model's
 * own typed settings (units, lists, gradients and layout kept as typed),
 * deep-cloned at copy time, so later edits to the source never change it.
 */
export interface StyleSnapshot {
  typography?: TypographySettings;
  background?: BackgroundSettings;
  border?: BorderSettings;
  borderRadius?: BorderRadiusSettings;
  shape?: ShapePreset;
  boxShadow?: BoxShadowSettings;
  filters?: FilterSettings;
  transition?: TransitionSettings;
  transform?: TransformSettings;
  display?: DisplaySettings;
  position?: PositionSettings;
  spacing?: ElementSpacing;
  /** Width/height (as the source authored them: its Flow size, or its Free box's size), min/max and aspect ratio. */
  size?: {
    box?: { width: number; height: number };
    /** BC-17.7.A: a Flow source's authored size that isn't a px pair (relative units, keywords, one axis), carried verbatim to Flow destinations. */
    flowSize?: ElementSize;
    constraints?: SizeConstraints;
    aspectRatio?: AspectRatioValue;
    logical?: LogicalSizeSettings;
  };
  mediaFit?: MediaFitSettings;
  /** SVG fill/stroke presentation (not its primitive, viewBox or drawn content). */
  svgPaint?: { fill?: string; stroke?: string; strokeWidth?: number };
  /** The source container's own content layout: Flow (block/Flex/Grid and their settings) or Free (child resize policy). */
  layout?:
    | { mode: "flow"; flowLayout: FlowLayoutSettings }
    | { mode: "free"; childResizePolicy?: ChildResizePolicy };
  flexChild?: FlexChildSettings;
  gridChild?: GridChildSettings;
  /** BC-17.4 (P-4): counter-reset / -increment / -set (Default state). The referenced definitions ride in StyleClipboard.counterContext. */
  counters?: CounterOperations;
  /** BC-17.5: outline width/style/colour/offset. */
  outline?: OutlineSettings;
}

export type StyleGroupKey = keyof StyleSnapshot;

/**
 * The editor-only CSS clipboard (BC-11.2): separate from the element
 * clipboard, session-only, never saved and never in Undo history.
 */
export interface StyleClipboard {
  version: 1;
  /** The source's readable name at copy time, for feedback only (never a live reference). */
  sourceName: string;
  groups: StyleSnapshot;
  /** BC-17.4: the counter definitions `groups.counters` references, and the source's session document token (same document keeps ids; foreign maps by name). */
  counterContext?: CopiedCounterContext;
  /** BC-17.5: a section/category copy made while editing a state: `groups` are that state's groups, pasted into the same state. */
  condition?: StyleCondition;
  /** BC-17.6: a section/category copy made while editing a pseudo-element target: pasted into the same target. */
  target?: StyleTargetId;
  /**
   * BC-17.7.E.1 (E-QA-02): with `condition`, the copied state's own partial
   * layout records for the copied Layout / Flex item / Grid item groups —
   * the fields it authors (Default-equal ones included), which a paste stores
   * as they are. In memory only (never persisted).
   */
  ruleLayout?: Pick<StyleRuleGroups, "flowLayout" | "flexChild" | "gridChild">;
  /** BC-17.5: a whole-element copy's active state rules; BC-17.6: and its active pseudo-element rules (with their generated content). */
  rules?: StyleRule[];
  /** BC-17.6: the counter definitions the copied rules' content and operations reference (same contract as counterContext). */
  rulesCounterContext?: CopiedCounterContext;
}
