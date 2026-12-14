// src/transcode.js: the ffmpeg part. Turns one video into HLS renditions (360p, 720p) and a master playlist.
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

// The bitrate ladder: one entry per quality we create.
const RENDITIONS = [
  { name: "360p", width: 640, height: 360, videoKbps: 800, audioKbps: 96 },
  { name: "720p", width: 1280, height: 720, videoKbps: 2500, audioKbps: 128 },
];
const SEGMENT_SECONDS = 4;

// Run a command and wait for it. Rejects with the program's error output if it fails.
function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args);
    let output = "";
    child.stdout.on("data", (d) => (output += d));
    child.stderr.on("data", (d) => (output += d));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(output) : reject(new Error(`${command} failed: ${output.trim()}`))));
  });
}

// How long the video is, in seconds.
async function durationOf(file) {
  const out = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]);
  return Number(out.trim());
}

// The ffmpeg arguments for one rendition: resize, encode, and cut into 4-second HLS segments.
function ffmpegArgs(input, outDir, r) {
  return [
    "-y", "-loglevel", "error",
    "-i", input,
    "-vf", `scale=${r.width}:${r.height}`,
    "-c:v", "libx264", "-preset", "veryfast",
    "-b:v", `${r.videoKbps}k`, "-maxrate", `${r.videoKbps}k`, "-bufsize", `${r.videoKbps * 2}k`,
    // A keyframe every 4 s, so every quality is cut at the same moments and the player can switch cleanly.
    "-force_key_frames", `expr:gte(t,n_forced*${SEGMENT_SECONDS})`,
    "-c:a", "aac", "-b:a", `${r.audioKbps}k`,
    "-f", "hls", "-hls_time", String(SEGMENT_SECONDS), "-hls_playlist_type", "vod",
    "-hls_segment_filename", path.join(outDir, "segment_%03d.ts"),
    path.join(outDir, "index.m3u8"),
  ];
}

// Make one rendition. Returns how many seconds it took.
async function makeRendition(input, workDir, r) {
  const outDir = path.join(workDir, r.name);
  fs.mkdirSync(outDir, { recursive: true });
  const startedAt = Date.now();
  await run("ffmpeg", ffmpegArgs(input, outDir, r));
  return (Date.now() - startedAt) / 1000;
}

// The master playlist: one entry per rendition, so the player can choose.
function masterPlaylist() {
  const lines = ["#EXTM3U", "#EXT-X-VERSION:3"];
  for (const r of RENDITIONS) {
    lines.push(`#EXT-X-STREAM-INF:BANDWIDTH=${(r.videoKbps + r.audioKbps) * 1000},RESOLUTION=${r.width}x${r.height}`);
    lines.push(`${r.name}/index.m3u8`);
  }
  return lines.join("\n") + "\n";
}

module.exports = { RENDITIONS, durationOf, makeRendition, masterPlaylist, ffmpegArgs };
