// scripts/files.js: show what the worker stored for a video, and the master playlist.
// Usage: node scripts/files.js <videoId>
const storage = require("../src/storage");

async function main() {
  const videoId = process.argv[2];
  if (!videoId) throw new Error("usage: node scripts/files.js <videoId>");

  const objects = await storage.list(`videos/${videoId}/`);
  if (objects.length === 0) throw new Error(`nothing stored under videos/${videoId}/ yet`);

  // Group the files by folder: 360p/, 720p/, and the top level.
  const groups = {};
  for (const o of objects) {
    const rest = o.key.slice(`videos/${videoId}/`.length);
    const folder = rest.includes("/") ? rest.split("/")[0] : "(top level)";
    groups[folder] = groups[folder] || { files: 0, bytes: 0 };
    groups[folder].files += 1;
    groups[folder].bytes += o.size;
  }

  console.log(`Files in videos/${videoId}/`);
  for (const [folder, g] of Object.entries(groups)) {
    console.log(`  ${folder.padEnd(12)} ${String(g.files).padStart(3)} files  ${(g.bytes / 1e6).toFixed(1).padStart(6)} MB`);
  }

  const status = await storage.getJson(`videos/${videoId}/status.json`);
  const originalBytes = await storage.sizeOf(`originals/${videoId}.mp4`);
  const renditionBytes = objects.reduce((sum, o) => sum + o.size, 0);
  if (status && status.durationSeconds) {
    const minutes = status.durationSeconds / 60;
    console.log(`\nStored per minute of video: ${(originalBytes / 1e6 / minutes).toFixed(1)} MB original` +
      ` + ${(renditionBytes / 1e6 / minutes).toFixed(1)} MB renditions` +
      ` = ${((originalBytes + renditionBytes) / 1e6 / minutes).toFixed(1)} MB`);
  }

  console.log("\nmaster.m3u8:");
  console.log((await storage.getText(`videos/${videoId}/master.m3u8`)).trimEnd());
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
