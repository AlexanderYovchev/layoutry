import { useCallback, useMemo, type ReactNode } from "react";
import { InspectorTextSection } from "@/features/inspector/components/InspectorTextSection";
import { InspectorTextDecorationSection } from "@/features/inspector/components/InspectorTextDecorationSection";
import { InspectorFontFeaturesSection } from "@/features/inspector/components/InspectorFontFeaturesSection";
import { InspectorTextShadowSection } from "@/features/inspector/components/InspectorTextShadowSection";
import { InspectorDirectionSection } from "@/features/inspector/components/InspectorDirectionSection";
import {
  InspectorAccessibilitySection,
  hasAccessibilityFields,
} from "@/features/inspector/components/InspectorAccessibilitySection";
import { InspectorAudioSection } from "@/features/inspector/components/InspectorAudioSection";
import { InspectorBackgroundSection } from "@/features/inspector/components/InspectorBackgroundSection";
import { InspectorBorderRadiusSection } from "@/features/inspector/components/InspectorBorderRadiusSection";
import { InspectorBorderSection } from "@/features/inspector/components/InspectorBorderSection";
import { InspectorBoxShadowSection } from "@/features/inspector/components/InspectorBoxShadowSection";
import { InspectorComponentProperties } from "@/features/inspector/components/InspectorComponentProperties";
import { InspectorCountersSection } from "@/features/inspector/components/InspectorCountersSection";
import { InspectorDisplaySection } from "@/features/inspector/components/InspectorDisplaySection";
import { InspectorFiltersSection } from "@/features/inspector/components/InspectorFiltersSection";
import { InspectorElementSummary } from "@/features/inspector/components/InspectorElementSummary";
import { InspectorFieldRow } from "@/features/inspector/components/InspectorFieldRow";
import { InspectorFlexChildSection } from "@/features/inspector/components/InspectorFlexChildSection";
import { InspectorFormControlSection } from "@/features/inspector/components/InspectorFormControlSection";
import { InspectorFreeGeometryFields } from "@/features/inspector/components/InspectorFreeGeometryFields";
import { InspectorGridChildSection } from "@/features/inspector/components/InspectorGridChildSection";
import { InspectorHeadingLevelSection } from "@/features/inspector/components/InspectorHeadingLevelSection";
import { InspectorIdentitySection } from "@/features/inspector/components/InspectorIdentitySection";
import { InspectorIframeSection } from "@/features/inspector/components/InspectorIframeSection";
import { InspectorInactiveStylingNotice } from "@/features/inspector/components/InspectorInactiveStylingNotice";
import { InspectorLanguageDirectionSection } from "@/features/inspector/components/InspectorLanguageDirectionSection";
import { InspectorVideoEmbedSection } from "@/features/inspector/components/InspectorVideoEmbedSection";
import { isVideoEmbedNode } from "@/features/editor/types/videoEmbed";
import { InspectorImageSection } from "@/features/inspector/components/InspectorImageSection";
import { InspectorInteractionsSection } from "@/features/inspector/components/InspectorInteractionsSection";
import { InspectorLayoutSection } from "@/features/inspector/components/InspectorLayoutSection";
import { InspectorLinkSection } from "@/features/inspector/components/InspectorLinkSection";
import { InspectorListSection } from "@/features/inspector/components/InspectorListSection";
import { InspectorNavigationLinksSection } from "@/features/inspector/components/InspectorNavigationLinksSection";
import { InspectorMediaSection } from "@/features/inspector/components/InspectorMediaSection";
import { InspectorOutlineSection } from "@/features/inspector/components/InspectorOutlineSection";
import { InspectorOptionSection } from "@/features/inspector/components/InspectorOptionSection";
import { InspectorPositionSection } from "@/features/inspector/components/InspectorPositionSection";
import { InspectorProgressSection } from "@/features/inspector/components/InspectorProgressSection";
import { InspectorProtectedStyleGroup } from "@/features/inspector/components/InspectorProtectedStyleGroup";
import { InspectorProtectionSection } from "@/features/inspector/components/InspectorProtectionSection";
import { InspectorSelectOptionsSection } from "@/features/inspector/components/InspectorSelectOptionsSection";
import { InspectorShapeSection } from "@/features/inspector/components/InspectorShapeSection";
import { InspectorSizeSection } from "@/features/inspector/components/InspectorSizeSection";
import { InspectorSpacingSection } from "@/features/inspector/components/InspectorSpacingSection";
import { InspectorStyleProtectionNotice } from "@/features/inspector/components/InspectorStyleProtectionNotice";
import {
  InspectorStylingFrame,
  type StylingSubsection,
} from "@/features/inspector/components/InspectorStylingFrame";
import { InspectorSvgDrawingModeSection } from "@/features/inspector/components/InspectorSvgDrawingModeSection";
import { InspectorSvgSection } from "@/features/inspector/components/InspectorSvgSection";
import { InspectorTableSection } from "@/features/inspector/components/InspectorTableSection";
import { InspectorTableSelectionSection } from "@/features/inspector/components/InspectorTableSelectionSection";
import { InspectorTransitionSection } from "@/features/inspector/components/InspectorTransitionSection";
import { InspectorTransformSection } from "@/features/inspector/components/InspectorTransformSection";
import { InspectorTypographySection } from "@/features/inspector/components/InspectorTypographySection";
import { InspectorVectorObjectSection } from "@/features/inspector/components/InspectorVectorObjectSection";
import { InspectorVideoSection } from "@/features/inspector/components/InspectorVideoSection";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import { isNavigationLinkContainer } from "@/features/editor/commands/navigationLinkCommands";
import { isPaginationNode } from "@/features/editor/types/pagination";
import { InspectorPaginationSection } from "@/features/inspector/components/InspectorPaginationSection";
import { InspectorPaginationChildNote } from "@/features/inspector/components/InspectorPaginationChildNote";
import { getElementCapabilities } from "@/features/editor/rules/elementCapabilities";
import {
  canOwnStyleLock,
  getStyleProtection,
} from "@/features/editor/rules/styleProtection";
import { getElementDisplayName } from "@/features/editor/utils/elementDisplayName";
import { findNodeById } from "@/features/editor/utils/findNodeById";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { StyleGroupKey } from "@/features/editor/types/styleClipboard";
import type { ContainerLayoutMode } from "@/features/editor/types/layout";
import type { FlowDisplayMode } from "@/features/editor/types/flowLayout";
import type { InspectorSubsectionId } from "@/features/inspector/types/inspectorCategories";
import type { InspectorFieldDescriptor } from "@/features/inspector/utils/inspectorFieldIndex";
import {
  fieldAvailability,
  stateFieldLimitReason,
  stateSubsectionReason,
  targetFieldAllowLists,
  targetFieldReason,
  targetSubsectionApplicability,
} from "@/features/inspector/utils/stylingAvailability";
import { InspectorFieldAllowListProvider } from "@/features/inspector/components/InspectorFieldAllowList";
import { InspectorGeneratedContentSection } from "@/features/inspector/components/InspectorGeneratedContentSection";
import { InspectorDropCapSection } from "@/features/inspector/components/InspectorDropCapSection";
import { projectNodeForCondition } from "@/features/editor/commands/stateStylingCommands";
import {
  selectStylingCondition,
  selectStylingTarget,
} from "@/features/editor/stores/useEditorStore";
import { hasAuthoredStyleGroups } from "@/features/inspector/utils/authoredStyleGroups";

interface InspectorNodeSummaryProps {
  node: EditorElementNode;
  parentId: string | null;
  /** The selected node's own parent's layoutMode — decides whether Width/Height reads from dimensions (Flow) or the Free geometry fields take over (Checkpoint 3.4.4). */
  parentLayoutMode: ContainerLayoutMode;
  /** The selected node's own parent's resolved flowLayout.display — decides whether the Flex or Grid child section renders (Checkpoint 3.5). Ignored while parentLayoutMode is "free". */
  parentFlowDisplay: FlowDisplayMode;
}

/** The single-selection subsections, each an existing Inspector section, in category order. */
const SUBSECTIONS: readonly {
  id: InspectorSubsectionId;
  groups: readonly StyleGroupKey[];
  render: (
    node: EditorElementNode,
    isFreeChild: boolean,
    inState: boolean,
    /** BC-17.7.C: the parent as the props describe it (subgrid, grid-item area names). */
    parent: EditorElementNode | undefined,
  ) => ReactNode;
}[] = [
  {
    id: "display",
    groups: ["display"],
    render: (node) => <InspectorDisplaySection node={node} />,
  },
  {
    id: "position",
    groups: ["position"],
    render: (node) => <InspectorPositionSection node={node} />,
  },
  {
    id: "layout",
    groups: ["layout"],
    render: (node, _isFreeChild, _inState, parent) => (
      <InspectorLayoutSection node={node} parent={parent} />
    ),
  },
  {
    id: "flexChild",
    groups: ["flexChild"],
    render: (node) => <InspectorFlexChildSection node={node} />,
  },
  {
    id: "gridChild",
    groups: ["gridChild"],
    render: (node, _isFreeChild, _inState, parent) => (
      <InspectorGridChildSection node={node} parent={parent} />
    ),
  },
  {
    id: "size",
    groups: ["size"],
    render: (node, isFreeChild, inState) => (
      <InspectorSizeSection
        node={node}
        isFreeChild={isFreeChild}
        stateMode={inState}
      />
    ),
  },
  {
    id: "media",
    groups: ["mediaFit"],
    render: (node) => <InspectorMediaSection node={node} />,
  },
  {
    id: "spacing",
    groups: ["spacing"],
    render: (node) => <InspectorSpacingSection node={node} />,
  },
  {
    id: "typography",
    groups: ["typography"],
    render: (node) => <InspectorTypographySection node={node} />,
  },
  // BC-17.7.B: the Stage B typography subsections (one or several elements).
  {
    id: "text",
    groups: ["typography"],
    render: (node) => <InspectorTextSection nodes={[node]} />,
  },
  {
    id: "textDecoration",
    groups: ["typography"],
    render: (node) => <InspectorTextDecorationSection nodes={[node]} />,
  },
  {
    id: "fontFeatures",
    groups: ["typography"],
    render: (node) => <InspectorFontFeaturesSection nodes={[node]} />,
  },
  {
    id: "textShadow",
    groups: ["typography"],
    render: (node) => <InspectorTextShadowSection nodes={[node]} />,
  },
  {
    id: "direction",
    groups: ["typography"],
    render: (node) => <InspectorDirectionSection nodes={[node]} />,
  },
  {
    id: "background",
    groups: ["background"],
    render: (node) => <InspectorBackgroundSection node={node} />,
  },
  {
    id: "border",
    groups: ["border"],
    render: (node) => <InspectorBorderSection node={node} />,
  },
  {
    id: "borderRadius",
    groups: ["borderRadius"],
    render: (node) => <InspectorBorderRadiusSection node={node} />,
  },
  {
    id: "outline",
    groups: ["outline"],
    render: (node) => <InspectorOutlineSection node={node} />,
  },
  {
    id: "boxShadow",
    groups: ["boxShadow"],
    render: (node) => <InspectorBoxShadowSection node={node} />,
  },
  {
    id: "filters",
    groups: ["filters"],
    render: (node) => <InspectorFiltersSection node={node} />,
  },
  {
    id: "shape",
    groups: ["shape"],
    render: (node) => <InspectorShapeSection node={node} />,
  },
  {
    id: "transform",
    groups: ["transform"],
    render: (node) => <InspectorTransformSection node={node} />,
  },
  {
    id: "transition",
    groups: ["transition"],
    render: (node) => <InspectorTransitionSection node={node} />,
  },
  {
    id: "counters",
    groups: ["counters"],
    render: (node) => <InspectorCountersSection node={node} />,
  },
  // BC-17.6: generated content (::before/::after/::marker) and the ::first-letter drop cap.
  {
    id: "generatedContent",
    groups: [],
    render: (node) => <InspectorGeneratedContentSection nodes={[node]} />,
  },
  {
    id: "dropCap",
    groups: ["typography"],
    render: (node) => <InspectorDropCapSection node={node} />,
  },
];

/**
 * The single-selection Inspector (BC-17.4 unified frame, O3; BC-17.1.3
 * Report 1 §7), in one scrolling panel:
 *
 * 1. Header: the element's name and type, its ids, a Free child's X/Y,
 *    Protection (Lock child styles) and the style-lock notice.
 * 2. Component properties: everything that is content, behaviour or
 *    semantics — Identity, the component-specific sections (media, links,
 *    headings, lists, navigation, Pagination, tables, options, form
 *    controls, SVG), then Accessibility, Language & direction and
 *    Interactions. None of these is CSS: none is on the CSS clipboard, in
 *    a styling reset or under a style lock.
 * 3. Styling (InspectorStylingFrame): target/state selectors, property
 *    search, Reset all styling, the inactive-styling notice, and the CSS
 *    categories, each holding the existing sections re-homed unchanged.
 *
 * Every section is shown under exactly the conditions it was before
 * (subsectionApplicability is the same set of rules), and while a vector
 * object is selected inside an SVG the styling block stays retracted (it
 * would style the outer SVG box, not the selected shape — Checkpoint
 * 1.15.6).
 */
export function InspectorNodeSummary({
  node,
  parentId,
  parentLayoutMode,
  parentFlowDisplay,
}: InspectorNodeSummaryProps) {
  const isFreeChild = parentLayoutMode === "free";

  // Parent Style Protection (Checkpoint 1.15.3): STYLE sections render
  // visible-but-disabled under a lock; component properties stay editable.
  const documentModel = useEditorStore((state) => state.document);
  const protection = getStyleProtection(documentModel, node.id);
  // The parent as the props describe it (its layout mode and Flow display are this component's contract).
  const storedParent = parentId
    ? findNodeById(documentModel, parentId)
    : undefined;
  const parent: EditorElementNode | undefined = useMemo(
    () =>
      parentId
        ? {
            ...(storedParent ?? { id: parentId, tag: "div" }),
            layoutMode: parentLayoutMode,
            flowLayout: {
              ...storedParent?.flowLayout,
              display: parentFlowDisplay,
            },
          }
        : undefined,
    [parentId, storedParent, parentLayoutMode, parentFlowDisplay],
  );

  const svgEditingNodeId = useEditorStore((state) => state.svgEditingNodeId);
  const selectedSvgObjectIds = useEditorStore(
    (state) => state.selectedSvgObjectIds,
  );
  const isEditingThisSvg = svgEditingNodeId === node.id;
  const hasVectorObjectSelection =
    isEditingThisSvg && selectedSvgObjectIds.length > 0;
  const capabilities = getElementCapabilities(node.tag);
  const isRoot = node.id === documentModel.id;

  // BC-17.5: the styling sections show (and write) the active state's rule; component properties stay on the real node.
  const condition = useEditorStore(selectStylingCondition);
  // BC-17.6: and the styling target (Element or a pseudo-element): the sections show (and write) that target's rule.
  const target = useEditorStore(selectStylingTarget);
  const inState = condition !== null;
  const projected = inState || target !== "element";
  const viewNode = useMemo(
    () =>
      projected ? projectNodeForCondition(node, condition ?? {}, target) : node,
    [node, condition, target, projected],
  );
  const subsections: StylingSubsection[] = useMemo(
    () =>
      SUBSECTIONS.filter(
        (entry) =>
          targetSubsectionApplicability(entry.id, node, parent, target)
            .status === "applicable" &&
          !stateSubsectionReason(entry.id, !inState),
      ).map((entry) => ({
        id: entry.id,
        groups: entry.groups,
        render: () =>
          entry.render(
            viewNode,
            isFreeChild && target === "element",
            projected,
            parent,
          ),
      })),
    [node, viewNode, parent, isFreeChild, inState, target, projected],
  );
  const shown = useMemo(
    () => new Set(subsections.map((subsection) => subsection.id)),
    [subsections],
  );
  const entries = useMemo(() => [{ node, parent }], [node, parent]);
  const availabilityOf = useCallback(
    (field: InspectorFieldDescriptor) =>
      fieldAvailability(
        field,
        entries,
        shown,
        targetFieldReason(field, node, parent, target) ??
          stateSubsectionReason(field.subsection, !inState) ??
          stateFieldLimitReason(field.id, entries, condition, target),
      ),
    [entries, shown, inState, condition, node, parent, target],
  );
  const fieldAllowList = useMemo(
    () => targetFieldAllowLists(node, target),
    [node, target],
  );
  const modifiedOf = useCallback(
    (groups: readonly StyleGroupKey[]) =>
      hasAuthoredStyleGroups(viewNode, groups, isFreeChild) ? "all" : "none",
    [viewNode, isFreeChild],
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <InspectorElementSummary
        name={getElementDisplayName(node)}
        tag={node.tag}
      />
      <div className="flex flex-col gap-1.5 px-3 py-2">
        <InspectorFieldRow label="Node ID" value={node.id} />
        {parentId && <InspectorFieldRow label="Parent ID" value={parentId} />}
        {isFreeChild && (
          <InspectorProtectedStyleGroup protected={protection.protected}>
            <InspectorFreeGeometryFields node={node} />
          </InspectorProtectedStyleGroup>
        )}
      </div>
      {canOwnStyleLock(node.tag) && <InspectorProtectionSection node={node} />}
      <InspectorStyleProtectionNotice protection={protection} />

      <InspectorComponentProperties>
        <InspectorIdentitySection node={node} />
        {node.tag === "img" && <InspectorImageSection node={node} />}
        {node.tag === "video" && <InspectorVideoSection node={node} />}
        {node.tag === "audio" && <InspectorAudioSection node={node} />}
        {node.tag === "progress" && <InspectorProgressSection node={node} />}
        {node.tag === "iframe" &&
          (isVideoEmbedNode(node) ? (
            <InspectorVideoEmbedSection node={node} />
          ) : (
            <InspectorIframeSection node={node} />
          ))}
        {capabilities.supportsSvgSettings && !isEditingThisSvg && (
          <InspectorSvgSection node={node} protection={protection} />
        )}
        {capabilities.supportsSvgSettings && isEditingThisSvg && (
          <InspectorSvgDrawingModeSection />
        )}
        {hasVectorObjectSelection && (
          <InspectorVectorObjectSection
            svgNode={node}
            objectIds={selectedSvgObjectIds}
            protection={protection}
          />
        )}
        <InspectorPaginationChildNote node={node} parentId={parentId} />
        {capabilities.supportsHref && <InspectorLinkSection node={node} />}
        {capabilities.supportsHeadingLevel && (
          <InspectorHeadingLevelSection node={node} />
        )}
        {(node.tag === "ul" || node.tag === "ol") && (
          <InspectorListSection node={node} />
        )}
        {isNavigationLinkContainer(node) && (
          <InspectorNavigationLinksSection node={node} />
        )}
        {isPaginationNode(node) && <InspectorPaginationSection node={node} />}
        {node.tag === "table" && <InspectorTableSection node={node} />}
        {(node.tag === "table" || node.tag === "tr") && (
          <InspectorTableSelectionSection node={node} />
        )}
        {node.tag === "option" && (
          <InspectorOptionSection node={node} parentId={parentId} />
        )}
        {capabilities.supportsFormControl && (
          <InspectorFormControlSection node={node} />
        )}
        {node.tag === "select" && <InspectorSelectOptionsSection node={node} />}
        {hasAccessibilityFields(node) && (
          <InspectorAccessibilitySection node={node} />
        )}
        {!isRoot && node.tag !== "svg" && (
          <InspectorLanguageDirectionSection node={node} />
        )}
        {!isRoot && <InspectorInteractionsSection node={node} />}
      </InspectorComponentProperties>

      {!hasVectorObjectSelection && (
        <InspectorStylingFrame
          nodes={entries.map((entry) => entry.node)}
          subsections={subsections}
          availabilityOf={availabilityOf}
          modifiedOf={modifiedOf}
          locked={protection.protected}
          notices={<InspectorInactiveStylingNotice node={node} />}
          wrapBody={(content) => (
            <InspectorProtectedStyleGroup protected={protection.protected}>
              <InspectorFieldAllowListProvider fields={fieldAllowList}>
                {content}
              </InspectorFieldAllowListProvider>
            </InspectorProtectedStyleGroup>
          )}
        />
      )}
    </div>
  );
}
