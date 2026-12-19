// scripts/check-design.js: check that the design doc is complete. Prints PASS or FAIL for each check.
// Usage: node scripts/check-design.js [path]   (default: design/youtube-design.md)
const fs = require("fs");

const file = process.argv[2] || "design/youtube-design.md";
let doc;
try {
  doc = fs.readFileSync(file, "utf8");
} catch {
  console.log(`FAIL  cannot read ${file}`);
  process.exit(1);
}

const results = [];
function check(name, ok, detail) {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

// The text under a heading that contains `words`, up to the next heading of the same level or higher.
function section(words, level = 2) {
  const lines = doc.split("\n");
  const isHeading = (l, max) => { const m = l.match(/^(#+)\s/); return m && m[1].length <= max; };
  const start = lines.findIndex((l) => isHeading(l, level) && l.toLowerCase().includes(words.toLowerCase()));
  if (start === -1) return "";
  const end = lines.findIndex((l, i) => i > start && isHeading(l, level));
  return lines.slice(start + 1, end === -1 ? undefined : end).join("\n");
}

// Text a student wrote: without the "> Ask yourself" hints, comments, TODO lines and blank lines.
const ownText = (text) => text
  .split("\n")
  .filter((l) => l.trim() && !l.trim().startsWith(">") && !l.trim().startsWith("%%") && !l.includes("TODO"))
  .join("\n");

const bullets = (text) => text.split("\n").filter((l) => /^\s*-\s+\S/.test(l) && !l.includes("TODO"));

// 1. All eight RESHADED sections
const sections = ["Requirements", "Estimation", "Storage", "High-level design", "APIs",
  "Detailed Design", "Evaluation", "Distinctive Component"];
const missing = sections.filter((s) => ownText(section(s)).trim() === "");
check("all 8 RESHADED sections are there and filled in", missing.length === 0,
  missing.length ? `missing or empty: ${missing.join(", ")}` : "");

// 2. Requirements
const functional = bullets(section("Functional", 3)).length;
const nonFunctional = bullets(section("Non-functional", 3)).length;
check("at least 3 functional and 3 non-functional requirements", functional >= 3 && nonFunctional >= 3,
  `found ${functional} functional, ${nonFunctional} non-functional`);

// 3. Estimation uses the calculator output
check("the estimation includes the botec.js output", /views per second/.test(section("Estimation")));

// 4. The high-level design includes the watch path
const highLevel = ownText(section("High-level design"));
check("the high-level design includes the watch path (player, metadata service, CDN)",
  /cdn/i.test(highLevel) && /viewer|player/i.test(highLevel) && /metadata service/i.test(highLevel));

// 5. The five detailed-design areas
const areas = ["Chunked upload", "Transcoding pipeline", "Delivery", "Metadata", "Recommendations"];
const emptyAreas = areas.filter((a) => ownText(section(a, 3)).replace(/TODO/g, "").trim().length < 40);
check("all 5 detailed-design areas are explained", emptyAreas.length === 0,
  emptyAreas.length ? `too short or empty: ${emptyAreas.join(", ")}` : "");

// 6. Evaluation names a transcoding and a delivery bottleneck
const bottlenecks = section("Bottlenecks", 3);
check("the evaluation names a transcoding and a delivery bottleneck",
  /transcod/i.test(bottlenecks) && /(deliver|cdn|bandwidth)/i.test(bottlenecks) && !bottlenecks.includes("TODO"));

// 7. Nothing left unfinished
const todos = (doc.match(/TODO/g) || []).length;
check("no TODO left", todos === 0, todos ? `${todos} left` : "");

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} checks passed`);
process.exit(passed === results.length ? 0 : 1);
