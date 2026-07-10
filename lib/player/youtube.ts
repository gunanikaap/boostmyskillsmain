// Safe YouTube helper — PURE logic with NO relative value imports, so the
// node-based test runner imports it directly as real code.
//
// The Video renderer NEVER renders raw iframe/embed HTML from unit content. It
// accepts only a YouTube video ID or a supported YouTube URL, validates the host
// + ID shape here, and the component builds the embed URL itself from the
// validated 11-char ID. Anything else (arbitrary iframe HTML, non-YouTube URL,
// malformed ID) is rejected so the learner sees a clean fallback instead.

/** A YouTube video ID is exactly 11 chars of [A-Za-z0-9_-]. */
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

const ALLOWED_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

/** Extract a valid 11-char video ID from a bare ID or a supported YouTube URL, else null. */
export function extractYouTubeId(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const raw = input.trim();
  if (raw.length === 0) return null;

  // Bare ID.
  if (VIDEO_ID_RE.test(raw)) return raw;

  // Some OLX exports store `1.00:VIDEOID` (speed:id) — take the id part.
  const speedMatch = raw.match(/^\d+(?:\.\d+)?:([A-Za-z0-9_-]{11})$/);
  if (speedMatch) return speedMatch[1];

  // Otherwise it must parse as an http(s) URL on an allowed YouTube host.
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) return null;

  // youtu.be/<id> — the id is the (only) path segment.
  if (host === "youtu.be") {
    const segs = url.pathname.split("/").filter(Boolean);
    return segs.length === 1 && VIDEO_ID_RE.test(segs[0]) ? segs[0] : null;
  }

  // D4-CODEX-004: the `v` parameter is ONLY honoured on the /watch path. A
  // channel/playlist/results/user/@handle page that merely carries `?v=<id>` is
  // NOT a watch URL and must be rejected, even though the id looks valid.
  if (url.pathname === "/watch") {
    const v = url.searchParams.get("v");
    return v && VIDEO_ID_RE.test(v) ? v : null;
  }

  // Explicit single-segment video paths: /embed/<id>, /v/<id>, /shorts/<id>.
  const m = url.pathname.match(/^\/(?:embed|v|shorts)\/([A-Za-z0-9_-]{11})\/?$/);
  if (m) return m[1];

  return null;
}

/** True when `input` yields a valid YouTube video ID. */
export function isValidYouTube(input: unknown): boolean {
  return extractYouTubeId(input) !== null;
}

/**
 * The privacy-enhanced embed URL for a validated ID. Returns null for anything
 * that does not resolve to a valid ID (so the caller renders a fallback and
 * NEVER emits an iframe with attacker-controlled content).
 */
export function youTubeEmbedUrl(input: unknown): string | null {
  const id = extractYouTubeId(input);
  if (!id) return null;
  return `https://www.youtube-nocookie.com/embed/${id}`;
}

/** The public watch URL for a validated ID (used for a fallback link). */
export function youTubeWatchUrl(input: unknown): string | null {
  const id = extractYouTubeId(input);
  if (!id) return null;
  return `https://www.youtube.com/watch?v=${id}`;
}
