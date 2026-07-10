// tests/youtube.check.mjs
// PURE unit check of the YouTube validator/embed builder. Imports the REAL
// production module (lib/player/youtube.ts). Run with: node tests/youtube.check.mjs
import {
  extractYouTubeId,
  isValidYouTube,
  youTubeEmbedUrl,
  youTubeWatchUrl,
} from "../lib/player/youtube.ts";

let failures = 0;
function check(name, cond) {
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
}

console.log("Valid ids / URLs are accepted:");
check("bare 11-char id", extractYouTubeId("80oaiSnybPc") === "80oaiSnybPc");
check("watch URL", extractYouTubeId("https://www.youtube.com/watch?v=80oaiSnybPc") === "80oaiSnybPc");
check("youtu.be short URL", extractYouTubeId("https://youtu.be/80oaiSnybPc") === "80oaiSnybPc");
check("embed URL", extractYouTubeId("https://www.youtube.com/embed/80oaiSnybPc") === "80oaiSnybPc");
check("OLX speed:id form", extractYouTubeId("1.00:80oaiSnybPc") === "80oaiSnybPc");
check("nocookie host", extractYouTubeId("https://www.youtube-nocookie.com/embed/80oaiSnybPc") === "80oaiSnybPc");
check("isValidYouTube true for id", isValidYouTube("80oaiSnybPc"));

console.log("Embed/watch URLs are built by us from the validated id:");
check("embed uses privacy host", youTubeEmbedUrl("80oaiSnybPc") === "https://www.youtube-nocookie.com/embed/80oaiSnybPc");
check("watch URL built", youTubeWatchUrl("80oaiSnybPc") === "https://www.youtube.com/watch?v=80oaiSnybPc");

console.log("Unsafe / malformed inputs are rejected:");
check("arbitrary iframe HTML rejected", extractYouTubeId('<iframe src="http://evil.example/x"></iframe>') === null);
check("non-YouTube host rejected", extractYouTubeId("https://vimeo.com/12345") === null);
check("evil host with youtube in path rejected", extractYouTubeId("https://evil.example/youtube.com/watch?v=80oaiSnybPc") === null);
check("javascript URL rejected", extractYouTubeId("javascript:alert(1)") === null);
check("too-short id rejected", extractYouTubeId("short") === null);
check("empty rejected", extractYouTubeId("") === null);
check("null rejected", extractYouTubeId(null) === null);
check("embed URL null for invalid", youTubeEmbedUrl("https://vimeo.com/1") === null);
check("isValidYouTube false for iframe", !isValidYouTube('<iframe src="x"></iframe>'));

console.log("");
if (failures > 0) {
  console.error(`${failures} youtube check(s) FAILED.`);
  process.exit(1);
}
console.log("All youtube checks PASSED.");
