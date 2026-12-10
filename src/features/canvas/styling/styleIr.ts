import type { CssDeclaration } from "@/features/canvas/types/documentDefaultStyle";

/*
 * BC-17.3 — the shared stylesheet compiler's intermediate representation
 * (BC-17.1.3 Report 1 §8.1). The compiler (compileNodeStyle) is pure and
 * produces one NodeStyleIR per document node; the printer
 * (printStyleRules) turns rules into CSS text; surface adapters decide
 * where that text goes (the Design/Preview StyleSheetHost, the export
 * stylesheet). Selectors are STRUCTURED: class tokens plus fragments from
 * the compiler's own constant tables — never authored selector text.
 */

/** Where a stylesheet is used. Design and Preview share one renderer; Export is its own document. */
export type StyleSurface = "design" | "preview" | "export";

/**
 * Global cascade buckets (Report 1 §6.4). Every rule of the whole sheet is
 * printed in bucket order, so precedence never depends on document or
 * insertion order. Within a bucket, role-group rules (tier 0) come before
 * an element's own rules (tier 1).
 */
export const STYLE_BUCKET = {
  defaults: 0,
  /**
   * BC-17.7.B (OD-3, QA-02): the container typography inheritance bridge.
   * Order key 1.5 (bucket 0.25, tier 1): after every default presentation
   * (key 1) and before every authored rule (role groups key 2, an
   * element's own rules key 3 and up), so a bridge beats a descendant's
   * BUILT-IN default and loses to anything the descendant authors, in
   * Design, Preview and Export alike. Never a condition bucket.
   */
  bridge: 0.25,
  base: 1,
  ancestor: 2,
  hover: 3,
  "focus-within": 4,
  focus: 5,
  "focus-visible": 6,
  active: 7,
  open: 8,
  expanded: 8,
  selected: 9,
  current: 9,
  checked: 10,
  indeterminate: 10,
  "placeholder-shown": 11,
  required: 11,
  "read-only": 11,
  // BC-17.5.2 (owner decision D3, supersedes BC-17.1.3 §6.4): curated
  // compounds override every single state except Disabled, so Invalid (12)
  // and compound (13) are exchanged. Disabled keeps the highest rank.
  invalid: 12,
  compound: 13,
  disabled: 14,
  /**
   * BC-17.7.E.1.1 (E1-QA-01): the exact composition of an element's
   * conditional sizing and layout where several of its conditions hold at
   * once (geometryCascadeResolution) — after every condition bucket, each
   * rule gated on the exact owner assignment it corrects. Never a
   * condition's own bucket.
   */
  resolution: 15,
} as const;
export const STYLE_BUCKET_COUNT = 16;

export type StyleRuleTier = 0 | 1;

/**
 * One generated selector. Printed as
 *   .subject[ > :where(chain…)][:where(condition)…][:where(.ancestor<cond> *)][::pseudo]
 * with the subject wrapped in :where() for the order-0 defaults. Every
 * piece is a validated class token or a compiler constant, so the
 * specificity is always (0,1,0) (+ (0,0,1) with a pseudo-element), or
 * (0,0,0) for defaults.
 */
export interface StyleSelector {
  subject: string;
  where?: boolean;
  /** Child steps below the subject, e.g. ["thead", "tr"] or a role group's member classes. */
  chain?: readonly string[];
  /** Conditions on the last compound, each a constant fragment such as ":hover". */
  conditions?: readonly string[];
  ancestor?: { className: string; condition: string };
  pseudoElement?: string;
  /**
   * BC-17.7.B: the subject's DESCENDANTS (the inheritance bridge), printed
   * :where(<subject, conditions, ancestor> *):not(<BRIDGE_EXCLUDED>) —
   * specificity (0,1,0) from the :not() class, every element below the
   * subject (B-OD-1: form controls included). Never combined with
   * chain/pseudoElement.
   */
  descendants?: true;
  /**
   * BC-17.7.B.1 (B-QA-02): states under which the rule must NOT match, each
   * printed :where(:not(…)) — zero specificity, so the rule's precedence is
   * unchanged. Used by the line clamp to stand aside while a rule whose
   * display wins matches. Never combined with descendants.
   */
  exclusions?: readonly StyleExclusion[];
  /**
   * BC-17.7.B.1.1 (B1-QA-01): states that must ALL hold for the rule to
   * match, each printed :where(…) — zero specificity. Used by a line-clamp
   * combination gated by two sources' states (each may be an ancestor
   * state). Never combined with descendants.
   */
  requires?: readonly StyleExclusion[];
  /**
   * BC-17.7.E.1.1 (E1-QA-01): gates under which the rule must NOT match, each a
   * CONJUNCTION of states (excluded only while all of them hold), printed
   * :where(:not(:is(…):is(…))) — zero specificity. Never combined with
   * descendants.
   */
  exclusionGroups?: readonly (readonly StyleExclusion[])[];
}

/** One excluded state: the subject's own condition fragments and/or an ancestor's. */
export interface StyleExclusion {
  conditions: readonly string[];
  ancestor?: { className: string; condition: string };
}

export interface StyleIrRule {
  bucket: number;
  tier: StyleRuleTier;
  selector: StyleSelector;
  declarations: CssDeclaration[];
  /** An @media condition (default presentations only today). */
  media?: string;
}

export type StyleDiagnosticSeverity = "error" | "warning" | "info";

/** Every code is also an export diagnostic code (ExportDiagnosticCode). */
export type StyleDiagnosticCode =
  | "invalid-css-value"
  | "invalid-color"
  | "invalid-font-family"
  | "style-compile-failed"
  | "style-target-not-rendered";

export interface StyleDiagnostic {
  nodeId: string;
  severity: StyleDiagnosticSeverity;
  code: StyleDiagnosticCode;
  message: string;
  property?: string;
}

export interface NodeStyleIR {
  nodeId: string;
  nodeClass: string;
  innerClass?: string;
  rules: StyleIrRule[];
  /** Keyframes definitions this node's rules reference (none can be authored before BC-17.11). */
  keyframeRefs: string[];
  /** Document counter definitions this node's styling references. */
  counterRefs: string[];
  /** SVG <defs> output contract (Report 3 §7.1); empty until BC-17.18. */
  svgDefs: readonly never[];
  diagnostics: StyleDiagnostic[];
  /** Whether any rule has an authored transition (the export's reduced-motion block lists these selectors). */
  hasTransition: boolean;
}
