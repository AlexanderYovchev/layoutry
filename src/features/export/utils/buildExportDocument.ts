import type { CSSProperties } from "react";
import { isNavigableLink, resolveAccessibilityAttributes, resolveDerivedAccessibilityAttributes } from "@/features/editor/rules/accessibilityAttributes";
import { hasDefaultTypographyBridge } from "@/features/editor/rules/typographyRules";
import {
  changesGridItemAlignment,
  compileBaseDeclarations,
  compileKeyframes,
  compileNodeStyle,
  DOCUMENT_DEFAULT_STYLE_IDS,
  hasInnerMediaElement,
  printStyleRule,
  referencedKeyframes,
  resolveDialogAccessibleDescription,
  resolveDialogAccessibleName,
  resolveNodeStyleRecipe,
  validatedDeclarations,
  type CssDeclaration,
  type DocumentDefaultStyleId,
  type ElementStyleContext,
  type NodeStyleRecipe,
  type StyleDiagnostic,
} from "@/features/canvas";
import { counterCssIdentifiers } from "@/features/editor/types/counters";
import { canParentAcceptChild } from "@/features/editor/rules/insertionRules";
import { editorElementNodeSchema } from "@/features/editor/schemas/editorDocumentSchema";
import { getFlowLayoutSettings, parentGridItemAlignmentOf } from "@/features/editor/types/flowLayout";
import { getInputType } from "@/features/editor/types/input";
import { getInteractions } from "@/features/editor/types/interactions";
import { getLayoutMode } from "@/features/editor/types/layout";
import { getLinkHref } from "@/features/editor/types/link";
import { getInitialPreviewVisibility } from "@/features/editor/types/previewVisibility";
import { getProgressMax, getProgressValue } from "@/features/editor/types/progress";
import { getSelectedOptionValue } from "@/features/editor/types/select";
import { DEFAULT_SVG_FILL, formatSvgViewBox, getSvgKind, resolveSvgFill, resolveSvgStroke, resolveSvgStrokeWidth, resolveSvgViewBox } from "@/features/editor/types/svg";
import { hasSvgScene, resolveSvgScene, type SvgVectorObject } from "@/features/editor/types/svgScene";
import { getEffectiveAutoplay, getMediaControls } from "@/features/editor/types/video";
import { isVideoEmbedNode } from "@/features/editor/types/videoEmbed";
import { EXPORTED_PAGE_ORIGIN, resolveIframeSourcePolicy } from "@/lib/iframeSandbox";
import { resolveVideoEmbedPlayerConfig } from "@/lib/videoEmbed/videoEmbedPlayerConfig";
import { formatSvgPoints, pathCommandsToD } from "@/features/editor/utils/svgObjectGeometry";
import { SVG_CIRCLE_GEOMETRY, SVG_RECTANGLE_GEOMETRY, SVG_STAR_POINTS, SVG_TRIANGLE_POINTS } from "@/features/editor/utils/svgPrimitiveGeometry";
// Deep import by necessity: the project feature's index.ts also re-exports
// React components, which a pure, DOM-free generator must not load.
import { DEFAULT_PROJECT_LIMITS, type ProjectLimits } from "@/features/project/rules/projectLimits";
import type { EditorElementNode } from "@/features/editor/types/document";
import type { ContainerLayoutMode } from "@/features/editor/types/layout";
import type { FlowDisplayMode, ParentGridItemAlignment } from "@/features/editor/types/flowLayout";
import type { ExportDiagnostic, ExportDiagnosticCode, ExportDiagnosticSeverity } from "@/features/export/types/exportDiagnostic";
import type { ExportAsset, ExportAttribute, ExportDocument, ExportElement, ExportInteraction, ExportNode, ExportStyleRule } from "@/features/export/types/exportIr";
import { buildExportBehaviors } from "@/features/export/utils/buildExportBehaviors";
import { stripNullCharacters } from "@/features/export/utils/escapeMarkup";
import { checkExportUrl, type ExportUrlContext } from "@/features/export/utils/exportUrlPolicy";
import { createEmbeddedImagePackager, type EmbeddedImagePackager } from "@/features/export/utils/packageEmbeddedImages";
import { isExportableColor } from "@/features/canvas/styling/cssValueSafety";

/*
 * Builds the Export IR from an authored document (EXPORT-1.2). It mirrors
 * DocumentNodeRenderer's traversal — the same parent layout context, the
 * same tag families and the same shared style recipes — rendering the
 * page as it appears in Preview, minus everything editor-only (data-node-*
 * attributes, drag/selection state, placeholder icons, media interaction
 * shields, editing affordances). Pure: no DOM, no React runtime, no store.
 */

const CONTAINER_TAGS: ReadonlySet<string> = new Set(["div", "section", "ul", "ol", "header", "nav", "main", "article", "aside", "footer", "form", "label", "fieldset", "figure"]);
const TEXT_TAGS: ReadonlySet<string> = new Set(["h1", "h2", "h3", "h4", "h5", "h6", "p", "li", "legend", "figcaption", "a", "button"]);
const TABLE_STRUCTURE_TAGS: ReadonlySet<string> = new Set(["thead", "tbody", "tfoot", "tr"]);
const TABLE_CELL_TAGS: ReadonlySet<string> = new Set(["th", "td", "caption"]);
const RESERVED_CLASS_PREFIX = "ly-";

interface Placement {
  parentLayoutMode: ContainerLayoutMode;
  parentFlowDisplay: FlowDisplayMode;
  /** BC-17.7.C: the parent Grid's item alignment (see ElementStyleContext.parentGridItems). */
  parentGridItems?: ParentGridItemAlignment;
}

interface BuildState {
  nextIndex: number;
  diagnostics: ExportDiagnostic[];
  usedDefaults: Set<DocumentDefaultStyleId>;
  htmlIds: Map<string, string>;
  interactions: ExportInteraction[];
  assets: ExportAsset[];
  nodeIds: ReadonlySet<string>;
  /** Checks every embedded raster image (BC-07.3/07.4); with `packageImages` its files are exported too. */
  packager: EmbeddedImagePackager;
  /** BC-07.3: write valid embedded images as files in assets/ ("separate" exports). */
  packageImages: boolean;
  /** BC-17.3: each node's parent and placement, for the shared compiler. */
  placements: Map<string, { parent: EditorElementNode | undefined; placement: Placement }>;
  /** BC-17.3: document counter definition id → printed identifier. */
  counterIdentifiers: ReadonlyMap<string, string>;
  /** BC-17.3: node id → its exported element, and its genuine inner media element. */
  elements: Map<string, ExportElement>;
  innerElements: Map<string, ExportElement>;
}

export interface BuildExportOptions {
  /**
   * BC-07.3: write embedded PNG/JPEG/GIF/WebP images as files in assets/
   * and reference them by relative path. Off by default, which keeps every
   * source exactly as authored (a single-file export must stay complete).
   */
  packageImages?: boolean;
}

export type BuildExportDocumentResult =
  | { ok: true; document: ExportDocument }
  | { ok: false; diagnostics: ExportDiagnostic[] };

function report(state: { diagnostics: ExportDiagnostic[] }, severity: ExportDiagnosticSeverity, code: ExportDiagnosticCode, message: string, nodeId?: string, property?: string) {
  state.diagnostics.push({ code, severity, message, ...(nodeId !== undefined ? { nodeId } : {}), ...(property !== undefined ? { property } : {}) });
}

/** Iterative size/depth scan, run before anything recursive touches untrusted input. */
function checkLimits(document: EditorElementNode, limits: ProjectLimits): ExportDiagnostic[] {
  const diagnostics: ExportDiagnostic[] = [];
  const stack: Array<[unknown, number]> = [[document, 1]];
  let count = 0;
  while (stack.length > 0) {
    const [node, depth] = stack.pop() ?? [undefined, 0];
    count++;
    if (count > limits.maxElementNodes) {
      report({ diagnostics }, "error", "document-too-large", `The document has more than ${limits.maxElementNodes} elements, the most a project may contain.`);
      return diagnostics;
    }
    if (depth > limits.maxElementDepth) {
      report({ diagnostics }, "error", "document-too-deep", `Elements are nested more than ${limits.maxElementDepth} levels deep, the most a project may contain.`);
      return diagnostics;
    }
    const children = typeof node === "object" && node !== null && "children" in node ? node.children : undefined;
    if (Array.isArray(children)) for (const child of children) stack.push([child, depth + 1]);
  }
  return diagnostics;
}

function collectNodeIds(document: EditorElementNode): Set<string> {
  const ids = new Set<string>();
  const stack = [document];
  for (let node = stack.pop(); node; node = stack.pop()) {
    ids.add(node.id);
    if (node.children) stack.push(...node.children);
  }
  return ids;
}

function checkedUrl(state: BuildState, nodeId: string, property: string, url: string | undefined, context: ExportUrlContext): string | undefined {
  if (url === undefined || url === "") return undefined;
  const check = checkExportUrl(url, context);
  if (check.ok && check.kind === "data" && context === "image") {
    const packaged = state.packager.packageUrl(check.url);
    // BC-07.4: an embedded PNG/JPEG/GIF/WebP whose data isn't a valid image
    // never passes silently. Separate files can't turn it into a file, and
    // keeping it would ship a broken image in a "portable" site, so the
    // export is refused. A single HTML file keeps the source exactly as
    // authored (as before BC-07; an image source can't run script), with a
    // warning that it will show as a broken image.
    if (packaged.kind === "rejected") {
      if (state.packageImages) {
        report(state, "error", "embedded-image-invalid", `The embedded image in ${property} can't be exported as a file because ${packaged.reason}. Replace or remove this image, then export again.`, nodeId, property);
        return undefined;
      }
      report(state, "warning", "embedded-image-invalid", `The embedded image in ${property} isn't a valid image (${packaged.reason}). It was exported as it is, and browsers will show it as a broken image. Replace or remove this image.`, nodeId, property);
    } else if (packaged.kind === "packaged" && state.packageImages) {
      state.assets.push({ nodeId, property, url: packaged.path, kind: "packaged" });
      if (packaged.mismatch)
        report(state, "info", "embedded-image-type-mismatch", `The embedded image in ${property} says it is ${packaged.mismatch.declared}, but its data is ${packaged.mismatch.actual}; it was exported as ${packaged.path}.`, nodeId, property);
      return packaged.path;
    }
  }
  if (check.ok) {
    if (check.kind !== "fragment") state.assets.push({ nodeId, property, url: check.url, kind: check.kind });
    if (check.kind === "relative") {
      report(state, "info", "relative-url", `"${url}" is a relative path; the file it points to must be published next to the exported page.`, nodeId, property);
    }
    return check.url;
  }
  if (check.reason === "non-portable") {
    report(state, "warning", "non-portable-url", `The ${check.scheme}: URL in ${property} only exists inside this editor session, so it was not exported.`, nodeId, property);
  } else {
    report(state, "warning", "unsafe-url", `The ${check.scheme ?? ""}: URL in ${property} is not allowed in exported pages, so it was not exported.`, nodeId, property);
  }
  return undefined;
}

function reportStyle(state: BuildState): (diagnostic: StyleDiagnostic) => void {
  return (diagnostic) => report(state, diagnostic.severity, diagnostic.code, diagnostic.message, diagnostic.nodeId, diagnostic.property);
}

/** The export's URL policy for background images, for the shared compiler. */
function resolveUrl(state: BuildState): (nodeId: string, property: string, url: string) => string | undefined {
  return (nodeId, property, url) => checkedUrl(state, nodeId, property, url, "image");
}

/**
 * BC-17.3: the element's own validated declarations, from the SAME shared
 * compiler the Canvas and Preview use (value validation, url() policy and
 * the BC-17.2 foundation fields). An inner media element carries only its
 * recipe's inner style.
 */
function exportDeclarations(state: BuildState, node: EditorElementNode, style: CSSProperties, inner: boolean): CssDeclaration[] {
  const declarations = inner
    ? validatedDeclarations(node.id, style, reportStyle(state), resolveUrl(state))
    : (() => {
        const context = state.placements.get(node.id);
        return compileBaseDeclarations(
          node,
          context?.parent,
          style,
          { parentLayoutMode: context?.placement.parentLayoutMode ?? "flow", isPreview: true, counterIdentifiers: state.counterIdentifiers },
          reportStyle(state),
          resolveUrl(state),
        );
      })();
  return declarations.map(([property, value]) => [property, value]);
}

/** The authored HTML id and class tokens, validated — applied to the node's genuine element. */
function identity(state: BuildState, node: EditorElementNode): { attributes: ExportAttribute[]; classNames: string[] } {
  const attributes: ExportAttribute[] = [];
  if (node.htmlId !== undefined && node.htmlId !== "") {
    if (/\s/.test(node.htmlId)) {
      report(state, "warning", "invalid-html-id", `"${node.htmlId}" contains whitespace, which an HTML id cannot, so it was not exported.`, node.id, "id");
    } else if (node.htmlId.startsWith(RESERVED_CLASS_PREFIX)) {
      // Generated ids (aria-controls targets) share the reserved prefix.
      report(state, "warning", "invalid-html-id", `The id "${node.htmlId}" uses the "${RESERVED_CLASS_PREFIX}" prefix reserved for generated ids, so it was not exported.`, node.id, "id");
    } else {
      const firstOwner = state.htmlIds.get(node.htmlId);
      if (firstOwner === undefined) state.htmlIds.set(node.htmlId, node.id);
      else report(state, "warning", "duplicate-html-id", `The id "${node.htmlId}" is used by more than one element; ids must be unique in a page.`, node.id, "id");
      attributes.push({ name: "id", value: node.htmlId });
    }
  }
  const classNames: string[] = [];
  for (const token of (node.className ?? "").split(/\s+/)) {
    if (token === "") continue;
    if (token.startsWith(RESERVED_CLASS_PREFIX)) {
      report(state, "warning", "reserved-class-name", `The class "${token}" uses the "${RESERVED_CLASS_PREFIX}" prefix reserved for generated classes, so it was not exported.`, node.id, "class");
      continue;
    }
    classNames.push(token);
  }
  // BC-09.2: generic accessibility fields, exactly as the Preview renders them.
  for (const [name, value] of resolveAccessibilityAttributes(node, { nativeDisabled: true })) attributes.push({ name, value });
  // BC-17.4: the HTML dir attribute (content semantics, P-2), exactly as the Canvas and Preview render it (not on svg: SVG text uses its own direction).
  if (node.dir !== undefined && node.tag !== "svg") attributes.push({ name: "dir", value: node.dir });
  return { attributes, classNames };
}

function text(state: BuildState, node: EditorElementNode, value: string | undefined): ExportNode[] {
  if (value === undefined || value === "") return [];
  const { text: stripped, changed } = stripNullCharacters(value);
  if (changed) report(state, "info", "control-characters-removed", "NUL characters were removed from the text.", node.id);
  return [{ kind: "text", text: stripped }];
}

function attribute(name: string, value: string | number | boolean | undefined): ExportAttribute[] {
  if (value === undefined || value === false) return [];
  return [{ name, value: value === true ? true : String(value) }];
}

function makeElement(
  state: BuildState,
  node: EditorElementNode,
  tag: string,
  styleKey: string,
  recipe: { defaults: readonly DocumentDefaultStyleId[]; style: CSSProperties },
  attributes: ExportAttribute[],
  classNames: string[],
  children: ExportNode[],
  inner = false,
): ExportElement {
  for (const id of recipe.defaults) state.usedDefaults.add(id);
  const element: ExportElement = {
    kind: "element",
    tag,
    sourceNodeId: node.id,
    styleKey,
    defaultStyles: [...recipe.defaults],
    declarations: exportDeclarations(state, node, recipe.style, inner),
    attributes,
    authoredClassNames: classNames,
    children,
  };
  (inner ? state.innerElements : state.elements).set(node.id, element);
  return element;
}

function svgPaint(state: BuildState, nodeId: string, name: "fill" | "stroke", value: string | undefined): ExportAttribute[] {
  if (value === undefined) return [];
  if (value === "none" || isExportableColor(value)) return [{ name, value }];
  report(state, "warning", "invalid-svg-paint", `"${value}" is not a valid SVG ${name} color, so it was not exported.`, nodeId, name);
  return [];
}

/** The SVG's vector content, exactly as SvgElement / SvgVectorObjectRenderer draw it outside edit mode. */
function svgContent(state: BuildState, node: EditorElementNode, styleKey: string): ExportElement[] {
  const shape = (tag: string, index: number, attributes: ExportAttribute[]): ExportElement => ({
    kind: "element",
    tag,
    sourceNodeId: node.id,
    styleKey: `${styleKey}-shape-${index}`,
    defaultStyles: [],
    declarations: [],
    attributes,
    authoredClassNames: [],
    children: [],
  });
  if (hasSvgScene(node)) {
    return resolveSvgScene(node).objects.map((object: SvgVectorObject, index) => {
      const presentation = [...svgPaint(state, node.id, "fill", object.fill ?? "none"), ...(object.stroke ? [...svgPaint(state, node.id, "stroke", object.stroke), ...attribute("stroke-width", object.strokeWidth ?? 1)] : [])];
      switch (object.type) {
        case "rect":
          return shape("rect", index, [...attribute("x", object.x), ...attribute("y", object.y), ...attribute("width", object.width), ...attribute("height", object.height), ...presentation]);
        case "ellipse":
          return shape("ellipse", index, [...attribute("cx", object.cx), ...attribute("cy", object.cy), ...attribute("rx", object.rx), ...attribute("ry", object.ry), ...presentation]);
        case "line":
          // A fill-only line is invisible, so it always gets a stroke (SvgVectorObjectRenderer).
          return shape("line", index, [...attribute("x1", object.x1), ...attribute("y1", object.y1), ...attribute("x2", object.x2), ...attribute("y2", object.y2), ...svgPaint(state, node.id, "stroke", object.stroke ?? DEFAULT_SVG_FILL), ...attribute("stroke-width", object.strokeWidth ?? 1)]);
        case "polygon":
          return shape("polygon", index, [...attribute("points", formatSvgPoints(object.points)), ...presentation]);
        case "path":
          return shape("path", index, [...attribute("d", pathCommandsToD(object.commands)), ...presentation]);
      }
    });
  }
  const stroke = resolveSvgStroke(node);
  const presentation = [...svgPaint(state, node.id, "fill", resolveSvgFill(node)), ...(stroke ? [...svgPaint(state, node.id, "stroke", stroke), ...attribute("stroke-width", resolveSvgStrokeWidth(node))] : [])];
  switch (getSvgKind(node)) {
    case "rectangle":
      return [shape("rect", 0, [...attribute("x", SVG_RECTANGLE_GEOMETRY.x), ...attribute("y", SVG_RECTANGLE_GEOMETRY.y), ...attribute("width", SVG_RECTANGLE_GEOMETRY.width), ...attribute("height", SVG_RECTANGLE_GEOMETRY.height), ...presentation])];
    case "circle":
      return [shape("circle", 0, [...attribute("cx", SVG_CIRCLE_GEOMETRY.cx), ...attribute("cy", SVG_CIRCLE_GEOMETRY.cy), ...attribute("r", SVG_CIRCLE_GEOMETRY.r), ...presentation])];
    case "triangle":
      return [shape("polygon", 0, [...attribute("points", SVG_TRIANGLE_POINTS), ...presentation])];
    case "star":
      return [shape("polygon", 0, [...attribute("points", SVG_STAR_POINTS), ...presentation])];
  }
}

function childPlacement(node: EditorElementNode): Placement {
  const layoutMode = getLayoutMode(node);
  // A Free container's retained flowLayout must never reach its children
  // (see DocumentNodeRenderer): Free children are positioned by freeLayout.
  const parentFlowDisplay = layoutMode === "free" ? "block" : getFlowLayoutSettings(node).display;
  const parentGridItems = parentFlowDisplay === "grid" ? parentGridItemAlignmentOf(node) : undefined;
  return { parentLayoutMode: layoutMode, parentFlowDisplay, ...(parentGridItems ? { parentGridItems } : {}) };
}

function buildChildren(state: BuildState, node: EditorElementNode): ExportNode[] {
  const placement = childPlacement(node);
  const children: ExportNode[] = [];
  for (const child of node.children ?? []) {
    if (node.tag !== "page" && !canParentAcceptChild(node.tag, child.tag)) {
      report(state, "warning", "invalid-nesting", `A <${child.tag}> inside a <${node.tag}> is not a structure the editor creates; it was exported as authored.`, child.id);
    }
    const element = buildNode(state, child, placement, node);
    // BC-09.4: attributes derived from the parent component (a Pagination ellipsis is aria-hidden), as in Preview.
    for (const [name, value] of resolveDerivedAccessibilityAttributes(child, node)) element.attributes.push({ name, value });
    children.push(element);
  }
  return children;
}

function ignoreChildren(state: BuildState, node: EditorElementNode) {
  if (node.children && node.children.length > 0) {
    report(state, "warning", "ignored-children", `<${node.tag}> elements cannot contain other elements, so ${node.children.length} child element(s) were not exported (the Canvas does not render them either).`, node.id);
  }
}

function buildSelect(state: BuildState, node: EditorElementNode, styleKey: string, context: ElementStyleContext): ExportElement {
  const own = identity(state, node);
  const selectedValue = getSelectedOptionValue(node);
  let selectionApplied = false;
  const options: ExportNode[] = [];
  for (const child of node.children ?? []) {
    if (child.tag !== "option") {
      report(state, "warning", "invalid-nesting", `A <${child.tag}> inside a <select> is not a structure the editor creates; it was exported as authored.`, child.id);
      options.push(buildNode(state, child, childPlacement(node), node));
      continue;
    }
    const optionKey = `node-${state.nextIndex++}`;
    state.placements.set(child.id, { parent: node, placement: childPlacement(node) });
    const optionIdentity = identity(state, child);
    // The Canvas sets select.value to the selected option's value, which
    // selects the FIRST option carrying that value — mirrored here.
    const isSelected = !selectionApplied && selectedValue !== undefined && (child.value ?? child.text ?? "") === selectedValue;
    if (isSelected) selectionApplied = true;
    options.push(
      makeElement(state, child, "option", optionKey, resolveNodeStyleRecipe(child, context), [...optionIdentity.attributes, ...attribute("value", child.value), ...attribute("selected", isSelected)], optionIdentity.classNames, text(state, child, child.text)),
    );
    ignoreChildren(state, child);
  }
  return makeElement(state, node, "select", styleKey, resolveNodeStyleRecipe(node, context), [...own.attributes, ...attribute("name", node.name)], own.classNames, options);
}

function buildMediaFrame(
  state: BuildState,
  node: EditorElementNode,
  styleKey: string,
  recipe: NodeStyleRecipe,
  inner: { tag: string; attributes: ExportAttribute[] } | undefined,
): ExportElement {
  const children: ExportNode[] = [];
  if (inner) {
    const own = identity(state, node);
    children.push(makeElement(state, node, inner.tag, `${styleKey}-media`, { defaults: [], style: recipe.innerStyle ?? {} }, [...own.attributes, ...inner.attributes], own.classNames, [], true));
  }
  ignoreChildren(state, node);
  // The outer frame is a layout box only: the authored id/class belong to the genuine inner element.
  return makeElement(state, node, "div", styleKey, recipe, [], [], children);
}

function buildElement(state: BuildState, node: EditorElementNode, styleKey: string, context: ElementStyleContext): ExportElement {
  const { tag } = node;

  if (tag === "page") return makeElement(state, node, "div", styleKey, resolveNodeStyleRecipe(node, context), [], [], buildChildren(state, node));
  if (tag === "body") return makeElement(state, node, "div", styleKey, resolveNodeStyleRecipe(node, context), [], [], buildChildren(state, node));

  if (CONTAINER_TAGS.has(tag)) {
    const own = identity(state, node);
    return makeElement(state, node, tag, styleKey, resolveNodeStyleRecipe(node, context), own.attributes, own.classNames, buildChildren(state, node));
  }

  if (TEXT_TAGS.has(tag)) {
    const own = identity(state, node);
    const extra: ExportAttribute[] = [];
    // A disabled or current-page link has no href at all (BC-09.2), so it can't navigate without JavaScript.
    if (tag === "a" && isNavigableLink(node)) extra.push({ name: "href", value: checkedUrl(state, node.id, "href", getLinkHref(node), "link") ?? "#" });
    if (tag === "button") extra.push({ name: "type", value: "button" });
    ignoreChildren(state, node);
    return makeElement(state, node, tag, styleKey, resolveNodeStyleRecipe(node, context), [...own.attributes, ...extra], own.classNames, text(state, node, node.text));
  }

  if (tag === "input") {
    const own = identity(state, node);
    ignoreChildren(state, node);
    const attributes = [
      ...own.attributes,
      { name: "type", value: getInputType(node) },
      ...attribute("name", node.name),
      ...attribute("placeholder", node.placeholder),
      ...attribute("value", node.value),
      ...attribute("checked", node.checked === true),
    ];
    return makeElement(state, node, "input", styleKey, resolveNodeStyleRecipe(node, context), attributes, own.classNames, []);
  }

  if (tag === "textarea") {
    const own = identity(state, node);
    ignoreChildren(state, node);
    const attributes = [...own.attributes, ...attribute("name", node.name), ...attribute("placeholder", node.placeholder)];
    return makeElement(state, node, "textarea", styleKey, resolveNodeStyleRecipe(node, context), attributes, own.classNames, text(state, node, node.value));
  }

  if (tag === "select") return buildSelect(state, node, styleKey, context);

  if (tag === "table") {
    const own = identity(state, node);
    return makeElement(state, node, "table", styleKey, resolveNodeStyleRecipe(node, context), own.attributes, own.classNames, buildChildren(state, node));
  }

  if (TABLE_STRUCTURE_TAGS.has(tag)) {
    const own = identity(state, node);
    return makeElement(state, node, tag, styleKey, resolveNodeStyleRecipe(node, context), own.attributes, own.classNames, buildChildren(state, node));
  }

  if (TABLE_CELL_TAGS.has(tag)) {
    const own = identity(state, node);
    ignoreChildren(state, node);
    return makeElement(state, node, tag, styleKey, resolveNodeStyleRecipe(node, context), own.attributes, own.classNames, text(state, node, node.text));
  }

  if (tag === "option") {
    // Only reachable for an option outside a <select> (buildSelect handles the normal case).
    const own = identity(state, node);
    return makeElement(state, node, "option", styleKey, resolveNodeStyleRecipe(node, context), [...own.attributes, ...attribute("value", node.value)], own.classNames, text(state, node, node.text));
  }

  if (tag === "hr" || tag === "progress") {
    const own = identity(state, node);
    ignoreChildren(state, node);
    const extra = tag === "progress" ? [...attribute("value", getProgressValue(node)), ...attribute("max", getProgressMax(node))] : [];
    return makeElement(state, node, tag, styleKey, resolveNodeStyleRecipe(node, context), [...own.attributes, ...extra], own.classNames, []);
  }

  if (tag === "img") {
    const src = checkedUrl(state, node.id, "src", node.src, "image");
    if (src === undefined && !node.src) report(state, "warning", "missing-media-source", "The image has no source, so its exported frame is empty (the Canvas shows a placeholder icon there).", node.id, "src");
    // alt mirrors the Canvas, which uses the element's display name.
    return buildMediaFrame(state, node, styleKey, resolveNodeStyleRecipe(node, context), src === undefined ? undefined : { tag: "img", attributes: [{ name: "src", value: src }, { name: "alt", value: node.displayName ?? "" }] });
  }

  if (tag === "video" || tag === "audio") {
    const src = checkedUrl(state, node.id, "src", node.src, "media");
    const poster = tag === "video" ? checkedUrl(state, node.id, "poster", node.poster, "image") : undefined;
    const attributes = [...attribute("src", src), ...attribute("poster", poster), ...attribute("controls", getMediaControls(node)), ...attribute("autoplay", getEffectiveAutoplay(node)), ...attribute("muted", node.muted === true), ...attribute("loop", node.loop === true)];
    // Muted-only autoplay (BC-02.2.1), the same rule Preview follows.
    if (node.autoplay === true && !getEffectiveAutoplay(node)) report(state, "warning", "unmuted-autoplay", "Autoplay was left out because the media is not muted. Layoutry only autoplays muted media; the controls still start it.", node.id, "autoplay");
    const recipe = tag === "video" ? resolveNodeStyleRecipe(node, context) : resolveNodeStyleRecipe(node, context);
    return buildMediaFrame(state, node, styleKey, recipe, { tag, attributes });
  }

  if (tag === "iframe" && isVideoEmbedNode(node)) {
    // BC-08.3: the same player configuration Preview uses
    // (resolveVideoEmbedPlayerConfig), with the exported page's stand-in
    // origin, fullscreen delegated (an exported page runs in a browser),
    // and autoplay decided per viewer by the runtime:
    // - src is the player WITHOUT autoplay, so a page with no script, or a
    //   viewer who prefers reduced motion, never autoplays;
    // - data-ly-video-src is the player as authored (muted autoplay
    //   included); the runtime mounts a fresh player from it when the
    //   embed is shown and the viewer allows motion, and removes the
    //   player whenever the embed is hidden (exportInteractionRuntime.ts).
    // A missing or invalid source exports the empty layout box, never a
    // fallback iframe.
    const recipe = resolveNodeStyleRecipe(node, context);
    const config = resolveVideoEmbedPlayerConfig(node, { hostOrigin: EXPORTED_PAGE_ORIGIN, reducedMotion: false, fullscreenAllowed: true });
    const frameChecked = config ? checkExportUrl(config.src, "frame").ok && checkExportUrl(config.stillSrc, "frame").ok : false;
    if (!config || !frameChecked) {
      report(
        state,
        "warning",
        "video-embed-invalid",
        node.src ? "This Video Embed's link isn't a supported video, so its box is empty in the exported page. Paste the video's link again." : "This Video Embed has no video link, so its box is empty in the exported page.",
        node.id,
        "src",
      );
      return buildMediaFrame(state, node, styleKey, recipe, undefined);
    }
    if (!state.diagnostics.some((diagnostic) => diagnostic.code === "video-embed-needs-website")) {
      report(state, "info", "video-embed-needs-website", "Video players load from YouTube, Vimeo, Loom or Wistia: they need an internet connection, and some play only when the page is opened from a website (http or https), not as a local file.");
    }
    if (node.autoplay === true && node.muted !== true) report(state, "warning", "unmuted-autoplay", "Autoplay was left out because the video is not muted. Layoutry only autoplays muted videos; the player's own controls still start it.", node.id, "autoplay");
    return buildMediaFrame(state, node, styleKey, recipe, {
      tag: "iframe",
      attributes: [
        { name: "sandbox", value: config.sandbox },
        { name: "src", value: config.stillSrc },
        { name: "title", value: config.title },
        ...attribute("allow", config.allow),
        { name: "referrerpolicy", value: config.referrerPolicy },
        { name: "loading", value: config.loading },
        { name: "data-ly-video-src", value: config.src },
      ],
    });
  }

  if (tag === "iframe") {
    const src = checkedUrl(state, node.id, "src", node.src, "frame");
    // The same explicit sandbox the Canvas renders (BC-02.3): the embed can
    // never navigate or read the exported page. checkedUrl has already
    // refused every scheme the policy refuses.
    const { sandbox } = resolveIframeSourcePolicy(src, EXPORTED_PAGE_ORIGIN);
    return buildMediaFrame(state, node, styleKey, resolveNodeStyleRecipe(node, context), { tag: "iframe", attributes: [{ name: "sandbox", value: sandbox }, ...attribute("src", src), ...attribute("title", node.title)] });
  }

  if (tag === "svg") {
    const own = identity(state, node);
    ignoreChildren(state, node);
    return makeElement(state, node, "svg", styleKey, resolveNodeStyleRecipe(node, context), [...own.attributes, { name: "viewBox", value: formatSvgViewBox(resolveSvgViewBox(node)) }], own.classNames, svgContent(state, node, styleKey));
  }

  if (tag === "dialog") {
    const own = identity(state, node);
    // A dialog open at load keeps `open` as the no-script fallback; the
    // interaction runtime re-opens it modally, as Preview does.
    const isOpen = getInitialPreviewVisibility(node) !== "hidden";
    const attributes = [...own.attributes, ...attribute("aria-label", resolveDialogAccessibleName(node)), ...attribute("aria-description", resolveDialogAccessibleDescription(node)), ...attribute("open", isOpen)];
    return makeElement(state, node, "dialog", styleKey, resolveNodeStyleRecipe(node, context), attributes, own.classNames, buildChildren(state, node));
  }

  // FallbackElement: an unrendered tag becomes a plain, unstyled <div> around its children.
  report(state, "warning", "unsupported-element", `<${tag}> has no renderer, so it was exported as a plain <div>, matching the Canvas.`, node.id);
  const empty: NodeStyleRecipe = { defaults: [], style: {} };
  return makeElement(state, node, "div", styleKey, empty, [], [], buildChildren(state, node));
}

function buildNode(state: BuildState, node: EditorElementNode, placement: Placement, parent?: EditorElementNode): ExportElement {
  const styleKey = `node-${state.nextIndex++}`;
  state.placements.set(node.id, { parent, placement });
  const element = buildElement(state, node, styleKey, { ...placement, isPreview: true });

  // Preview starts with authored-hidden nodes removed; `hidden` reproduces
  // that statically (a dialog's own closed state already does).
  if (node.tag !== "dialog" && getInitialPreviewVisibility(node) === "hidden") element.attributes.push({ name: "hidden", value: true });

  for (const binding of getInteractions(node)) {
    if (!state.nodeIds.has(binding.targetId)) continue;
    state.interactions.push({ triggerNodeId: node.id, targetNodeId: binding.targetId, trigger: binding.trigger, action: binding.action });
  }
  return element;
}

/**
 * BC-17.3: every node's state, pseudo-element, part and role-group rules,
 * from the same compiler the Canvas and Preview use, once every element has
 * its class (role groups and ancestor scopes name other nodes' classes). An
 * element a printed rule targets or names always carries its class. Rules
 * are returned in document order; the printer sorts them by order key.
 */
function compileExportStyleRules(state: BuildState, document: EditorElementNode): ExportStyleRule[] {
  const rules: ExportStyleRule[] = [];
  const classFor = (nodeId: string) => {
    const element = state.elements.get(nodeId);
    if (!element) return undefined;
    element.ruleTarget = true;
    return `ly-${element.styleKey}`;
  };
  const visit = (node: EditorElementNode, ancestors: EditorElementNode[]) => {
    const element = state.elements.get(node.id);
    const context = state.placements.get(node.id);
    // BC-17.7.B: a container whose Default typography bridges to its descendants has a rule too.
    // BC-17.7.E.1 E-QA-03: so does the child of a Grid whose conditional justify/align-items reaches its fill.
    const parent = ancestors.at(-1);
    const parentAlignsItems = parent?.styleRules?.some((rule) => rule.target === "element" && changesGridItemAlignment(rule.groups)) ?? false;
    if (element && context && ((node.styleRules?.length ?? 0) > 0 || hasDefaultTypographyBridge(node) || parentAlignsItems)) {
      const inner = hasInnerMediaElement(node) ? state.innerElements.get(node.id) : undefined;
      const ir = compileNodeStyle({
        node,
        ancestors,
        parentLayoutMode: context.placement.parentLayoutMode,
        parentFlowDisplay: context.placement.parentFlowDisplay,
        surface: "export",
        nodeClass: `ly-${element.styleKey}`,
        ...(inner ? { innerClass: `ly-${inner.styleKey}` } : {}),
        classFor,
        counterIdentifiers: state.counterIdentifiers,
        includeDefaults: false,
        resolveUrl: resolveUrl(state),
        onDiagnostic: reportStyle(state),
        only: "rules",
      });
      for (const rule of ir.rules) {
        try {
          printStyleRule(rule);
        } catch (error) {
          report(state, "warning", "invalid-css-value", `A style rule could not be printed safely, so it was not exported (${error instanceof Error ? error.message : String(error)}).`, node.id);
          continue;
        }
        rules.push({ sourceNodeId: node.id, rule });
        if (rule.selector.subject === ir.innerClass && inner) inner.ruleTarget = true;
        else element.ruleTarget = true;
      }
    }
    for (const child of node.children ?? []) visit(child, [...ancestors, node]);
  };
  visit(document, []);
  return rules;
}

/**
 * Validates an authored document with the project's own boundaries
 * (limits, then the strict schema) and converts it to the Export IR.
 * Any error-severity finding refuses the export.
 */
export function buildExportDocument(document: EditorElementNode, limits: ProjectLimits = DEFAULT_PROJECT_LIMITS, options: BuildExportOptions = {}): BuildExportDocumentResult {
  const limitDiagnostics = checkLimits(document, limits);
  if (limitDiagnostics.length > 0) return { ok: false, diagnostics: limitDiagnostics };

  const parsed = editorElementNodeSchema.safeParse(document);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ok: false,
      diagnostics: [{ code: "invalid-document", severity: "error", message: `The document is not a valid Layoutry document (${issue?.message ?? "invalid"} at ${issue?.path.join(".") || "root"}).` }],
    };
  }

  const state: BuildState = {
    nextIndex: 1,
    diagnostics: [],
    usedDefaults: new Set(),
    htmlIds: new Map(),
    interactions: [],
    assets: [],
    nodeIds: collectNodeIds(parsed.data),
    packager: createEmbeddedImagePackager(),
    packageImages: options.packageImages === true,
    placements: new Map(),
    counterIdentifiers: counterCssIdentifiers(parsed.data.styleAssets?.counters ?? []),
    elements: new Map(),
    innerElements: new Map(),
  };
  const root = buildNode(state, parsed.data, { parentLayoutMode: "flow", parentFlowDisplay: "block" });
  const styleRules = compileExportStyleRules(state, parsed.data);
  const keyframes = compileKeyframes(parsed.data.styleAssets?.keyframes ?? [], referencedKeyframes(parsed.data), { parentLayoutMode: "flow", isPreview: true, counterIdentifiers: state.counterIdentifiers }, reportStyle(state));
  const behaviors = buildExportBehaviors(parsed.data, state.diagnostics);
  return {
    ok: true,
    document: {
      root,
      defaultStyles: DOCUMENT_DEFAULT_STYLE_IDS.filter((id) => state.usedDefaults.has(id)),
      styleRules,
      keyframes,
      interactions: state.interactions,
      behaviors,
      assets: state.assets,
      assetFiles: state.packageImages ? state.packager.files : [],
      diagnostics: state.diagnostics,
    },
  };
}
