/**
 * CSS escaping shared by every stylesheet printer (moved from the export
 * feature in BC-17.3: the Design and Preview surfaces print text
 * stylesheets too).
 */

/**
 * Serializes a value as a double-quoted CSS string (CSS Syntax §4.3.5
 * escapes). Backslash and quote are escaped; newlines and other control
 * characters become hex escapes; `<` becomes `\3c ` so a string can never
 * spell `</style` when the stylesheet is embedded in HTML.
 */
export function escapeCssString(value: string): string {
  let escaped = "";
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (char === "\\" || char === '"') escaped += `\\${char}`;
    // BC-17.6 (Report 1 §11): U+2028/U+2029 are escaped too, and a lone
    // surrogate (malformed UTF-16) becomes U+FFFD, so no output carries it.
    else if (
      code < 0x20 ||
      code === 0x7f ||
      char === "<" ||
      code === 0x2028 ||
      code === 0x2029
    )
      escaped += `\\${code.toString(16)} `;
    else if (code >= 0xd800 && code <= 0xdfff) escaped += "\\fffd ";
    else escaped += char;
  }
  return `"${escaped}"`;
}
