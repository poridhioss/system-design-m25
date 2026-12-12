// src/api.js: the upload service. Videos arrive in chunks; a finished upload queues a transcode job.
const express = require("express");
const { randomBytes } = require("crypto");
const storage = require("./storage");
const queue = require("./queue");

const CHUNK_SIZE = 5 * 1024 * 1024; // 5 MiB: the smallest part S3 allows (except the last one)

const app = express();
app.use(express.json());

const sessionKey = (id) => `sessions/${id}.json`;     // the upload session: which chunks arrived
const statusKey = (id) => `videos/${id}/status.json`; // the video's status: queued, ready, ...
const originalKey = (id) => `originals/${id}.mp4`;    // the uploaded file itself

// Which chunks the server has, and which are still missing.
function chunkReport(session) {
  const received = Object.keys(session.parts).map(Number).sort((a, b) => a - b);
  const missing = [];
  for (let n = 0; n < session.totalChunks; n++) if (!(n in session.parts)) missing.push(n);
  return { received, missing };
}

// 1. Start an upload: create a session and an S3 multipart upload.
app.post("/uploads", async (req, res) => {
  const { filename, size } = req.body || {};
  if (!filename || !Number.isInteger(size) || size <= 0) {
    return res.status(400).json({ error: "filename and size (in bytes) are required" });
  }
  const id = randomBytes(4).toString("hex"); // e.g. "a3f09c1e": the upload id is also the video id
  const session = {
    id,
    filename,
    size,
    chunkSize: CHUNK_SIZE,
    totalChunks: Math.ceil(size / CHUNK_SIZE),
    key: originalKey(id),
    multipartId: await storage.startMultipart(originalKey(id), "video/mp4"),
    parts: {}, // chunk number -> ETag, filled in as chunks arrive
    status: "uploading",
  };
  await storage.putJson(sessionKey(id), session);
  console.log(`[api] upload ${id} started: ${filename}, ${session.totalChunks} chunks`);
  res.status(201).json({ uploadId: id, chunkSize: CHUNK_SIZE, totalChunks: session.totalChunks });
});

// 2. Receive one chunk. Sending the same chunk again simply replaces it.
app.put("/uploads/:id/chunks/:n", express.raw({ type: "*/*", limit: "6mb" }), async (req, res) => {
  const session = await storage.getJson(sessionKey(req.params.id));
  if (!session) return res.status(404).json({ error: "no such upload" });
  if (session.status !== "uploading") return res.status(409).json({ error: "upload already completed" });

  const n = Number(req.params.n);
  if (!Number.isInteger(n) || n < 0 || n >= session.totalChunks) {
    return res.status(400).json({ error: `chunk must be 0..${session.totalChunks - 1}` });
  }
  const expected = Math.min(session.chunkSize, session.size - n * session.chunkSize);
  if (!Buffer.isBuffer(req.body) || req.body.length !== expected) {
    return res.status(400).json({ error: `chunk ${n} must be ${expected} bytes` });
  }

  session.parts[n] = await storage.uploadPart(session.key, session.multipartId, n + 1, req.body);
  await storage.putJson(sessionKey(session.id), session); // remember it in MinIO, not in memory
  res.json({ chunk: n, received: Object.keys(session.parts).length, totalChunks: session.totalChunks });
});

// 3. Ask which chunks have arrived (the chunk manifest).
app.get("/uploads/:id", async (req, res) => {
  const session = await storage.getJson(sessionKey(req.params.id));
  if (!session) return res.status(404).json({ error: "no such upload" });
  const { received, missing } = chunkReport(session);
  res.json({
    uploadId: session.id, filename: session.filename, status: session.status,
    totalChunks: session.totalChunks, received, missing,
  });
});

// 4. Finish: join the chunks into one file and queue the transcode job.
app.post("/uploads/:id/complete", async (req, res) => {
  const session = await storage.getJson(sessionKey(req.params.id));
  if (!session) return res.status(404).json({ error: "no such upload" });
  if (session.status === "complete") return res.json({ videoId: session.id, status: "queued" }); // asked twice

  const { missing } = chunkReport(session);
  if (missing.length > 0) return res.status(409).json({ error: "chunks are missing", missing });

  const parts = Object.entries(session.parts)
    .map(([n, etag]) => ({ PartNumber: Number(n) + 1, ETag: etag }))
    .sort((a, b) => a.PartNumber - b.PartNumber);
  await storage.completeMultipart(session.key, session.multipartId, parts);

  await storage.putJson(statusKey(session.id), { videoId: session.id, status: "queued", filename: session.filename });
  await queue.publishJob({ videoId: session.id, key: session.key });
  session.status = "complete";
  await storage.putJson(sessionKey(session.id), session);

  console.log(`[api] upload ${session.id} complete: ${session.totalChunks} chunks joined, transcode job queued`);
  res.json({ videoId: session.id, status: "queued" });
});

// A video's status, plus the stored file's size once the upload is complete.
app.get("/videos/:id", async (req, res) => {
  const status = await storage.getJson(statusKey(req.params.id));
  if (!status) return res.status(404).json({ error: "no such video" });
  res.json({ ...status, originalBytes: await storage.sizeOf(originalKey(req.params.id)) });
});

async function main() {
  await storage.ensureBucket();
  console.log(`[api] connected to MinIO, bucket "${storage.BUCKET}" ready`);
  await queue.connect();
  console.log(`[api] connected to RabbitMQ, queue "${queue.QUEUE}" ready`);
  app.listen(3000, () => console.log("[api] listening on port 3000"));
}

main().catch((err) => {
  console.error(`[api] could not start: ${err.message}`);
  process.exit(1);
});
