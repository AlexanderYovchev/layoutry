/**
 * Generic, authored accessibility attributes (BC-09.2, project format 3).
 *
 * The smallest set Pagination needs, kept generic so Navbars, Breadcrumbs
 * and later components can use the same fields:
 * - `ariaLabel`: an accessible name (e.g. `<nav aria-label="Pagination">`),
 *   so a page with several navs tells them apart.
 * - `ariaCurrent`: the current item of a set (`aria-current="page"`).
 * - `disabled`: an unavailable control. Each element type gets the
 *   semantics that suit it (see rules/accessibilityAttributes.ts): a
 *   button gets the native `disabled` attribute, a link loses its href and
 *   becomes `role="link" aria-disabled="true"`. `aria-disabled` alone
 *   never stops a link from navigating, so it is never the only measure.
 *
 * This is NOT a free attribute bag: only these three fields exist, each
 * value is validated, and arbitrary attributes (event handlers, `style`,
 * `href` overrides...) can't be expressed at all.
 */

/**
 * The `aria-current` tokens (WAI-ARIA 1.2), except "false", which is the
 * same as leaving the field unset. Only "page" changes behaviour: a link
 * marked as the current page is rendered without its href (it doesn't
 * navigate to itself).
 */
export type AriaCurrentValue =
  | "page"
  | "step"
  | "location"
  | "date"
  | "time"
  | "true";
export const ARIA_CURRENT_VALUES: readonly AriaCurrentValue[] = [
  "page",
  "step",
  "location",
  "date",
  "time",
  "true",
];

/** Long enough for any real label, short enough to stay a name, not content. */
export const MAX_ARIA_LABEL_LENGTH = 250;

/** C0/C1 control characters (tab, newline and NUL included) are never part of a name. */
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/;

/**
 * Whether `label` is an acceptable stored `ariaLabel`: 1 to 250
 * characters, not only whitespace, no control characters. HTML escaping is
 * the renderers' job (React and the export printer), so quotes and angle
 * brackets are ordinary text here.
 */
export function isValidAriaLabel(label: string): boolean {
  return (
    label.length <= MAX_ARIA_LABEL_LENGTH &&
    label.trim().length > 0 &&
    !CONTROL_CHARACTERS.test(label)
  );
}

/**
 * The component markers a node can carry (BC-09.2). A marker records that
 * a subtree was inserted as that component, so the Inspector can offer its
 * management. It never changes how the node renders, and is never
 * inferred from content: a nav reading "Previous 1 2 3 Next" without the
 * marker is an ordinary nav.
 */
export type ComponentMarker =
  | "pagination"
  // BC-17.5.2 (owner decision D2; project format 4, revision 1): the
  // composition root of every composed Resource Panel component, written
  // by createElementNode (factories/elementFactories.ts COMPONENT_OF_TYPE).
  // One value per component family; the Component ancestor scope resolves
  // to the nearest ancestor carrying any marker.
  | "card"
  | "stat-card"
  | "navbar"
  | "breadcrumbs"
  | "sidebar-navigation"
  | "site-footer"
  | "button-group"
  | "dropdown-button"
  | "form-field"
  | "search-bar"
  | "newsletter-signup"
  | "contact-form"
  | "login-form"
  | "badge"
  | "avatar-with-text"
  | "metadata-row"
  | "progress-bar"
  | "collapsible"
  | "modal"
  | "alert"
  | "toast"
  | "popover"
  | "tabs"
  | "drawer";

/** Each marker's root tag (the factory's root; the integrity check refuses any other). */
export const COMPONENT_MARKER_ROOT_TAGS: Readonly<Record<ComponentMarker, string>> = {
  pagination: "nav",
  card: "div",
  "stat-card": "div",
  navbar: "nav",
  breadcrumbs: "nav",
  "sidebar-navigation": "nav",
  "site-footer": "footer",
  "button-group": "div",
  "dropdown-button": "div",
  "form-field": "label",
  "search-bar": "form",
  "newsletter-signup": "form",
  "contact-form": "form",
  "login-form": "form",
  badge: "div",
  "avatar-with-text": "div",
  "metadata-row": "div",
  "progress-bar": "div",
  collapsible: "div",
  modal: "div",
  alert: "div",
  toast: "div",
  popover: "div",
  tabs: "div",
  drawer: "div",
};

/** The user-facing component names (Inspector: "Component hover — Card"). */
export const COMPONENT_MARKER_LABELS: Readonly<Record<ComponentMarker, string>> = {
  pagination: "Pagination",
  card: "Card",
  "stat-card": "Stat card",
  navbar: "Navbar",
  breadcrumbs: "Breadcrumbs",
  "sidebar-navigation": "Sidebar navigation",
  "site-footer": "Footer",
  "button-group": "Button group",
  "dropdown-button": "Dropdown button",
  "form-field": "Form field",
  "search-bar": "Search bar",
  "newsletter-signup": "Newsletter signup",
  "contact-form": "Contact form",
  "login-form": "Login form",
  badge: "Badge",
  "avatar-with-text": "Avatar with text",
  "metadata-row": "Metadata row",
  "progress-bar": "Progress bar",
  collapsible: "Collapsible",
  modal: "Modal",
  alert: "Alert",
  toast: "Toast",
  popover: "Popover",
  tabs: "Tabs",
  drawer: "Drawer",
};

export const COMPONENT_MARKERS: readonly ComponentMarker[] = Object.keys(COMPONENT_MARKER_ROOT_TAGS).filter(
  (key): key is ComponentMarker => key in COMPONENT_MARKER_ROOT_TAGS,
);

/** Whether `tag` can carry `marker` (a tag change that can't drops the marker). */
export function componentMarkerAllowsTag(marker: ComponentMarker, tag: string): boolean {
  return COMPONENT_MARKER_ROOT_TAGS[marker] === tag;
}
