import type { CSSProperties } from "react";
import type { StyleExclusion } from "@/features/canvas/styling/styleIr";
import type { CssDeclaration } from "@/features/canvas/types/documentDefaultStyle";
import type { LogicalSizeSettings } from "@/features/editor/types/logicalProperties";
import type { StyleRuleGroups } from "@/features/editor/types/styleRules";

/*
 * BC-17.7.E.1.1 (E1-QA-01) — exact composition of conditional sizing and
 * layout under ANY number of simultaneously active conditions.
 *
 * The model (E1-D1, D3): what an element renders with a set of conditions
 * active is the Default recipe applied to the element with every active
 * rule's authored fields merged field by field (a later rule wins a field),
 * the logical sizes printed after the physical ones, as Default prints them.
 *
 * Each rule prints the declarations of "Default + this rule" (its owned and
 * changed properties). The CSS cascade then takes every property from the
 * highest active rule that prints it. That equals the model whenever the
 * property's value depends on fields owned by that one rule — and differs
 * when a property combines fields owned by DIFFERENT active rules (flex-shrink
 * reads the width and the shrink factor; the Grid fill reads the size, the
 * item's own alignment and the parent's item alignment; a template beats a
 * preset; a logical size beats a physical one).
 *
 * Resolution, per CSS property ("slot", a logical twin and a shorthand family
 * included) with dependency set D(P) (the fields its recipe reads, below):
 * - the field's OWNER under an active set is the highest active rule that
 *   authors it (or Default). The slot's value depends only on the owners of
 *   D(P) — so only owner assignments are enumerated, never condition
 *   combinations, and fields authored by the same rules count once;
 * - an owner assignment is the gate "every owner active, and every higher
 *   author of each dependency inactive" (requires + :not(…) exclusions). The
 *   gates of one slot are mutually exclusive, so at most one matches;
 * - an assignment needs a correction only when the cascade can print
 *   something else than the model (the highest owner doesn't print the model
 *   value, or a lower rule that may be active prints a different one);
 * - corrections are printed in the resolution bucket, after every rule of
 *   the element, at the same (0,1,0) specificity; gates that imply an
 *   excluded state (a compound rule implying its single state) are dropped.
 * Cost per slot: the product over its dependency classes of (authors + 1) —
 * polynomial in the number of rules, of degree |D(P)| (at most 7, grid
 * placement), and zero for an element with one geometry rule.
 */

/** A slot: one cascade unit (a property with its logical twin, a shorthand family). */
interface Slot {
  /** Printed property names that decide the slot (later declaration wins). */
  names: readonly string[];
  /** The rule fields the slot's value depends on. */
  fields: readonly string[];
  kind: "single" | "column" | "row" | "overflow-x" | "overflow-y";
  /** Emitted when the model prints nothing but the cascade would print something. */
  initial: CssDeclaration;
}

/** One cascade layer: one of the element's rules, or a parent Grid rule reaching it (E-QA-03). */
export interface ResolutionLayer {
  /** Gate states, all of which hold while the layer applies (a conjunction). */
  gates: readonly StyleExclusion[];
  /** The rule's groups (own rule) or the parent rule's groups (parent layer). */
  groups?: StyleRuleGroups;
  parentGroups?: StyleRuleGroups;
  /** What the layer's rule prints (in order). */
  printed: readonly CssDeclaration[];
}

export interface ResolutionInput {
  layers: readonly ResolutionLayer[];
  /** Default's printed slot declarations (recipe + Default logical sizes). */
  base: readonly CssDeclaration[];
  /** The model's printed slot declarations with the given layers (lowest first) merged over Default. */
  expected: (layers: readonly ResolutionLayer[]) => readonly CssDeclaration[];
  /** Whether the element's writing mode is horizontal (logical ↔ physical twins). */
  horizontal: boolean;
}

export interface ResolutionRule {
  requires: StyleExclusion[];
  /** Each entry is one excluded gate (a conjunction: excluded when ALL of its states hold). */
  excluded: (readonly StyleExclusion[])[];
  declarations: CssDeclaration[];
}

const PLACEMENT_FIELDS = [
  "gridChild.area",
  "gridChild.columnStart",
  "gridChild.columnSpan",
  "gridChild.columnEnd",
  "gridChild.rowStart",
  "gridChild.rowSpan",
  "gridChild.rowEnd",
];

const OVERFLOW_SLOT_FIELDS = ["size.width", "size.height", "display.overflow", "display.overflowX", "display.overflowY"];

/** The slots of an element (the logical twin of each physical size follows its writing mode). */
export function geometrySlots(horizontal: boolean): Slot[] {
  const twin = (physical: "width" | "height", kind: "" | "min-" | "max-") => {
    const inline = (physical === "width") === horizontal;
    const axis = inline ? "inline" : "block";
    return { name: `${kind}${axis}-size`, field: `logicalSize.${kind === "" ? axis : kind === "min-" ? "min" + cap(axis) : "max" + cap(axis)}Size` };
  };
  const size = (physical: "width" | "height", kind: "" | "min-" | "max-", fields: string[]): Slot => {
    const logical = twin(physical, kind);
    return {
      names: [`${kind}${physical}`, logical.name],
      fields: [...fields, logical.field],
      kind: "single",
      initial: [`${kind}${physical}`, kind === "max-" ? "none" : "auto"],
    };
  };
  const single = (name: string, fields: string[], initial: string): Slot => ({ names: [name], fields, kind: "single", initial: [name, initial] });
  return [
    size("width", "", ["size.width", "size.height", "gridChild.justifySelf", "parent.justifyItems"]),
    size("height", "", ["size.width", "size.height", "gridChild.alignSelf", "parent.alignItems"]),
    size("width", "min-", ["sizeConstraints.minWidth"]),
    size("height", "min-", ["sizeConstraints.minHeight"]),
    size("width", "max-", ["sizeConstraints.maxWidth", "size.width", "size.height", "gridChild.justifySelf", "parent.justifyItems"]),
    size("height", "max-", ["sizeConstraints.maxHeight", "size.width", "size.height", "gridChild.alignSelf", "parent.alignItems"]),
    single("aspect-ratio", ["aspectRatio"], "auto"),
    single("flex-shrink", ["size.width", "size.height", "flexChild.shrink"], "1"),
    single("flex-grow", ["flexChild.grow"], "0"),
    single("flex-basis", ["flexChild.basis"], "auto"),
    single("align-self", ["flexChild.alignSelf", "gridChild.alignSelf"], "auto"),
    single("order", ["flexChild.order", "gridChild.order"], "0"),
    single("justify-self", ["gridChild.justifySelf"], "auto"),
    // BC-17.7.E.1.2 (E11-QA-02): one slot per overflow axis — a rule printing one axis leaves the other to the
    // cascade below it (the shorthand sets both; the text clip of an explicit height prints the shorthand). Each axis
    // reads every overflow field: an authored overflow on either axis switches the text clip off on both.
    { names: ["overflow", "overflow-x"], fields: OVERFLOW_SLOT_FIELDS, kind: "overflow-x", initial: ["overflow-x", "visible"] },
    { names: ["overflow", "overflow-y"], fields: OVERFLOW_SLOT_FIELDS, kind: "overflow-y", initial: ["overflow-y", "visible"] },
    { names: ["grid-area", "grid-column"], fields: PLACEMENT_FIELDS, kind: "column", initial: ["grid-column", "auto"] },
    { names: ["grid-area", "grid-row"], fields: PLACEMENT_FIELDS, kind: "row", initial: ["grid-row", "auto"] },
    single("flex-direction", ["flowLayout.flex.direction"], "row"),
    single("flex-wrap", ["flowLayout.flex.wrap"], "nowrap"),
    single("justify-content", ["flowLayout.flex.justifyContent", "flowLayout.grid.justifyContent"], "normal"),
    single("align-items", ["flowLayout.flex.alignItems", "flowLayout.grid.alignItems"], "normal"),
    single("align-content", ["flowLayout.flex.alignContent", "flowLayout.grid.alignContent"], "normal"),
    single("row-gap", ["flowLayout.flex.rowGap", "flowLayout.grid.rowGap"], "normal"),
    single("column-gap", ["flowLayout.flex.columnGap", "flowLayout.grid.columnGap"], "normal"),
    single("grid-template-columns", ["flowLayout.grid.columns", "flowLayout.grid.template.columns", "flowLayout.grid.subgrid.columns"], "none"),
    single("grid-template-rows", ["flowLayout.grid.rows", "flowLayout.grid.template.rows", "flowLayout.grid.subgrid.rows"], "none"),
    single("grid-template-areas", ["flowLayout.grid.areas"], "none"),
    single("grid-auto-flow", ["flowLayout.grid.autoFlow"], "row"),
    single("grid-auto-rows", ["flowLayout.grid.autoRows"], "auto"),
    single("grid-auto-columns", ["flowLayout.grid.autoColumns"], "auto"),
    single("justify-items", ["flowLayout.grid.justifyItems"], "normal"),
  ];
}

function cap(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The recipe (camelCase) properties the slots read, in a stable order. */
export const SLOT_RECIPE_PROPERTIES = [
  "width",
  "height",
  "minWidth",
  "minHeight",
  "maxWidth",
  "maxHeight",
  "aspectRatio",
  "flexShrink",
  "flexGrow",
  "flexBasis",
  "alignSelf",
  "order",
  "justifySelf",
  "overflow",
  "overflowX",
  "overflowY",
  "gridArea",
  "gridColumn",
  "gridRow",
  "flexDirection",
  "flexWrap",
  "justifyContent",
  "alignItems",
  "alignContent",
  "rowGap",
  "columnGap",
  "gridTemplateColumns",
  "gridTemplateRows",
  "gridTemplateAreas",
  "gridAutoFlow",
  "gridAutoRows",
  "gridAutoColumns",
  "justifyItems",
] as const;

/** The slot-relevant part of a recipe style, in recipe (insertion) order — a shorthand family keeps its own order. */
export function slotStyleOf(style: CSSProperties): CSSProperties {
  const out: Record<string, unknown> = {};
  const wanted = new Set<string>(SLOT_RECIPE_PROPERTIES);
  for (const [key, value] of Object.entries(style)) if (wanted.has(key) && value !== undefined) out[key] = value;
  return Object.assign<CSSProperties, Record<string, unknown>>({}, out);
}

const DISPLAY_FIELDS = ["overflow", "overflowX", "overflowY"] as const;

/** Every dependency field a layer authors ("group.field", "flowLayout.grid.template.columns", "parent.justifyItems"). */
export function layerFields(layer: Pick<ResolutionLayer, "groups" | "parentGroups">): Set<string> {
  const out = new Set<string>();
  const grid = layer.parentGroups?.flowLayout?.grid;
  if (grid?.justifyItems !== undefined) out.add("parent.justifyItems");
  if (grid?.alignItems !== undefined) out.add("parent.alignItems");
  const groups = layer.groups;
  if (!groups) return out;
  const add = (prefix: string, record: object | undefined) => {
    if (!record) return;
    for (const [field, value] of Object.entries(record)) if (value !== undefined) out.add(`${prefix}.${field}`);
  };
  add("size", groups.size);
  if (groups.aspectRatio !== undefined) out.add("aspectRatio");
  add("sizeConstraints", groups.sizeConstraints);
  add("logicalSize", groups.logicalSize);
  add("flexChild", groups.flexChild);
  add("gridChild", groups.gridChild);
  add("flowLayout.flex", groups.flowLayout?.flex);
  const own = groups.flowLayout?.grid;
  if (own)
    for (const [field, value] of Object.entries(own)) {
      if (value === undefined) continue;
      if ((field === "template" || field === "subgrid") && typeof value === "object" && value !== null)
        for (const [axis, axisValue] of Object.entries(value)) {
          if (axisValue !== undefined) out.add(`flowLayout.grid.${field}.${axis}`);
        }
      else out.add(`flowLayout.grid.${field}`);
    }
  for (const field of DISPLAY_FIELDS) if (groups.display?.[field] !== undefined) out.add(`display.${field}`);
  return out;
}

/** The slot's value in a declaration list (undefined: the list doesn't decide it). */
function slotValue(slot: Slot, declarations: readonly CssDeclaration[]): string | undefined {
  if (slot.kind === "overflow-x" || slot.kind === "overflow-y") {
    const second = slot.kind === "overflow-y";
    let found: string | undefined;
    for (const [property, value] of declarations) {
      if (property === "overflow") {
        const [first, other] = value.trim().split(/\s+/);
        found = second ? (other ?? first) : first;
      } else if (property === slot.kind) found = value.trim();
    }
    return found;
  }
  let found: string | undefined;
  for (const [property, value] of declarations) {
    if (!slot.names.includes(property)) continue;
    // A named area places both axes (grid-area: hero ≡ grid-column: hero + grid-row: hero); the recipe
    // prints grid-area only for a named area.
    found = value.trim();
  }
  return found;
}

/** The declarations a correction prints for a slot: the model's own, else the initial value. */
function slotDeclarations(slot: Slot, declarations: readonly CssDeclaration[]): CssDeclaration[] {
  if (slot.kind === "overflow-x" || slot.kind === "overflow-y") {
    const value = slotValue(slot, declarations);
    return [value === undefined ? slot.initial : [slot.kind, value]];
  }
  const own = declarations.filter(([property]) => slot.names.includes(property));
  if (own.length > 0) return own.map(([property, value]) => [property, value]);
  return [slot.initial];
}

/** A gate state's atomic predicates (for implication: a compound rule implies each of its single states). */
function atomsOf(state: StyleExclusion): string[] {
  const atoms = state.conditions.map((condition) => `self${condition}`);
  if (state.ancestor) atoms.push(`anc.${state.ancestor.className}${state.ancestor.condition}`);
  return atoms;
}

/**
 * The correction rules an element's layers need (empty when the cascade
 * already renders the model under every reachable owner assignment).
 */
export function resolveGeometryCascade(input: ResolutionInput): ResolutionRule[] {
  const { layers } = input;
  if (layers.length < 2) return [];
  const fieldsByLayer = layers.map((layer) => layerFields(layer));
  const expectedCache = new Map<string, readonly CssDeclaration[]>();
  const expectedOf = (owners: readonly number[]) => {
    const key = owners.join(",");
    let value = expectedCache.get(key);
    if (!value) {
      value = input.expected(owners.map((index) => layers[index]));
      expectedCache.set(key, value);
    }
    return value;
  };
  const atoms = layers.map((layer) => new Set(layer.gates.flatMap(atomsOf)));
  const byGate = new Map<string, ResolutionRule>();
  for (const slot of geometrySlots(input.horizontal)) {
    // Dependency classes: fields authored by the same layers have the same owner.
    const classes = new Map<string, number[]>();
    for (const field of slot.fields) {
      const authors = layers.map((_, index) => index).filter((index) => fieldsByLayer[index].has(field));
      if (authors.length > 0) classes.set(authors.join(","), authors);
    }
    const authorLists = [...classes.values()];
    const authorsOfSlot = new Set(authorLists.flat());
    if (authorsOfSlot.size < 2) continue;
    // Nothing printed means the initial value (what a layer prints when its merge removes a declaration).
    const initialValue = slotValue(slot, [slot.initial]);
    const valueOf = (declarations: readonly CssDeclaration[]) => slotValue(slot, declarations);
    const printedValue = layers.map((layer) => valueOf(layer.printed));
    const baseValue = valueOf(input.base) ?? initialValue;
    // Every owner assignment: per class, Default (-1) or one of its authors.
    const choice = authorLists.map(() => -1);
    const visit = (classIndex: number) => {
      if (classIndex < authorLists.length) {
        for (const option of [-1, ...authorLists[classIndex]]) {
          choice[classIndex] = option;
          visit(classIndex + 1);
        }
        return;
      }
      const owners = [...new Set(choice.filter((index) => index >= 0))].sort((a, b) => a - b);
      if (owners.length === 0) return;
      const excluded = new Set<number>();
      authorLists.forEach((authors, index) => {
        for (const author of authors) if (author > choice[index]) excluded.add(author);
      });
      // Inconsistent: an owner that also authors a field owned lower (it would own that field).
      if (owners.some((owner) => excluded.has(owner))) return;
      // Unreachable: the owners' states imply an excluded state.
      const required = new Set(owners.flatMap((owner) => [...atoms[owner]]));
      for (const index of excluded) if ([...atoms[index]].every((atom) => required.has(atom))) return;
      // One owner: the merged element is Default with that layer's fields — exactly what the layer itself prints
      // (compiled from the same recipe, against Default — for every layer, legacy limit-only / logical-only rules
      // included since BC-17.7.E.1.2 E11-QA-01), so no recompilation is needed.
      const single = owners.length === 1 ? owners[0] : undefined;
      const model = single === undefined ? expectedOf(owners) : undefined;
      const want = model ? (valueOf(model) ?? initialValue) : single === undefined ? initialValue : (printedValue[single] ?? baseValue);
      // What the sheet can render here: walking down from the highest layer, every printer that may be active
      // (not excluded) is a candidate, until one that IS active (an owner) — nothing below it can show; with no
      // active printer, Default (base) may show too.
      const ownerSet = new Set(owners);
      const candidates: (string | undefined)[] = [];
      let settled = false;
      for (let index = layers.length - 1; index >= 0 && !settled; index -= 1) {
        const value = printedValue[index];
        if (excluded.has(index) || value === undefined) continue;
        candidates.push(value);
        settled = ownerSet.has(index);
      }
      if (!settled) candidates.push(baseValue);
      if (candidates.every((value) => value === want)) return;
      const requires = owners.flatMap((owner) => layers[owner].gates);
      const excludedGates = [...excluded].sort((a, b) => a - b).map((index) => layers[index].gates);
      const key = JSON.stringify([owners, [...excluded].sort((a, b) => a - b)]);
      let rule = byGate.get(key);
      if (!rule) {
        rule = { requires: [...requires], excluded: excludedGates, declarations: [] };
        byGate.set(key, rule);
      }
      rule.declarations.push(...slotDeclarations(slot, model ?? expectedOf(owners)));
    };
    visit(0);
  }
  // Duplicates (a shared grid-area for both axes) are printed once.
  return [...byGate.values()].map((rule) => ({
    ...rule,
    declarations: rule.declarations.filter(
      (declaration, index, all) => all.findIndex(([property, value]) => property === declaration[0] && value === declaration[1]) === index,
    ),
  }));
}

/** The merged logical sizes (Default's, then each layer's, lowest first). */
export function mergedLogicalSizes(defaultLogical: LogicalSizeSettings | undefined, layers: readonly ResolutionLayer[]): LogicalSizeSettings | undefined {
  const merged: LogicalSizeSettings = { ...defaultLogical };
  for (const layer of layers) if (layer.groups?.logicalSize) Object.assign(merged, layer.groups.logicalSize);
  for (const [key, value] of Object.entries(merged)) if (value === undefined) Reflect.deleteProperty(merged, key);
  return Object.keys(merged).length > 0 ? merged : undefined;
}
