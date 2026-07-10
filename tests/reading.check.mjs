// tests/reading.check.mjs
// PURE unit check of the Reading HTML sanitiser. Imports the REAL production
// module (lib/player/sanitizeHtml.ts) as code — no DB, no network.
// Run with: node tests/reading.check.mjs
import { sanitizeReadingHtml, isSafeUrl } from "../lib/player/sanitizeHtml.ts";

let failures = 0;
function check(name, cond) {
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
}

console.log("Script and active content are removed:");
const scripted = sanitizeReadingHtml('<p>Hi</p><script>alert(1)</script>');
check("<script> tag removed", !/script/i.test(scripted));
check("script body removed", !/alert/i.test(scripted));
check("safe surrounding text kept", /<p>Hi<\/p>/.test(scripted));

const withStyle = sanitizeReadingHtml('<style>body{display:none}</style><p>ok</p>');
check("<style> removed", !/style/i.test(withStyle) && /<p>ok<\/p>/.test(withStyle));

const iframe = sanitizeReadingHtml('<p>a</p><iframe src="/static/x.pdf"></iframe>');
check("<iframe> removed", !/iframe/i.test(iframe));

console.log("Event-handler attributes are stripped:");
const onerror = sanitizeReadingHtml('<img src="x" onerror="alert(1)" alt="a">');
check("onerror attribute removed", !/onerror/i.test(onerror));
check("img kept with safe attrs", /<img[^>]*alt="a"/.test(onerror));

const onclick = sanitizeReadingHtml('<p onclick="steal()">text</p>');
check("onclick attribute removed", !/onclick/i.test(onclick) && /<p>text<\/p>/.test(onclick));

console.log("Dangerous URLs are rejected:");
const jsHref = sanitizeReadingHtml('<a href="javascript:alert(1)">x</a>');
check("javascript: href dropped", !/javascript:/i.test(jsHref));

const jsEntity = sanitizeReadingHtml('<a href="javascript&#58;alert(1)">x</a>');
check("entity-escaped javascript: dropped", !/alert/i.test(jsEntity));

const dataHref = sanitizeReadingHtml('<a href="data:text/html,<script>alert(1)</script>">x</a>');
check("data: href dropped", !/data:/i.test(dataHref));

console.log("isSafeUrl unit cases:");
check("https ok", isSafeUrl("https://res4city.eu/"));
check("relative ok", isSafeUrl("/courses/mc01"));
check("mailto ok", isSafeUrl("mailto:a@b.eu"));
check("javascript rejected", !isSafeUrl("javascript:alert(1)"));
check("vbscript rejected", !isSafeUrl("vbscript:msgbox(1)"));
check("data rejected", !isSafeUrl("data:text/html,x"));
check("whitespace/control-obfuscated javascript rejected", !isSafeUrl("java\tscript:alert(1)"));

console.log("Safe subset is preserved with rel protections:");
const safe = sanitizeReadingHtml(
  '<h2>Title</h2><p>Body with <strong>bold</strong> and <a href="https://x.eu/">link</a>.</p><ul><li>one</li></ul>',
);
check("headings kept", /<h2>Title<\/h2>/.test(safe));
check("emphasis kept", /<strong>bold<\/strong>/.test(safe));
check("lists kept", /<ul><li>one<\/li><\/ul>/.test(safe));
check("external link gets rel=noopener/noreferrer/nofollow", /rel="noopener noreferrer nofollow"/.test(safe));
check("external link opens in new tab", /target="_blank"/.test(safe));

console.log("");
if (failures > 0) {
  console.error(`${failures} reading-sanitiser check(s) FAILED.`);
  process.exit(1);
}
console.log("All reading-sanitiser checks PASSED.");
