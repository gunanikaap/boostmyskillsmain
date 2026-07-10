// Safe Reading/HTML sanitiser — PURE logic with NO relative value imports (same
// discipline as lib/storage/filePolicy.ts and lib/auth/roles.ts), so the
// node-based test runner imports it directly as real code.
//
// The learner Reading renderer stores authored HTML server-side. This module is
// the ONLY approved boundary that produces a string for `dangerouslySetInnerHTML`
// — the component never passes raw content through. It is allow-list based:
// everything not explicitly permitted is dropped. Active content (<script>,
// <style>, <iframe>, <object>, event handlers, javascript:/data: URLs, …) is
// removed, and the small set of formatting tags kept is re-emitted with only its
// safe attributes. External links get rel protections.
//
// This is intentionally conservative (drop-by-default). It is NOT a general
// HTML5 parser; it is a hardening pass over trusted-but-checked authored content.

/** Inline/flow tags a learner Reading body may use. Everything else is unwrapped. */
const ALLOWED_TAGS: Record<string, readonly string[]> = {
  h1: [],
  h2: [],
  h3: [],
  h4: [],
  h5: [],
  h6: [],
  p: [],
  br: [],
  hr: [],
  ul: [],
  ol: [],
  li: [],
  strong: [],
  b: [],
  em: [],
  i: [],
  u: [],
  blockquote: [],
  code: [],
  pre: [],
  span: [],
  a: ["href"],
  img: ["src", "alt"],
  figure: [],
  figcaption: [],
  table: [],
  thead: [],
  tbody: [],
  tr: [],
  th: [],
  td: [],
};

const VOID_TAGS = new Set(["br", "hr", "img"]);

// Elements whose ENTIRE subtree (tag + inner content) must be removed, because
// their content is code / active / embedding, not display text.
const DANGEROUS_ELEMENTS = [
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "svg",
  "math",
  "noscript",
  "template",
  "form",
  "input",
  "button",
  "select",
  "textarea",
  "link",
  "meta",
  "base",
  "frame",
  "frameset",
  "applet",
  "audio",
  "video",
  "source",
];

// Control chars + whitespace that browsers ignore inside a URL scheme.
const URL_NOISE = /[\x00-\x20]+/g;

/**
 * True when a URL is safe to keep in an href/src. Permits http(s), mailto,
 * root-relative and fragment/relative paths; rejects javascript:, vbscript:,
 * data:, file:, blob: and any other scheme. Control chars / entity-escaped
 * colons are neutralised before the scheme check so `java\tscript:` and
 * `javascript&#58;` cannot slip through.
 */
export function isSafeUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== "string") return false;
  const cleaned = rawUrl.replace(URL_NOISE, "").replace(/&#(0*58|x0*3a);?/gi, ":");
  const lower = cleaned.toLowerCase();
  if (
    lower.startsWith("javascript:") ||
    lower.startsWith("vbscript:") ||
    lower.startsWith("data:") ||
    lower.startsWith("file:") ||
    lower.startsWith("blob:")
  ) {
    return false;
  }
  // Any explicit scheme other than http/https/mailto is rejected.
  const schemeMatch = lower.match(/^([a-z][a-z0-9+.-]*):/);
  if (schemeMatch) {
    const scheme = schemeMatch[1];
    return scheme === "http" || scheme === "https" || scheme === "mailto";
  }
  // No scheme -> relative/fragment path, allowed.
  return true;
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Extract attributes from a raw tag body, keeping only the tag's allow-listed, safe ones. */
function sanitizeAttributes(tag: string, rawAttrs: string): string {
  const allowed = ALLOWED_TAGS[tag] ?? [];
  if (allowed.length === 0) return "";
  const out: string[] = [];
  const attrRe = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(rawAttrs)) !== null) {
    const name = m[1].toLowerCase();
    const value = m[3] ?? m[4] ?? m[5] ?? "";
    if (!allowed.includes(name)) continue; // drops every on* handler, style, etc.
    if ((name === "href" || name === "src") && !isSafeUrl(value)) continue;
    out.push(`${name}="${escapeAttr(value)}"`);
  }
  // External <a> links get rel protections + safe target.
  if (tag === "a") {
    const href = out.find((a) => a.startsWith("href="));
    if (href && /^href="https?:/i.test(href)) {
      out.push('rel="noopener noreferrer nofollow"');
      out.push('target="_blank"');
    }
  }
  return out.length ? " " + out.join(" ") : "";
}

/**
 * Sanitise an authored HTML string down to a safe display subset. Returns a
 * string that is safe to hand to `dangerouslySetInnerHTML`. Never throws.
 */
export function sanitizeReadingHtml(input: unknown): string {
  if (typeof input !== "string" || input.length === 0) return "";
  let html = input;

  // 1) Drop comments (can hide conditional-comment scripting).
  html = html.replace(/<!--[\s\S]*?-->/g, "");

  // 2) Remove dangerous elements INCLUDING their inner content.
  for (const el of DANGEROUS_ELEMENTS) {
    html = html.replace(new RegExp(`<${el}\\b[^>]*>[\\s\\S]*?<\\/${el}\\s*>`, "gi"), "");
    // …and any stray self-closing / unclosed variant.
    html = html.replace(new RegExp(`<\\/?${el}\\b[^>]*>`, "gi"), "");
  }

  // 3) Rebuild the remaining tags against the allow-list; unwrap unknown tags
  //    (keep their text), drop disallowed attributes entirely.
  html = html.replace(
    /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g,
    (_full, slash: string, rawName: string, rawAttrs: string) => {
      const tag = rawName.toLowerCase();
      if (!(tag in ALLOWED_TAGS)) return ""; // unwrap: drop tag, keep surrounding text
      if (slash === "/") return VOID_TAGS.has(tag) ? "" : `</${tag}>`;
      const attrs = sanitizeAttributes(tag, rawAttrs);
      return VOID_TAGS.has(tag) ? `<${tag}${attrs} />` : `<${tag}${attrs}>`;
    },
  );

  return html;
}
