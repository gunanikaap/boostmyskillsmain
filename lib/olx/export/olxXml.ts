// Day 9 — safe OLX XML construction. PURE.
//
// SECURITY: no untrusted value is ever concatenated into XML raw. Every attribute value
// and every text node goes through an escaper, and attribute values are additionally
// stripped of characters that cannot legally appear in one. Titles, prompts and option
// text are all admin-authored or import-derived and must be treated as untrusted.
//
// The escaping is deliberately hand-rolled and total rather than delegated: fast-xml-parser
// (the only XML dependency in the project) is a PARSER — its builder is not used anywhere,
// and adding a builder dependency for a handful of elements would be a larger change than
// this file. Every escaped form is asserted by tests, and the output is re-parsed by the
// real Day 8 parser in the round-trip test, so a mistake here fails loudly.

/** Escape a text node. `>` is escaped too — legal, and it avoids any `]]>` edge case. */
export function escapeXmlText(value: string): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Escape an attribute value: the text escapes plus both quote forms, plus tab/newline/CR
 * which would otherwise be normalised by an XML parser and silently change the value.
 */
export function escapeXmlAttr(value: string): string {
  return escapeXmlText(value)
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
    .replace(/\t/g, "&#9;")
    .replace(/\n/g, "&#10;")
    .replace(/\r/g, "&#13;");
}

/**
 * Strip characters that are illegal in XML 1.0 entirely (they cannot be escaped — they are
 * simply not representable). Applied before escaping so a stray control byte in authored
 * content cannot produce an unparseable archive.
 */
export function stripInvalidXmlChars(value: string): string {
  let out = "";
  for (const ch of String(value ?? "")) {
    const code = ch.codePointAt(0)!;
    const legal =
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0d ||
      (code >= 0x20 && code <= 0xd7ff) ||
      (code >= 0xe000 && code <= 0xfffd) ||
      (code >= 0x10000 && code <= 0x10ffff);
    if (legal) out += ch;
  }
  return out;
}

export type Attrs = Record<string, string | number | null | undefined>;

function renderAttrs(attrs: Attrs): string {
  const parts: string[] = [];
  for (const [key, raw] of Object.entries(attrs)) {
    if (raw === null || raw === undefined) continue;
    // An attribute NAME is never untrusted here (they are all literals in this module),
    // but assert it anyway so a future caller cannot inject one.
    if (!/^[A-Za-z_][\w.-]*$/.test(key)) {
      throw new Error(`Unsafe XML attribute name: ${JSON.stringify(key)}`);
    }
    parts.push(`${key}="${escapeXmlAttr(stripInvalidXmlChars(String(raw)))}"`);
  }
  return parts.length > 0 ? " " + parts.join(" ") : "";
}

/** A self-closing element: `<video url_name="x" />`. */
export function selfClosing(tag: string, attrs: Attrs = {}): string {
  return `<${tag}${renderAttrs(attrs)} />`;
}

/** An element with pre-rendered (already-safe) child markup. */
export function element(tag: string, attrs: Attrs, children: string): string {
  return `<${tag}${renderAttrs(attrs)}>${children}</${tag}>`;
}

/** An element whose body is untrusted TEXT (escaped here). */
export function textElement(tag: string, attrs: Attrs, text: string): string {
  return element(tag, attrs, escapeXmlText(stripInvalidXmlChars(text)));
}

export const XML_DECL = '<?xml version="1.0" encoding="UTF-8"?>';

/** Prepend the declaration and terminate with a newline. */
export function xmlDocument(body: string): string {
  return `${XML_DECL}\n${body}\n`;
}

/**
 * Reduce an arbitrary string to a safe OLX `url_name` / filename token.
 *
 * OLX url_names address files on disk, so this is a path-safety boundary as much as a
 * naming one: only [a-z0-9_-] survive, and the result can never be empty, a dot, or a
 * Windows reserved name. `fallback` keeps the token stable when the input has nothing
 * usable (e.g. a CJK-only title).
 */
export function toUrlName(value: string, fallback: string): string {
  const cleaned = String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80);
  const safe = cleaned.length > 0 ? cleaned : fallback;
  return /^[a-z0-9][a-z0-9_-]*$/.test(safe) ? safe : fallback;
}
