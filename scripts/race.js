// scripts/race.js: upload the sample video N times, wait until all are transcoded, and time the whole batch.
// Usage: node scripts/race.js [N]   (default 2)
const { execFileSync } = require("child_process");

const API = process.env.API_URL || "http://localhost:3000";
const N = Number(process.argv[2] || 2);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  // 1. Upload the same sample N times (each run of upload.js makes a new video).
  const ids = [];
  for (let i = 1; i <= N; i++) {
    const output = execFileSync("node", ["scripts/upload.js", "samples/sample.mp4"]).toString();
    const id = output.match(/video ([0-9a-f]+) is queued/)[1];
    ids.push(id);
    console.log(`uploaded video ${i}/${N}: ${id}`);
  }

  // 2. Wait until every video is ready.
  console.log("waiting for the worker(s)...");
  let statuses = [];
  for (;;) {
    statuses = await Promise.all(ids.map(async (id) => (await fetch(`${API}/videos/${id}`)).json()));
    if (statuses.every((s) => s.status === "ready" || s.status === "failed")) break;
    await sleep(1000);
  }

  // 3. Report: each video, and the whole batch from the first start to the last finish.
  const first = Math.min(...statuses.map((s) => Date.parse(s.startedAt)));
  const last = Math.max(...statuses.map((s) => Date.parse(s.finishedAt)));
  for (const s of statuses) {
    const startedAfter = (Date.parse(s.startedAt) - first) / 1000;
    console.log(`  ${s.videoId}: ${s.status}, started at +${startedAfter.toFixed(1)} s, took ${s.transcodeSeconds} s`);
  }
  console.log(`all ${N} videos transcoded in ${((last - first) / 1000).toFixed(1)} s`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
