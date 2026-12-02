"use client";

import { X } from "lucide-react";
import { useState } from "react";
import { InspectorNumericValueControl } from "@/features/inspector/components/InspectorNumericValueControl";
import { InspectorPropertyRow } from "@/features/inspector/components/InspectorPropertyRow";
import {
  mapShared,
  rowState,
  selectClass,
  TypographyKeywordRow,
  TypographyLengthRow,
  TypographyNote,
  TypographyResetButton,
  useTypographyEditing,
  sharedPlaceholder,
  withEffective,
  type SharedField,
  TypographySubsection,
} from "@/features/inspector/components/InspectorTypographyControls";
import {
  listEntryValue,
  tokenPart,
} from "@/features/inspector/utils/typographyEffectiveValues";
import { inspectorFieldClassName } from "@/features/inspector/components/inspectorFieldClassName";
import { useEditorStore } from "@/features/editor/stores/useEditorStore";
import type { LigatureFlag } from "@/features/editor/commands/typographyPartCommands";
import type { EditorElementNode } from "@/features/editor/types/document";
import {
  FONT_FEATURE_TAGS,
  FONT_KERNING_VALUES,
  FONT_OPTICAL_SIZING_VALUES,
  FONT_STRETCH_KEYWORDS,
  FONT_VARIANT_CAPS_VALUES,
  FONT_VARIATION_AXIS_PATTERN,
  MAX_FONT_FEATURE_VALUE,
  MAX_FONT_FEATURES,
  MAX_FONT_VARIATION_MAGNITUDE,
  MAX_FONT_VARIATIONS,
  REGISTERED_VARIATION_AXES,
  type FontFeatureTag,
  type FontVariantNumeric,
} from "@/features/editor/types/typographyExtensions";
import { getTypographySettings } from "@/features/editor/types/typography";

const title = (value: string) =>
  value.charAt(0).toUpperCase() + value.slice(1).replaceAll("-", " ");

/** Readable names for the most common OpenType features (others show their tag). */
const FEATURE_NAMES: Partial<Record<FontFeatureTag, string>> = {
  liga: "Standard ligatures",
  clig: "Contextual ligatures",
  dlig: "Discretionary ligatures",
  kern: "Kerning",
  smcp: "Small capitals",
  c2sc: "Capitals to small capitals",
  onum: "Old-style figures",
  lnum: "Lining figures",
  tnum: "Tabular figures",
  pnum: "Proportional figures",
  frac: "Fractions",
  zero: "Slashed zero",
  ordn: "Ordinals",
  swsh: "Swashes",
  salt: "Stylistic alternates",
  calt: "Contextual alternates",
  case: "Case-sensitive forms",
};
const AXIS_NAMES: Record<(typeof REGISTERED_VARIATION_AXES)[number], string> = {
  wght: "Weight",
  wdth: "Width",
  ital: "Italic",
  slnt: "Slant",
  opsz: "Optical size",
};

const NUMERIC_CHOICES = {
  figure: [
    { value: "lining-nums", label: "Lining" },
    { value: "oldstyle-nums", label: "Old-style" },
  ],
  spacing: [
    { value: "proportional-nums", label: "Proportional" },
    { value: "tabular-nums", label: "Tabular" },
  ],
  fraction: [
    { value: "diagonal-fractions", label: "Diagonal" },
    { value: "stacked-fractions", label: "Stacked" },
  ],
} as const;

const LIGATURE_FLAGS: readonly { flag: LigatureFlag; label: string }[] = [
  { flag: "common", label: "Common ligatures" },
  { flag: "discretionary", label: "Discretionary ligatures" },
  { flag: "historical", label: "Historical ligatures" },
  { flag: "contextual", label: "Contextual alternates" },
];

/** The computed keywords of each font-variant-numeric part (B-QA-01). */
const NUMERIC_TOKENS: Readonly<
  Record<keyof FontVariantNumeric, readonly string[]>
> = {
  figure: ["lining-nums", "oldstyle-nums"],
  spacing: ["proportional-nums", "tabular-nums"],
  fraction: ["diagonal-fractions", "stacked-fractions"],
  ordinal: ["ordinal"],
  slashedZero: ["slashed-zero"],
};

/** The computed keywords of each ligature flag (on and off forms). */
const LIGATURE_TOKENS: Readonly<Record<LigatureFlag, readonly string[]>> = {
  common: ["common-ligatures", "no-common-ligatures"],
  discretionary: ["discretionary-ligatures", "no-discretionary-ligatures"],
  historical: ["historical-ligatures", "no-historical-ligatures"],
  contextual: ["contextual", "no-contextual"],
};

/** One value per element (undefined = not set) folded into a SharedField by equality. */
function sharedOf<T>(values: readonly (T | undefined)[]): SharedField<T> {
  const first = values[0];
  return values.every((value) => value === first)
    ? { kind: "same", value: first }
    : { kind: "mixed" };
}

/**
 * BC-17.7.B — Typography → Font features: caps, numeric forms, ligatures,
 * kerning, stretch and optical sizing, the OpenType feature list
 * (font-feature-settings) and — separately — the variable-font axes
 * (font-variation-settings). QA-05: two lists, edited, compared, reset and
 * stored independently; a feature is a registered tag with an integer
 * (0 off, 1 on, 2–99 alternates), an axis a registered or 4-character custom
 * tag with any number (signed, fractional). What shows depends on the font:
 * a feature or axis the font doesn't have changes nothing.
 */
function FontFeaturesContent({
  nodes,
}: {
  nodes: readonly EditorElementNode[];
}) {
  const edit = useTypographyEditing(nodes);
  const setPart = useEditorStore((state) => state.setElementsTypographyPart);
  const settings = nodes.map((node) => getTypographySettings(node));
  const [newAxis, setNewAxis] = useState("");
  const [axisError, setAxisError] = useState<string | undefined>(undefined);

  // B-QA-01: every part is checked against what each element renders (multi-selection).
  const numeric = <K extends keyof FontVariantNumeric>(key: K) =>
    withEffective(
      sharedOf(settings.map((current) => current.fontVariantNumeric?.[key])),
      edit.perNode("fontVariantNumeric", (value) =>
        tokenPart(value, NUMERIC_TOKENS[key]),
      ),
    );
  const ligatures = settings.map((current) => current.fontVariantLigatures);
  const ligatureMode = withEffective(
    sharedOf(
      ligatures.map((value) =>
        value === undefined
          ? undefined
          : "keyword" in value
            ? value.keyword
            : "custom",
      ),
    ),
    edit.perNode("fontVariantLigatures", (value) =>
      value === "normal" || value === "none" ? value : "custom",
    ),
  );

  // Every tag / axis any edited element has, in first-seen order.
  const tags = [
    ...new Set(
      settings.flatMap((current) =>
        (current.fontFeatureSettings ?? []).map((entry) => entry.tag),
      ),
    ),
  ];
  const axes = [
    ...new Set(
      settings.flatMap((current) =>
        (current.fontVariationSettings ?? []).map((entry) => entry.axis),
      ),
    ),
  ];
  const featureValue = (tag: FontFeatureTag) =>
    withEffective(
      sharedOf(
        settings.map(
          (current) =>
            current.fontFeatureSettings?.find((entry) => entry.tag === tag)
              ?.value,
        ),
      ),
      edit.perNode("fontFeatureSettings", (value) =>
        listEntryValue(value, tag),
      ),
    );
  const axisValue = (axis: string) =>
    withEffective(
      sharedOf(
        settings.map(
          (current) =>
            current.fontVariationSettings?.find((entry) => entry.axis === axis)
              ?.value,
        ),
      ),
      edit.perNode("fontVariationSettings", (value) =>
        listEntryValue(value, axis),
      ),
    );
  const fullFeatureList = settings.some(
    (current) =>
      (current.fontFeatureSettings?.length ?? 0) >= MAX_FONT_FEATURES,
  );
  const fullAxisList = settings.some(
    (current) =>
      (current.fontVariationSettings?.length ?? 0) >= MAX_FONT_VARIATIONS,
  );

  function addAxis(axis: string) {
    if (!FONT_VARIATION_AXIS_PATTERN.test(axis)) {
      setAxisError(
        "An axis is wght, wdth, ital, slnt, opsz or 4 capital letters/digits (e.g. GRAD).",
      );
      return;
    }
    setAxisError(undefined);
    setNewAxis("");
    setPart(edit.ids, { field: "fontVariationSettings", axis, value: 0 });
  }

  return (
    <>
      <TypographyNote>
        These use features built into the font: a font without them shows no
        change.
      </TypographyNote>
      <TypographyKeywordRow
        edit={edit}
        field="fontVariantCaps"
        label="Capitals"
        options={FONT_VARIANT_CAPS_VALUES.map((value) => ({
          value,
          label: title(value),
        }))}
        current={edit.shared("fontVariantCaps")}
        onSelect={(value) => edit.set("fontVariantCaps", value)}
      />
      {edit.allowed("fontVariantNumeric") && (
        <InspectorPropertyRow
          label="Numbers"
          variant="stack"
          state={rowState(
            edit.shared("fontVariantNumeric"),
            edit.authored("fontVariantNumeric"),
          )}
          reset={
            <TypographyResetButton
              edit={edit}
              field="fontVariantNumeric"
              label="Numbers"
            />
          }
        >
          <div className="grid grid-cols-3 gap-1">
            {(["figure", "spacing", "fraction"] as const).map((key) => {
              const current = numeric(key);
              return (
                <select
                  key={key}
                  aria-label={`Number ${key === "figure" ? "figures" : key}`}
                  className={selectClass}
                  value={
                    current.kind === "same"
                      ? (current.value ?? "")
                      : "__mixed__"
                  }
                  onChange={(event) => {
                    const option = NUMERIC_CHOICES[key].find(
                      (candidate) => candidate.value === event.target.value,
                    );
                    setPart(edit.ids, {
                      field: "fontVariantNumeric",
                      patch: { [key]: option?.value },
                    });
                  }}
                >
                  {current.kind !== "same" && (
                    <option value="__mixed__">
                      {sharedPlaceholder(current)}
                    </option>
                  )}
                  <option value="">{title(key)}: default</option>
                  {NUMERIC_CHOICES[key].map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              );
            })}
          </div>
          <div className="mt-1 flex flex-wrap gap-3 text-xs">
            {(
              [
                ["ordinal", "Ordinals"],
                ["slashedZero", "Slashed zero"],
              ] as const
            ).map(([key, label]) => {
              const current = numeric(key);
              return (
                <label key={key} className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={current.kind === "same" && current.value === true}
                    ref={(input) => {
                      if (input) input.indeterminate = current.kind !== "same";
                    }}
                    onChange={(event) =>
                      setPart(edit.ids, {
                        field: "fontVariantNumeric",
                        patch: {
                          [key]: event.target.checked ? true : undefined,
                        },
                      })
                    }
                  />
                  {label}
                </label>
              );
            })}
          </div>
        </InspectorPropertyRow>
      )}
      {edit.allowed("fontVariantLigatures") && (
        <InspectorPropertyRow
          label="Ligatures"
          variant="stack"
          state={rowState(ligatureMode, edit.authored("fontVariantLigatures"))}
          reset={
            <TypographyResetButton
              edit={edit}
              field="fontVariantLigatures"
              label="Ligatures"
            />
          }
        >
          <select
            aria-label="Ligatures"
            className={selectClass}
            value={
              ligatureMode.kind === "same"
                ? (ligatureMode.value ?? "")
                : "__mixed__"
            }
            onChange={(event) => {
              const value = event.target.value;
              if (value === "") edit.reset("fontVariantLigatures");
              else if (value === "normal" || value === "none")
                edit.set("fontVariantLigatures", { keyword: value });
              else if (value === "custom")
                setPart(edit.ids, {
                  field: "fontVariantLigatures",
                  patch: { common: true },
                });
            }}
          >
            {ligatureMode.kind !== "same" && (
              <option value="__mixed__">
                {sharedPlaceholder(ligatureMode)}
              </option>
            )}
            <option value="">Not set</option>
            <option value="normal">Normal (font default)</option>
            <option value="none">None</option>
            <option value="custom">Choose…</option>
          </select>
          {ligatureMode.kind === "same" && ligatureMode.value === "custom" && (
            <div className="mt-1 grid grid-cols-1 gap-1">
              {LIGATURE_FLAGS.map(({ flag, label }) => {
                const current = withEffective(
                  sharedOf(
                    ligatures.map((value) =>
                      value && !("keyword" in value) ? value[flag] : undefined,
                    ),
                  ),
                  edit.perNode("fontVariantLigatures", (value) =>
                    tokenPart(value, LIGATURE_TOKENS[flag]),
                  ),
                );
                return (
                  <select
                    key={flag}
                    aria-label={label}
                    className={selectClass}
                    value={
                      current.kind !== "same"
                        ? "__mixed__"
                        : current.value === undefined
                          ? ""
                          : current.value
                            ? "on"
                            : "off"
                    }
                    onChange={(event) =>
                      setPart(edit.ids, {
                        field: "fontVariantLigatures",
                        patch: {
                          [flag]:
                            event.target.value === "on"
                              ? true
                              : event.target.value === "off"
                                ? false
                                : undefined,
                        },
                      })
                    }
                  >
                    {current.kind !== "same" && (
                      <option value="__mixed__">
                        {label}: {sharedPlaceholder(current).toLowerCase()}
                      </option>
                    )}
                    <option value="">{label}: default</option>
                    <option value="on">{label}: on</option>
                    <option value="off">{label}: off</option>
                  </select>
                );
              })}
            </div>
          )}
        </InspectorPropertyRow>
      )}
      <TypographyKeywordRow
        edit={edit}
        field="fontKerning"
        label="Kerning"
        options={FONT_KERNING_VALUES.map((value) => ({
          value,
          label: title(value),
        }))}
        current={edit.shared("fontKerning")}
        onSelect={(value) => edit.set("fontKerning", value)}
      />
      <TypographyLengthRow
        edit={edit}
        field="fontStretch"
        label="Width (stretch)"
        help="Needs a font with condensed or expanded faces (or a width axis)."
        units={["%"]}
        signed={false}
        max={200}
        keywords={FONT_STRETCH_KEYWORDS.map((value) => ({
          value,
          label: title(value),
        }))}
        current={mapShared(edit.shared("fontStretch"), (value) =>
          "keyword" in value
            ? { kind: "keyword" as const, keyword: value.keyword }
            : {
                kind: "length" as const,
                value: value.percent,
                unit: "%" as const,
              },
        )}
        onCommit={(shape) => {
          if (shape.kind === "keyword")
            edit.set("fontStretch", { keyword: shape.keyword });
          else if (shape.value >= 50 && shape.value <= 200)
            edit.set("fontStretch", { percent: shape.value });
        }}
      />
      <TypographyKeywordRow
        edit={edit}
        field="fontOpticalSizing"
        label="Optical sizing"
        options={FONT_OPTICAL_SIZING_VALUES.map((value) => ({
          value,
          label: title(value),
        }))}
        current={edit.shared("fontOpticalSizing")}
        onSelect={(value) => edit.set("fontOpticalSizing", value)}
      />

      {edit.allowed("fontFeatureSettings") && (
        <InspectorPropertyRow
          label="OpenType features"
          variant="stack"
          help="0 turns a feature off, 1 turns it on; higher numbers pick an alternate (e.g. stylistic alternates 2)."
          state={rowState(
            edit.shared("fontFeatureSettings"),
            edit.authored("fontFeatureSettings"),
          )}
          reset={
            <TypographyResetButton
              edit={edit}
              field="fontFeatureSettings"
              label="OpenType features"
            />
          }
        >
          <ul className="flex flex-col gap-1" aria-label="OpenType features">
            {tags.map((tag) => {
              const current = featureValue(tag);
              return (
                <li key={tag} className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="text-fg-secondary min-w-0 flex-1 truncate text-xs"
                    title={tag}
                  >
                    {FEATURE_NAMES[tag] ?? tag}{" "}
                    <code className="text-fg-muted">{tag}</code>
                  </span>
                  <div className="w-20 shrink-0">
                    <InspectorNumericValueControl
                      ariaLabel={`Feature ${tag}`}
                      value={
                        current.kind === "same"
                          ? (current.value ?? "auto")
                          : "auto"
                      }
                      keywordPlaceholder={
                        current.kind === "same"
                          ? "—"
                          : sharedPlaceholder(current)
                      }
                      min={0}
                      max={MAX_FONT_FEATURE_VALUE}
                      step={1}
                      onCommit={(next) => {
                        if (typeof next === "number" && Number.isInteger(next))
                          setPart(edit.ids, {
                            field: "fontFeatureSettings",
                            tag,
                            value: next,
                          });
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove feature ${tag}`}
                    onClick={() =>
                      setPart(edit.ids, {
                        field: "fontFeatureSettings",
                        tag,
                        value: undefined,
                      })
                    }
                    className="text-fg-muted hover:text-fg-primary focus-visible:outline-accent rounded p-0.5 focus-visible:outline focus-visible:outline-2"
                  >
                    <X aria-hidden="true" className="size-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
          <select
            aria-label="Add OpenType feature"
            className={`${selectClass} mt-1`}
            value=""
            disabled={fullFeatureList}
            onChange={(event) => {
              const tag = FONT_FEATURE_TAGS.find(
                (candidate) => candidate === event.target.value,
              );
              if (tag)
                setPart(edit.ids, {
                  field: "fontFeatureSettings",
                  tag,
                  value: 1,
                });
            }}
          >
            <option value="">Add feature…</option>
            {FONT_FEATURE_TAGS.filter((tag) => !tags.includes(tag)).map(
              (tag) => (
                <option key={tag} value={tag}>
                  {FEATURE_NAMES[tag] ? `${FEATURE_NAMES[tag]} (${tag})` : tag}
                </option>
              ),
            )}
          </select>
        </InspectorPropertyRow>
      )}

      {edit.allowed("fontVariationSettings") && (
        <InspectorPropertyRow
          label="Variable font axes"
          variant="stack"
          help="For variable fonts: set an axis to a number in the font's range (the browser clamps). Axes aren't on/off switches."
          state={rowState(
            edit.shared("fontVariationSettings"),
            edit.authored("fontVariationSettings"),
          )}
          error={axisError}
          reset={
            <TypographyResetButton
              edit={edit}
              field="fontVariationSettings"
              label="Variable font axes"
            />
          }
        >
          <ul className="flex flex-col gap-1" aria-label="Variable font axes">
            {axes.map((axis) => {
              const current = axisValue(axis);
              const known = REGISTERED_VARIATION_AXES.find(
                (candidate) => candidate === axis,
              );
              return (
                <li key={axis} className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="text-fg-secondary min-w-0 flex-1 truncate text-xs"
                    title={axis}
                  >
                    {known ? AXIS_NAMES[known] : "Custom axis"}{" "}
                    <code className="text-fg-muted">{axis}</code>
                  </span>
                  <div className="w-24 shrink-0">
                    <InspectorNumericValueControl
                      ariaLabel={`Axis ${axis}`}
                      value={
                        current.kind === "same"
                          ? (current.value ?? "auto")
                          : "auto"
                      }
                      keywordPlaceholder={
                        current.kind === "same"
                          ? "—"
                          : sharedPlaceholder(current)
                      }
                      min={-MAX_FONT_VARIATION_MAGNITUDE}
                      max={MAX_FONT_VARIATION_MAGNITUDE}
                      step={1}
                      onCommit={(next) => {
                        if (typeof next === "number" && Number.isFinite(next))
                          setPart(edit.ids, {
                            field: "fontVariationSettings",
                            axis,
                            value: next,
                          });
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove axis ${axis}`}
                    onClick={() =>
                      setPart(edit.ids, {
                        field: "fontVariationSettings",
                        axis,
                        value: undefined,
                      })
                    }
                    className="text-fg-muted hover:text-fg-primary focus-visible:outline-accent rounded p-0.5 focus-visible:outline focus-visible:outline-2"
                  >
                    <X aria-hidden="true" className="size-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-1 flex min-w-0 items-center gap-1.5">
            <select
              aria-label="Add variable font axis"
              className={`${selectClass} min-w-0 flex-1`}
              value=""
              disabled={fullAxisList}
              onChange={(event) => {
                if (event.target.value) addAxis(event.target.value);
              }}
            >
              <option value="">Add axis…</option>
              {REGISTERED_VARIATION_AXES.filter(
                (axis) => !axes.includes(axis),
              ).map((axis) => (
                <option key={axis} value={axis}>
                  {AXIS_NAMES[axis]} ({axis})
                </option>
              ))}
            </select>
            <input
              aria-label="Custom axis tag"
              placeholder="GRAD"
              maxLength={4}
              value={newAxis}
              disabled={fullAxisList}
              onChange={(event) => setNewAxis(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") addAxis(newAxis.trim());
              }}
              className={`${inspectorFieldClassName} w-16 shrink-0 px-1.5`}
            />
          </div>
        </InspectorPropertyRow>
      )}
    </>
  );
}

/** BC-17.7.B: the subsection, collapsed and unmounted until opened (or matched by a search). */
export function InspectorFontFeaturesSection({
  nodes,
}: {
  nodes: readonly EditorElementNode[];
}) {
  return (
    <TypographySubsection
      label="Font features"
      fields={[
        "fontVariantCaps",
        "fontVariantNumeric",
        "fontVariantLigatures",
        "fontKerning",
        "fontStretch",
        "fontOpticalSizing",
        "fontFeatureSettings",
        "fontVariationSettings",
      ]}
    >
      {() => <FontFeaturesContent nodes={nodes} />}
    </TypographySubsection>
  );
}
