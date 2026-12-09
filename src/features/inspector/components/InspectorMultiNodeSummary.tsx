import { InspectorTextSection } from "@/features/inspector/components/InspectorTextSection";
import { InspectorBulkLayoutItemSection } from "@/features/inspector/components/InspectorBulkLayoutItemSection";
import { InspectorBulkLayoutSection } from "@/features/inspector/components/InspectorBulkLayoutSection";
import { useRenderedStyles } from "@/features/inspector/hooks/useRenderedStyles";
import { statusOf } from "@/features/inspector/utils/layoutComparison";
import {
  LAYOUT_MEASURED_PROPERTIES,
  noKnownDifference,
  sharedLayoutValue,
  type LayoutField,
} from "@/features/inspector/utils/layoutEffectiveValues";
import { InspectorTextDecorationSection } from "@/features/inspector/components/InspectorTextDecorationSection";
import { InspectorFontFeaturesSection } from "@/features/inspector/components/InspectorFontFeaturesSection";
import { InspectorTextShadowSection } from "@/features/inspector/components/InspectorTextShadowSection";
import { InspectorDirectionSection } from "@/features/inspector/components/InspectorDirectionSection";
import { InspectorBulkBackgroundSection } from "@/features/inspector/components/InspectorBulkBackgroundSection";
import { InspectorBulkBorderRadiusSection } from "@/features/inspector/components/InspectorBulkBorderRadiusSection";
import { InspectorBulkBorderSection } from "@/features/inspector/components/InspectorBulkBorderSection";
import { InspectorBulkDisplaySection } from "@/features/inspector/components/InspectorBulkDisplaySection";
import { InspectorBulkFiltersSection } from "@/features/inspector/components/InspectorBulkFiltersSection";
import { InspectorBulkMediaFitSection } from "@/features/inspector/components/InspectorBulkMediaFitSection";
import { InspectorBulkPositionSection } from "@/features/inspector/components/InspectorBulkPositionSection";
import { InspectorBulkSizeSection } from "@/features/inspector/components/InspectorBulkSizeSection";
import { InspectorBulkShapeSection } from "@/features/inspector/components/InspectorBulkShapeSection";
import { InspectorBulkSpacingSection } from "@/features/inspector/components/InspectorBulkSpacingSection";
import { InspectorBulkSvgSection } from "@/features/inspector/components/InspectorBulkSvgSection";
import { InspectorBulkTransitionSection } from "@/features/inspector/components/InspectorBulkTransitionSection";
import { InspectorBulkTransformSection } from "@/features/inspector/components/InspectorBulkTransformSection";
import { InspectorBulkTypographySection } from "@/features/inspector/components/InspectorBulkTypographySection";
import { InspectorProtectedStyleGroup } from "@/features/inspector/components/InspectorProtectedStyleGroup";
import { InspectorBackgroundSection } from "@/features/inspector/components/InspectorBackgroundSection";
import { InspectorBorderRadiusSection } from "@/features/inspector/components/InspectorBorderRadiusSection";
import { InspectorBorderSection } from "@/features/inspector/components/InspectorBorderSection";
import { InspectorBoxShadowSection } from "@/features/inspector/components/InspectorBoxShadowSection";
import { InspectorBulkBackgroundSourcePanel } from "@/features/inspector/components/InspectorBulkBackgroundSourcePanel";
import { InspectorDisplaySection } from "@/features/inspector/components/InspectorDisplaySection";
import { InspectorFiltersSection } from "@/features/inspector/components/InspectorFiltersSection";
import { InspectorFlexChildSection } from "@/features/inspector/components/InspectorFlexChildSection";
import { InspectorGridChildSection } from "@/features/inspector/components/InspectorGridChildSection";
import { InspectorLayoutSection } from "@/features/inspector/components/InspectorLayoutSection";
import { InspectorMixedSectionPanel } from "@/features/inspector/components/InspectorMixedSectionPanel";
import { InspectorPositionSection } from "@/features/inspector/components/InspectorPositionSection";
import { InspectorSectionFanOut } from "@/features/inspector/components/InspectorSectionFanOut";
import { InspectorSpacingSection } from "@/features/inspector/components/InspectorSpacingSection";
import { InspectorTransformSection } from "@/features/inspector/components/InspectorTransformSection";
import { InspectorTransitionSection } from "@/features/inspector/components/InspectorTransitionSection";
import { InspectorTypographySection } from "@/features/inspector/components/InspectorTypographySection";
import {
  isSectionUniform,
  type FanOutSection,
} from "@/features/inspector/utils/sectionUniformity";
import { getElementCapabilities } from "@/features/editor/rules/elementCapabilities";
import { canContainChildren } from "@/features/editor/rules/insertionRules";
import {
  getFlexContainerSettings,
  getFlowLayoutSettings,
  getGridContainerSettings,
} from "@/features/editor/types/flowLayout";
import { getLayoutMode } from "@/features/editor/types/layout";
import {
  findAncestorChain,
  findNodeById,
  findParentId,
} from "@/features/editor/utils/findNodeById";
import {
  Fragment,
  isValidElement,
  useMemo,
  type ReactElement,
  type ReactNode,
} from "react";
import { InspectorCountersSection } from "@/features/inspector/components/InspectorCountersSection";
import {
  InspectorStylingFrame,
  type StylingSubsection,
} from "@/features/inspector/components/InspectorStylingFrame";
import { hasAuthoredStyleGroups } from "@/features/inspector/utils/authoredStyleGroups";
import type { StyleGroupKey } from "@/features/editor/types/styleClipboard";
import type { InspectorSubsectionId } from "@/features/inspector/types/inspectorCategories";
import type { InspectorFieldDescriptor } from "@/features/inspector/utils/inspectorFieldIndex";
import {
  fieldAvailability,
  selectionSubsectionAvailability,
  stateFieldLimitReason,
  subsectionApplicability,
  stateSubsectionReason,
  targetFieldAllowLists,
  targetFieldReason,
  targetSubsectionApplicability,
} from "@/features/inspector/utils/stylingAvailability";
import { InspectorFieldAllowListProvider } from "@/features/inspector/components/InspectorFieldAllowList";
import { InspectorGeneratedContentSection } from "@/features/inspector/components/InspectorGeneratedContentSection";
import { InspectorDropCapSection } from "@/features/inspector/components/InspectorDropCapSection";
import { InspectorOutlineSection } from "@/features/inspector/components/InspectorOutlineSection";
import { projectNodeForCondition } from "@/features/editor/commands/stateStylingCommands";
import {
  effectiveStateNode,
  effectiveStateStyling,
} from "@/features/inspector/utils/stateEffectiveStyling";
import {
  selectStylingCondition,
  selectStylingTarget,
} from "@/features/editor/stores/useEditorStore";
import { stableJson } from "@/features/inspector/utils/sectionUniformity";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import { intersectElementCapabilities } from "@/features/editor/rules/elementCapabilities";
import {
  describeStyleLockNotice,
  getStyleProtection,
} from "@/features/editor/rules/styleProtection";
import { getElementDisplayName } from "@/features/editor/utils/elementDisplayName";
import type { EditorElementNode } from "@/features/editor/types/document";
import { SIZE_MEASURED_PROPERTIES } from "@/features/inspector/utils/sizeEffectiveValues";

/** BC-17.7.D.1: one measurement pass for the Layout and Size comparisons. */
const LAYOUT_AND_SIZE_PROPERTIES: readonly string[] = [...new Set([...LAYOUT_MEASURED_PROPERTIES, ...SIZE_MEASURED_PROPERTIES])];

interface InspectorMultiNodeSummaryProps {
  nodes: readonly EditorElementNode[];
}

/**
 * Builds the "N elements selected" / "N Paragraphs selected" header text
 * (Checkpoint 1.15.2, Part 23) — grouped by TAG alone (a node's own
 * displayName/text override, e.g. a customized Button label or an
 * Option's own "Option — France" text suffix, is deliberately ignored
 * for this purely-informational grouping check), never overcomplicated
 * with sub-variant detection (an Input's inputType, a Heading's level,
 * ...) — the brief's own explicit instruction.
 */
function describeSelection(nodes: readonly EditorElementNode[]): string {
  const firstTag = nodes[0].tag;
  const sameTag = nodes.every((node) => node.tag === firstTag);
  if (!sameTag) return `${nodes.length} elements selected`;
  const baseName = getElementDisplayName({ id: "", tag: firstTag });
  return `${nodes.length} ${baseName}s selected`;
}

/**
 * The multi-selection Inspector view (Checkpoint 1.15.2) — the direct
 * counterpart to InspectorNodeSummary for 2+ selected nodes. Every CSS
 * section here is gated by the SAME capability flag InspectorNodeSummary
 * itself checks per-tag, evaluated once across the whole selection via
 * intersectElementCapabilities (Checkpoint 1.15.2's own centralized
 * intersection helper) — a section only ever appears when EVERY selected
 * node's own tag supports it. Deliberately renders NO semantic sections
 * (Identity, Heading Level, Link, Form Control, Option, Select Options,
 * Table structure, Video, Iframe, List) — see this checkpoint's report,
 * section K, for why bulk semantic authoring is out of scope, HTML
 * Identity above all (a bulk-copied `id` would create invalid HTML
 * duplicates).
 */
/**
 * "Use the primary's layout on all" (BC-10.4): the display mode and its
 * Flex or Grid settings, written as one transaction (one Undo step).
 * Only offered when every container is in Flow layout mode.
 */
function applyPrimaryLayout(
  ids: readonly string[],
  primary: EditorElementNode,
) {
  const store = useEditorStore.getState();
  const flow = getFlowLayoutSettings(primary);
  store.beginTransaction();
  store.setElementsSettings(ids, "flowDisplay", flow.display, { live: true });
  if (flow.display === "flex")
    store.setElementsSettings(
      ids,
      "flexContainer",
      getFlexContainerSettings(primary),
      { live: true },
    );
  if (flow.display === "grid")
    store.setElementsSettings(
      ids,
      "gridContainer",
      getGridContainerSettings(primary),
      { live: true },
    );
  store.commitTransaction();
}

/** BC-17.4: each multi-selection section element (by its React key) → its unified-Inspector subsection and CSS groups. */
const SECTION_KEYS: Readonly<
  Record<string, readonly [InspectorSubsectionId, readonly StyleGroupKey[]]>
> = {
  typography: ["typography", ["typography"]],
  background: ["background", ["background"]],
  border: ["border", ["border"]],
  borderRadius: ["borderRadius", ["borderRadius"]],
  shape: ["shape", ["shape"]],
  boxShadow: ["boxShadow", ["boxShadow"]],
  mediaFit: ["media", ["mediaFit"]],
  size: ["size", ["size"]],
  display: ["display", ["display"]],
  position: ["position", ["position"]],
  filters: ["filters", ["filters"]],
  transition: ["transition", ["transition"]],
  transform: ["transform", ["transform"]],
  flexChild: ["flexChild", ["flexChild"]],
  gridChild: ["gridChild", ["gridChild"]],
  spacing: ["spacing", ["spacing"]],
  layout: ["layout", ["layout"]],
  counters: ["counters", ["counters"]],
  outline: ["outline", ["outline"]],
  generatedContent: ["generatedContent", []],
  dropCap: ["dropCap", ["typography"]],
  text: ["text", ["typography"]],
  textDecoration: ["textDecoration", ["typography"]],
  fontFeatures: ["fontFeatures", ["typography"]],
  textShadow: ["textShadow", ["typography"]],
  direction: ["direction", ["typography"]],
};

export function InspectorMultiNodeSummary({
  nodes: selectedNodes,
}: InspectorMultiNodeSummaryProps) {
  // BC-17.5: in a styling state every section shows (and writes) each element's own rule for it.
  const stylingCondition = useEditorStore(selectStylingCondition);
  // BC-17.6: and the target (Element or a pseudo-element): each element's own rule for it.
  const stylingTarget = useEditorStore(selectStylingTarget);
  const projected = stylingCondition !== null || stylingTarget !== "element";
  const nodes = useMemo(
    () =>
      projected
        ? selectedNodes.map((node) =>
            projectNodeForCondition(
              node,
              stylingCondition ?? {},
              stylingTarget,
            ),
          )
        : selectedNodes,
    [selectedNodes, stylingCondition, stylingTarget, projected],
  );
  const primaryId = useEditorStore((state) => state.selection.primaryId);
  const setElementsSettings = useEditorStore(
    (state) => state.setElementsSettings,
  );
  const capabilities = intersectElementCapabilities(
    nodes.map((node) => node.tag),
  );

  // Parent Style Protection (Checkpoint 1.15.3, sections 17-18, 26) — a
  // SEPARATE concept from capability intersection (section 26's own
  // explicit distinction): capability answers "can this selection
  // conceptually support Typography," protection answers "is Layoutry
  // currently allowing that mutation right now." Sections stay visible
  // and capability-gated exactly as before; only the interactive style
  // controls become disabled when ANY selected node is protected, matching
  // the atomic bulk-guard the store itself already enforces.
  const documentModel = useEditorStore((state) => state.document);
  const protections = nodes.map((node) =>
    getStyleProtection(documentModel, node.id),
  );
  const anyProtected = protections.some((result) => result.protected);
  const protectionMessage = anyProtected
    ? describeStyleLockNotice(protections, true)
    : "";

  // Spacing renders unconditionally (matching InspectorNodeSummary's own
  // single-selection behavior — margin/padding are meaningful on
  // literally any tag, no capability gate exists for it there either),
  // so it is deliberately excluded from this "is there anything ELSE
  // shared" check (Checkpoint 1.15.2, Part 39) — otherwise the "no shared
  // style controls" message could never appear at all (Spacing alone
  // would always make the section list non-empty), while simultaneously
  // showing a working Spacing section right underneath it would read as
  // self-contradictory.
  // BC-10.4: each section is either the REAL single-selection editor,
  // fanned out to every selected element (when they share its authored
  // settings and tag, see sectionUniformity.ts), or the field-level bulk
  // section (truthful Mixed/Unknown), or, for list/configuration
  // sections without a field-level model, an explicit Mixed panel.
  const ids = nodes.map((node) => node.id);
  const parents = nodes.map((node) => {
    const parentId = findParentId(documentModel, node.id);
    return parentId ? findNodeById(documentModel, parentId) : undefined;
  });
  const primary =
    nodes.find((node) => node.id === primaryId) ?? nodes[nodes.length - 1];
  const primaryName = getElementDisplayName(primary);
  // BC-17.5.1 (O11): in a state, each element's EFFECTIVE styling (Default and every rule that applies under the simulation).
  const effectiveViews = useMemo(
    () =>
      projected
        ? selectedNodes.map((node) => {
            const result = effectiveStateStyling(
              node,
              findAncestorChain(documentModel, node.id).reverse(),
              stylingCondition,
              stylingTarget,
            );
            return {
              node: effectiveStateNode(node, result),
              unknown: result.unknownGroups,
            };
          })
        : undefined,
    [selectedNodes, stylingCondition, stylingTarget, projected, documentModel],
  );
  // In a state, one shared editor needs equal state rules AND equal, decidable effective values.
  const uniform = (section: FanOutSection) =>
    isSectionUniform(section, nodes, parents) &&
    (!effectiveViews ||
      (effectiveViews.every((view) => view.unknown.size === 0) &&
        isSectionUniform(
          section,
          effectiveViews.map((view) => view.node),
          parents,
        )));
  const fanOut = (key: string, element: ReactNode) => (
    <InspectorSectionFanOut key={key} ids={ids}>
      {element}
    </InspectorSectionFanOut>
  );
  const isFreeChild = parents.map(
    (parent) => parent !== undefined && getLayoutMode(parent) === "free",
  );
  const noneFreeChild = isFreeChild.every((free) => !free);
  const noneFreeContainer = nodes.every(
    (node) => getLayoutMode(node) !== "free",
  );
  const parentDisplays = parents.map((parent) =>
    parent ? getFlowLayoutSettings(parent).display : undefined,
  );
  const allContainers = nodes.every(
    (node) =>
      canContainChildren(node.tag) &&
      getElementCapabilities(node.tag).supportsChildLayout,
  );

  // BC-17.7.C.1 (C-QA-01): Flexbox/Grid multi-selection compares EFFECTIVE
  // values — one measurement pass (one getComputedStyle per element) over
  // the selected elements and their parents (a self alignment of "auto" and
  // a percentage basis resolve against the parent), refreshed on document,
  // selection, styling-state and size changes. Nothing is measured when no
  // layout section applies.
  const flowChildDisplay =
    noneFreeChild &&
    (parentDisplays.every((display) => display === "flex")
      ? "flex"
      : parentDisplays.every((display) => display === "grid")
        ? "grid"
        : null);
  const parentIds = parents.map((parent) => parent?.id);
  // BC-17.7.D.1 (D-QA-01/08): the Size section's effective comparison reads the same elements and parents, so it
  // shares this pass (one getComputedStyle per element for Layout and Size together).
  const layoutMeasuredIds =
    allContainers || flowChildDisplay || capabilities.supportsAspectRatio
      ? [
          ...new Set([
            ...ids,
            ...parentIds.filter((id): id is string => id !== undefined),
          ]),
        ]
      : [];
  const layoutMeasured = useRenderedStyles(
    layoutMeasuredIds,
    LAYOUT_AND_SIZE_PROPERTIES,
    { observeResize: true },
  );
  const containerDisplays = nodes.map(
    (node) => getFlowLayoutSettings(node).display,
  );
  const sameFlowDisplay =
    noneFreeContainer &&
    (containerDisplays.every((display) => display === "grid")
      ? "grid"
      : containerDisplays.every((display) => display === "flex")
        ? "flex"
        : null);
  // A fanned-out editor needs equal authored settings AND no known difference in what renders
  // (1em gaps under different font sizes, percentage gaps in different boxes...). The resolved
  // track geometry is not a setting: containers of different sizes resolve the same tracks
  // differently, which the section says in a note instead.
  const CONTAINER_SETTING_FIELDS: Readonly<Record<"grid" | "flex", readonly LayoutField[]>> = {
    grid: ["justifyItems", "alignItems", "justifyContent", "alignContent", "rowGap", "columnGap", "areas", "autoFlow", "autoRows", "autoColumns"],
    flex: ["flexDirection", "flexWrap", "justifyContent", "alignItems", "alignContent", "rowGap", "columnGap"],
  };
  const layoutUniform =
    uniform("layout") &&
    (!sameFlowDisplay ||
      noKnownDifference(ids, CONTAINER_SETTING_FIELDS[sameFlowDisplay], layoutMeasured));
  const flexChildUniform =
    uniform("flexChild") &&
    noKnownDifference(ids, ["flexGrow", "flexShrink", "flexBasis", "alignSelf", "order"], layoutMeasured, parentIds);
  const gridChildUniform =
    uniform("gridChild") &&
    noKnownDifference(ids, ["columnStart", "columnEnd", "rowStart", "rowEnd", "justifySelf", "alignSelf", "order"], layoutMeasured, parentIds);
  const trackGeometryNote =
    sameFlowDisplay === "grid"
      ? (["columnTracks", "rowTracks"] as const)
          .map((field) => ({ field, status: statusOf(sharedLayoutValue(ids, field, layoutMeasured)) }))
          .filter((entry) => entry.status !== "Shared")
      : [];

  // BC-17.7.B: typography is offered when every element takes it (text elements, and — OD-3 — containers, lists and dialogs).
  const typographyOffered = selectedNodes.every(
    (node, index) =>
      subsectionApplicability("typography", node, parents[index]).status ===
      "applicable",
  );
  const capabilityGatedSections = [
    typographyOffered &&
      (uniform("typography") ? (
        fanOut("typography", <InspectorTypographySection node={primary} />)
      ) : (
        <InspectorBulkTypographySection key="typography" nodes={nodes} />
      )),
    ...(typographyOffered
      ? [
          <InspectorTextSection key="text" nodes={nodes} />,
          <InspectorTextDecorationSection key="textDecoration" nodes={nodes} />,
          <InspectorFontFeaturesSection key="fontFeatures" nodes={nodes} />,
          <InspectorTextShadowSection key="textShadow" nodes={nodes} />,
          <InspectorDirectionSection key="direction" nodes={nodes} />,
        ]
      : []),
    capabilities.supportsBackground &&
      (uniform("background") ? (
        fanOut("background", <InspectorBackgroundSection node={primary} />)
      ) : (
        <Fragment key="background">
          <InspectorBulkBackgroundSection nodes={nodes} />
          <InspectorBulkBackgroundSourcePanel
            nodes={nodes}
            primary={primary}
            primaryName={primaryName}
          />
        </Fragment>
      )),
    capabilities.supportsBorder &&
      (uniform("border") ? (
        fanOut("border", <InspectorBorderSection node={primary} />)
      ) : (
        <InspectorBulkBorderSection key="border" nodes={nodes} />
      )),
    capabilities.supportsBorderRadius &&
      (uniform("borderRadius") ? (
        fanOut("borderRadius", <InspectorBorderRadiusSection node={primary} />)
      ) : (
        <InspectorBulkBorderRadiusSection key="borderRadius" nodes={nodes} />
      )),
    capabilities.supportsShape && (
      <InspectorBulkShapeSection
        effective={effectiveViews}
        key="shape"
        nodes={nodes}
      />
    ),
    capabilities.supportsBorder && (
      <InspectorOutlineSection key="outline" node={nodes[0]} nodes={nodes} />
    ),
    capabilities.supportsBoxShadow &&
      (uniform("boxShadow") ? (
        fanOut("boxShadow", <InspectorBoxShadowSection node={primary} />)
      ) : (
        <InspectorMixedSectionPanel
          key="boxShadow"
          label="Box Shadow"
          cssGroup="boxShadow"
          description="The selected elements have different box shadows."
          actions={[
            {
              label: `Use ${primaryName}'s shadows on all`,
              onSelect: () =>
                setElementsSettings(ids, "boxShadow", primary.boxShadow),
            },
            {
              label: "Remove all shadows",
              onSelect: () => setElementsSettings(ids, "boxShadow", undefined),
            },
          ]}
          note="Each element keeps its own shadows until you choose one of these. Afterwards they can be edited together."
        />
      )),
    capabilities.supportsMediaFit && (
      <InspectorBulkMediaFitSection
        effective={effectiveViews}
        key="mediaFit"
        nodes={nodes}
      />
    ),
    capabilities.supportsAspectRatio && (
      <InspectorBulkSizeSection
        effective={effectiveViews}
        key="size"
        measured={layoutMeasured}
        nodes={nodes}
      />
    ),
    capabilities.supportsDisplay &&
      (uniform("display") ? (
        fanOut("display", <InspectorDisplaySection node={primary} />)
      ) : (
        <InspectorBulkDisplaySection key="display" nodes={nodes} />
      )),
    capabilities.supportsPosition &&
      (uniform("position") && noneFreeChild && noneFreeContainer ? (
        fanOut("position", <InspectorPositionSection node={primary} />)
      ) : (
        <InspectorBulkPositionSection
          effective={effectiveViews}
          key="position"
          nodes={nodes}
        />
      )),
    capabilities.supportsFilters &&
      (uniform("filters") ? (
        fanOut("filters", <InspectorFiltersSection node={primary} />)
      ) : (
        <InspectorBulkFiltersSection
          effective={effectiveViews}
          key="filters"
          nodes={nodes}
        />
      )),
    capabilities.supportsTransition &&
      (uniform("transition") ? (
        fanOut("transition", <InspectorTransitionSection node={primary} />)
      ) : (
        <InspectorBulkTransitionSection key="transition" nodes={nodes} />
      )),
    capabilities.supportsTransform &&
      (uniform("transform") ? (
        fanOut("transform", <InspectorTransformSection node={primary} />)
      ) : (
        <InspectorBulkTransformSection
          effective={effectiveViews}
          key="transform"
          nodes={nodes}
        />
      )),
    noneFreeChild &&
      parentDisplays.every((display) => display === "flex") &&
      (flexChildUniform ? (
        fanOut("flexChild", <InspectorFlexChildSection node={primary} />)
      ) : (
        <InspectorBulkLayoutItemSection
          key="flexChild"
          kind="flex"
          nodes={nodes}
          parents={parents}
          measured={layoutMeasured}
          actions={[
            {
              label: `Use ${primaryName}'s Flex child settings on all`,
              onSelect: () =>
                setElementsSettings(ids, "flexChild", primary.flexChild),
            },
            {
              label: "Reset Flex child settings on all",
              onSelect: () => setElementsSettings(ids, "flexChild", undefined),
            },
          ]}
        />
      )),
    noneFreeChild &&
      parentDisplays.every((display) => display === "grid") &&
      (gridChildUniform ? (
        fanOut(
          "gridChild",
          <InspectorGridChildSection node={primary} parent={parents[0]} />,
        )
      ) : (
        <InspectorBulkLayoutItemSection
          key="gridChild"
          kind="grid"
          nodes={nodes}
          parents={parents}
          measured={layoutMeasured}
          actions={[
            {
              label: `Use ${primaryName}'s Grid placement on all`,
              onSelect: () =>
                setElementsSettings(ids, "gridChild", primary.gridChild),
            },
            {
              label: "Reset Grid placement on all",
              onSelect: () => setElementsSettings(ids, "gridChild", undefined),
            },
          ]}
        />
      )),
  ].filter(Boolean);

  // Layout (the containers' own Flow/Flex/Grid settings): the real editor
  // when uniform; otherwise an explicit choice to adopt the primary's.
  // BC-17.7.C.1 (C-QA-01/02): uniform means equal authored settings AND no
  // known effective difference; all-Grid or all-Flex containers that differ
  // get per-field bulk rows on effective values (InspectorBulkLayoutSection);
  // mixed displays or Free containers keep the explicit Mixed panel.
  const usePrimaryLayout = {
    label: `Use ${primaryName}'s layout on all`,
    disabled: nodes.some((node) => getLayoutMode(node) === "free"),
    onSelect: () => applyPrimaryLayout(ids, primary),
  };
  const layoutSection =
    allContainers &&
    (layoutUniform ? (
      fanOut(
        "layout",
        <InspectorLayoutSection
          node={primary}
          parent={
            parentDisplays.every((display) => display === parentDisplays[0])
              ? parents[0]
              : undefined
          }
          note={
            trackGeometryNote.length > 0 && (
              <p className="px-0.5 text-[11px] text-fg-secondary">
                {trackGeometryNote
                  .map(
                    (entry) =>
                      `Rendered ${entry.field === "columnTracks" ? "column" : "row"} tracks: ${entry.status}`,
                  )
                  .join(". ")}
                . The containers share these settings; their resolved track sizes
                depend on each container&apos;s own size and content.
              </p>
            )
          }
        />,
      )
    ) : sameFlowDisplay ? (
      <InspectorBulkLayoutSection
        key="layout"
        nodes={nodes}
        parents={parents}
        measured={layoutMeasured}
        actions={[usePrimaryLayout]}
      />
    ) : (
      <InspectorMixedSectionPanel
        key="layout"
        label="Content Layout"
        cssGroup="layout"
        description="The selected containers lay out their content differently."
        actions={[usePrimaryLayout]}
        note={
          nodes.some((node) => getLayoutMode(node) === "free")
            ? "Free-layout containers can't adopt a Flow layout together here: convert them one at a time."
            : "The containers use different displays (Block, Flex, Grid). Each keeps its own layout until you choose this. Afterwards they can be edited together."
        }
      />
    ));

  // SVG (Checkpoint 1.15.5) is rendered as its own standalone section,
  // OUTSIDE the shared InspectorProtectedStyleGroup below — unlike every
  // other bulk section here, it needs PARTIAL protection (Primitive
  // stays interactive even when protected; Fill/Stroke/Stroke Width
  // don't), so it owns its own internal protection wrapping instead
  // (see InspectorBulkSvgSection). Included in the "is there anything to
  // show" check below for the same reason Spacing is deliberately
  // excluded from it: SVG DOES have its own capability gate (unlike
  // Spacing), so its presence must count toward suppressing the "no
  // shared style controls" message.
  const hasAnySection =
    capabilityGatedSections.length > 0 || capabilities.supportsSvgSettings;

  // BC-17.4 (P-4): counter operations, compared per operation list by
  // definition id (Report 1 §4.11.5). Identical on every element: the real
  // editor, fanned out; otherwise an explicit Mixed panel.
  const countersOffered =
    selectionSubsectionAvailability(
      "counters",
      nodes.map((node, index) => ({ node, parent: parents[index] })),
    ).status === "applicable";
  const countersUniform = nodes.every(
    (node) => stableJson(node.counters) === stableJson(nodes[0].counters),
  );
  const countersSection =
    countersOffered &&
    (countersUniform ? (
      fanOut("counters", <InspectorCountersSection node={primary} />)
    ) : (
      <InspectorMixedSectionPanel
        key="counters"
        label="Counters"
        cssGroup="counters"
        description="The selected elements have different counter operations."
        actions={[
          {
            label: `Use ${primaryName}'s counters on all`,
            onSelect: () =>
              setElementsSettings(ids, "counters", primary.counters),
          },
          {
            label: "Remove counter operations on all",
            onSelect: () => setElementsSettings(ids, "counters", undefined),
          },
        ]}
        note="Each element keeps its own counter operations until you choose one of these. Afterwards they can be edited together."
      />
    ));
  const spacingSection = uniform("spacing") ? (
    fanOut("spacing", <InspectorSpacingSection node={primary} />)
  ) : (
    <InspectorBulkSpacingSection
      key="spacing"
      nodes={nodes}
      effective={effectiveViews}
    />
  );

  // BC-17.4: the same sections, organized into the unified categories.
  const entries = nodes.map((node, index) => ({
    node,
    parent: parents[index],
  }));
  // BC-17.6: a pseudo-element target's own sections (its generated content and the ::first-letter drop cap).
  const targetSections =
    stylingTarget === "element"
      ? []
      : [
          <InspectorGeneratedContentSection
            key="generatedContent"
            nodes={nodes}
          />,
          <InspectorDropCapSection
            key="dropCap"
            node={primary}
            nodes={nodes}
          />,
        ];
  const styleElements = [
    ...capabilityGatedSections,
    spacingSection,
    layoutSection,
    countersSection,
    ...targetSections,
  ].filter((element): element is ReactElement => isValidElement(element));
  const realEntries = selectedNodes.map((node, index) => ({
    node,
    parent: parents[index],
  }));
  // A section shows only if the edited target offers it on EVERY selected element.
  const targetOffers = (subsection: InspectorSubsectionId) =>
    realEntries.every(
      ({ node, parent }) =>
        targetSubsectionApplicability(subsection, node, parent, stylingTarget)
          .status === "applicable",
    );
  const subsections: StylingSubsection[] = styleElements.flatMap((element) => {
    const mapping = SECTION_KEYS[String(element.key)];
    if (
      !mapping ||
      stateSubsectionReason(mapping[0], stylingCondition === null) ||
      (stylingTarget !== "element" && !targetOffers(mapping[0]))
    )
      return [];
    return [{ id: mapping[0], groups: mapping[1], render: () => element }];
  });
  const shown = new Set(subsections.map((subsection) => subsection.id));
  const availabilityOf = (field: InspectorFieldDescriptor) =>
    fieldAvailability(
      field,
      entries,
      shown,
      realEntries
        .map(({ node, parent }) =>
          targetFieldReason(field, node, parent, stylingTarget),
        )
        .find((reason) => reason !== undefined) ??
        stateSubsectionReason(field.subsection, stylingCondition === null) ??
        stateFieldLimitReason(
          field.id,
          entries,
          stylingCondition,
          stylingTarget,
        ),
    );
  const fieldAllowList = selectedNodes[0]
    ? targetFieldAllowLists(selectedNodes[0], stylingTarget)
    : undefined;
  const modifiedOf = (groups: readonly StyleGroupKey[]) => {
    const authored = nodes.filter((node, index) =>
      hasAuthoredStyleGroups(node, groups, isFreeChild[index]),
    ).length;
    return authored === 0 ? "none" : authored === nodes.length ? "all" : "some";
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="flex flex-col gap-1.5 px-3 py-2">
        <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
          {describeSelection(nodes)}
        </p>
      </div>
      {!hasAnySection && (
        <div className="flex flex-col gap-1 px-3 py-4 text-center text-xs text-zinc-500 dark:text-zinc-400">
          <p>No shared style controls are available for this selection.</p>
        </div>
      )}
      {anyProtected && (
        <div
          role="status"
          className="mx-3 mb-2 flex items-start gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300"
        >
          <p>{protectionMessage}</p>
        </div>
      )}
      {capabilities.supportsSvgSettings && (
        <InspectorBulkSvgSection nodes={nodes} protections={protections} />
      )}
      <InspectorStylingFrame
        nodes={nodes}
        subsections={subsections}
        availabilityOf={availabilityOf}
        modifiedOf={modifiedOf}
        locked={anyProtected}
        wrapBody={(content) => (
          <InspectorProtectedStyleGroup protected={anyProtected}>
            <InspectorFieldAllowListProvider fields={fieldAllowList}>
              {content}
            </InspectorFieldAllowListProvider>
          </InspectorProtectedStyleGroup>
        )}
      />
    </div>
  );
}
