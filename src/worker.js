// src/worker.js: takes transcode jobs from RabbitMQ and turns each video into HLS renditions in MinIO.
const fs = require("fs");
const os = require("os");
const path = require("path");
const storage = require("./storage");
const queue = require("./queue");
const transcode = require("./transcode");

const statusKey = (id) => `videos/${id}/status.json`;
const contentType = (file) => (file.endsWith(".m3u8") ? "application/vnd.apple.mpegurl" : "video/mp2t");

// Update the video's status file, keeping what's already in it.
async function setStatus(videoId, changes) {
  const current = (await storage.getJson(statusKey(videoId))) || { videoId };
  await storage.putJson(statusKey(videoId), { ...current, ...changes });
}

// Every file in a folder and its subfolders, as paths like "360p/segment_000.ts".
function filesIn(dir, prefix = "") {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? filesIn(path.join(dir, entry.name), `${prefix}${entry.name}/`)
      : [`${prefix}${entry.name}`]);
}

// One job: download the original, make every rendition, upload the results, mark the video ready.
async function transcodeVideo({ videoId, key }) {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), `${videoId}-`));
  const startedAt = Date.now();
  try {
    await setStatus(videoId, { status: "transcoding", startedAt: new Date(startedAt).toISOString() });

    const input = path.join(workDir, "original.mp4");
    await storage.downloadToFile(key, input);
    const duration = await transcode.durationOf(input);

    for (const r of transcode.RENDITIONS) {
      const seconds = await transcode.makeRendition(input, workDir, r);
      console.log(`[worker] ${videoId}: ${r.name} done in ${seconds.toFixed(1)} s`);
    }
    fs.writeFileSync(path.join(workDir, "master.m3u8"), transcode.masterPlaylist());
    fs.rmSync(input); // the original is already in MinIO

    const files = filesIn(workDir);
    for (const file of files) {
      await storage.putFile(`videos/${videoId}/${file}`, path.join(workDir, file), contentType(file));
    }

    const seconds = (Date.now() - startedAt) / 1000;
    const perVideoMinute = seconds / (duration / 60);
    await setStatus(videoId, {
      status: "ready",
      finishedAt: new Date().toISOString(),
      durationSeconds: Math.round(duration),
      transcodeSeconds: Number(seconds.toFixed(1)),
      renditions: transcode.RENDITIONS.map((r) => r.name),
    });
    console.log(`[worker] ${videoId}: ready, ${files.length} files in videos/${videoId}/`);
    console.log(`[worker] ${videoId}: ${seconds.toFixed(1)} s for ${duration.toFixed(0)} s of video ` +
      `(${perVideoMinute.toFixed(1)} s of work per minute of video)`);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true }); // clean up the temporary files
  }
}

async function main() {
  await storage.ensureBucket();
  const channel = await queue.connect();
  await channel.prefetch(1); // RabbitMQ gives this worker one job at a time
  console.log("[worker] waiting for transcode jobs");

  channel.consume(queue.QUEUE, async (message) => {
    const job = JSON.parse(message.content.toString());
    const again = message.fields.redelivered ? " (redelivered: an earlier worker didn't finish it)" : "";
    console.log(`[worker] took job ${job.videoId}${again}`);

    try {
      await transcodeVideo(job);
    } catch (err) {
      console.error(`[worker] ${job.videoId} failed: ${err.message}`);
      await setStatus(job.videoId, { status: "failed", error: err.message }).catch(() => {});
    }
    channel.ack(message); // only now: the files are saved (or the job failed for good), so remove it from the queue
  });
}

main().catch((err) => {
  console.error(`[worker] could not start: ${err.message}`);
  process.exit(1);
});
