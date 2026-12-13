// scripts/verify.js: check that the stored video is exactly the same as the local file.
// Usage: node scripts/verify.js <videoId> <file>
const fs = require("fs");
const { createHash } = require("crypto");
const storage = require("../src/storage");

// SHA-256 fingerprint of a stream: change a single byte and it changes completely.
async function fingerprint(stream) {
  const hash = createHash("sha256");
  for await (const piece of stream) hash.update(piece);
  return hash.digest("hex");
}

// Right after an upload completes, the joined video can take a moment to appear. Try for up to 5 s.
async function openStored(key) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await storage.getStream(key);
    } catch (err) {
      if (err.name !== "NoSuchKey" || attempt === 5) throw err;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

async function main() {
  const [videoId, file] = process.argv.slice(2);
  if (!videoId || !file) throw new Error("usage: node scripts/verify.js <videoId> <file>");

  const local = await fingerprint(fs.createReadStream(file));
  const stored = await fingerprint(await openStored(`originals/${videoId}.mp4`));

  console.log(`local file:   ${local}`);
  console.log(`stored video: ${stored}`);
  console.log(local === stored ? "MATCH: the stored video is identical" : "DIFFERENT: the stored video is not the same file");
  process.exit(local === stored ? 0 : 1);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
