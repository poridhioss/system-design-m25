// scripts/upload.js: upload a video in 5 MiB chunks, then ask the server to queue it for transcoding.
// Usage: node scripts/upload.js <file>
// Set CRASH_AFTER=N to stop after N chunks, like a dropped connection.
const fs = require("fs");
const path = require("path");

const API = process.env.API_URL || "http://localhost:3000";
const CRASH_AFTER = Number(process.env.CRASH_AFTER || 0);

// Call the upload API; stop with the server's error message if it answers with an error.
async function api(method, urlPath, body) {
  const isChunk = Buffer.isBuffer(body);
  const res = await fetch(`${API}${urlPath}`, {
    method,
    headers: { "Content-Type": isChunk ? "application/octet-stream" : "application/json" },
    body: body === undefined ? undefined : isChunk ? body : JSON.stringify(body),
  });
  const answer = await res.json();
  if (!res.ok) throw new Error(`${method} ${urlPath}: ${res.status} ${answer.error || ""}`);
  return answer;
}

// The upload id is saved next to the file, so a second run can find it again.
const savedFile = (file) => `${file}.upload.json`;

// Continue the earlier upload of this file if there is one; otherwise start a new one.
async function getUpload(file, size) {
  if (fs.existsSync(savedFile(file))) {
    const saved = JSON.parse(fs.readFileSync(savedFile(file), "utf8"));
    if (saved.size === size) {
      console.log(`resuming upload ${saved.uploadId}`);
      return saved.uploadId;
    }
  }
  const created = await api("POST", "/uploads", { filename: path.basename(file), size });
  fs.writeFileSync(savedFile(file), JSON.stringify({ uploadId: created.uploadId, size }));
  console.log(`started upload ${created.uploadId}: ${created.totalChunks} chunks of 5 MiB`);
  return created.uploadId;
}

// Which chunks to send: only the ones the server doesn't have yet.
function chunksToSend(upload) {
  if (upload.received.length > 0) {
    console.log(`the server already has ${upload.received.length} of ${upload.totalChunks} chunks`);
  }
  return upload.missing;
}

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error("usage: node scripts/upload.js <file>");
  const size = fs.statSync(file).size;

  const uploadId = await getUpload(file, size);
  const upload = await api("GET", `/uploads/${uploadId}`);
  const todo = chunksToSend(upload);
  const chunkSize = 5 * 1024 * 1024;

  const fd = fs.openSync(file, "r");
  const startedAt = Date.now();
  let bytesSent = 0;

  for (const [i, n] of todo.entries()) {
    const length = Math.min(chunkSize, size - n * chunkSize);
    const chunk = Buffer.alloc(length);
    fs.readSync(fd, chunk, 0, length, n * chunkSize); // read only this chunk from the file
    await api("PUT", `/uploads/${uploadId}/chunks/${n}`, chunk);
    bytesSent += length;
    console.log(`  chunk ${String(n + 1).padStart(2)}/${upload.totalChunks} sent`);

    if (CRASH_AFTER && i + 1 === CRASH_AFTER) {
      console.log(`simulated crash: connection lost after ${CRASH_AFTER} chunks`);
      process.exitCode = 1; // end with an error, like a real crash
      return;
    }
  }
  fs.closeSync(fd);

  const done = await api("POST", `/uploads/${uploadId}/complete`);
  fs.rmSync(savedFile(file)); // finished: the next run of this file is a new upload
  const seconds = (Date.now() - startedAt) / 1000;
  const mb = bytesSent / 1e6;
  console.log(`upload complete: video ${done.videoId} is ${done.status}`);
  console.log(`sent ${todo.length} chunks, ${mb.toFixed(1)} MB in ${seconds.toFixed(1)} s (${(mb / seconds).toFixed(1)} MB/s)`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
