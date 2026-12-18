// scripts/check-slice.js: run the whole vertical slice once (upload with a dropped connection, transcode,
// serve through /hls) and check every part. Prints PASS/FAIL, then the measured numbers for the design doc.
// Usage: node scripts/check-slice.js          (the full run, about 2 minutes)
//        node scripts/check-slice.js --doc    (only check the design doc, after you've filled it in)
const { execFile } = require("child_process");
const fs = require("fs");
const os = require("os");
const storage = require("../src/storage");

const API = process.env.API_URL || "http://localhost:3000";
const SAMPLE = "samples/sample.mp4";
const DOC = "design/youtube-design.md";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];

function check(name, ok, detail) {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

// Run upload.js and return everything it printed (also when it ends with an error, like the simulated crash).
function upload(env = {}) {
  return new Promise((resolve) => {
    execFile("node", ["scripts/upload.js", SAMPLE], { env: { ...process.env, ...env } },
      (err, stdout, stderr) => resolve(stdout + stderr));
  });
}

async function checkSlice() {
  console.log("The slice: upload -> transcode -> HLS\n");
  if (!fs.existsSync(SAMPLE)) throw new Error(`${SAMPLE} is missing: run sh scripts/make-sample.sh first`);
  fs.rmSync(`${SAMPLE}.upload.json`, { force: true }); // start a fresh upload

  // 1. Upload, drop the connection after 7 chunks, then resume.
  await upload({ CRASH_AFTER: "7" });
  const resumed = await upload();
  const videoId = (resumed.match(/video ([0-9a-f]+) is queued/) || [])[1];
  check("an interrupted upload resumes and completes",
    Boolean(videoId) && /the server already has 7 of/.test(resumed),
    videoId ? `video ${videoId}` : "upload did not complete");
  if (!videoId) return null;
  const uploadMBps = Number((resumed.match(/\(([\d.]+) MB\/s\)/) || [])[1]);

  // 2. Wait for the worker.
  let status = {};
  const waitStart = Date.now();
  while (Date.now() - waitStart < 300_000) {
    status = await (await fetch(`${API}/videos/${videoId}`)).json();
    if (status.status === "ready" || status.status === "failed") break;
    await sleep(2000);
  }
  check("the video is transcoded within 5 minutes", status.status === "ready",
    `status ${status.status} after ${Math.round((Date.now() - waitStart) / 1000)} s`);
  if (status.status !== "ready") return null;

  // 3. The master playlist lists both renditions.
  const master = await (await fetch(`${API}/hls/${videoId}/master.m3u8`)).text();
  check("the master playlist lists 360p and 720p", master.includes("360p/index.m3u8") && master.includes("720p/index.m3u8"));

  // 4. The first segment of each rendition can be downloaded through /hls.
  const segmentResults = [];
  for (const rendition of ["360p", "720p"]) {
    const playlist = await (await fetch(`${API}/hls/${videoId}/${rendition}/index.m3u8`)).text();
    const first = playlist.split("\n").find((line) => line && !line.startsWith("#"));
    const res = await fetch(`${API}/hls/${videoId}/${rendition}/${first}`);
    const bytes = (await res.arrayBuffer()).byteLength;
    segmentResults.push(res.ok && res.headers.get("content-type") === "video/mp2t" && bytes > 0);
  }
  check("a segment of each rendition downloads through /hls", segmentResults.every(Boolean));

  // 5. The player page is served.
  const page = await fetch(`${API}/watch/${videoId}`);
  check("the player page loads", page.ok && (await page.text()).includes("hls.js"));

  // The measurements for the design doc.
  const minutes = status.durationSeconds / 60;
  const secondsPerMinute = status.transcodeSeconds / minutes;
  const cores = os.cpus().length;
  const coreMinutes = (secondsPerMinute * cores) / 60;
  const originalBytes = await storage.sizeOf(`originals/${videoId}.mp4`);
  const renditionBytes = (await storage.list(`videos/${videoId}/`)).reduce((sum, o) => sum + o.size, 0);
  const mbPerMinute = (originalBytes + renditionBytes) / 1e6 / minutes;

  return { videoId, uploadMBps, secondsPerMinute, cores, coreMinutes, mbPerMinute };
}

function checkDoc() {
  console.log("\nThe design doc\n");
  const doc = fs.existsSync(DOC) ? fs.readFileSync(DOC, "utf8") : "";
  check("the Evaluation has your measured numbers", doc !== "" && !doc.includes("(measured in Lab 4)"),
    doc === "" ? `${DOC} not found` : doc.includes("(measured in Lab 4)") ? "some rows still say (measured in Lab 4)" : "");

  const lines = doc.split("\n");
  const start = lines.findIndex((l) => /^##\s+Reflection/i.test(l));
  const answer = start === -1 ? [] : lines.slice(start + 1).filter((l) => l.trim() && !l.startsWith(">") && !l.includes("TODO"));
  check("the design doc has a Reflection with your answers", answer.length >= 2,
    start === -1 ? "no ## Reflection section" : `${answer.length} lines of answer`);
}

async function main() {
  const docOnly = process.argv.includes("--doc");
  let m = null;
  if (!docOnly) m = await checkSlice();
  checkDoc();

  if (m) {
    console.log("\nMeasured on this machine (paste these rows into the Evaluation table):\n");
    console.log(`| CPU-core minutes to transcode 1 video minute | 2 | ${m.coreMinutes.toFixed(1)} (${m.secondsPerMinute.toFixed(0)} s per video minute on ${m.cores} cores) |`);
    console.log(`| Upload speed | not estimated | ${m.uploadMBps.toFixed(0)} MB/s (uploader and API on the same machine) |`);
    console.log(`| Stored MB per video minute (original + 720p + 360p, one copy) | 85 MB | ${m.mbPerMinute.toFixed(0)} MB |`);
    console.log(`\nWatch it: /watch/${m.videoId}`);
  }

  const passed = results.filter(Boolean).length;
  console.log(`\n${passed}/${results.length} checks passed`);
  process.exit(passed === results.length ? 0 : 1);
}

main().catch((err) => {
  console.error(`check-slice: ${err.message}`);
  process.exit(1);
});
