// src/storage.js: talks to MinIO (object storage) through the standard S3 API
const {
  S3Client,
  HeadBucketCommand,
  CreateBucketCommand,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  CreateMultipartUploadCommand,
  UploadPartCommand,
  CompleteMultipartUploadCommand,
  ListObjectsV2Command,
} = require("@aws-sdk/client-s3");
const fs = require("fs");
const { pipeline } = require("stream/promises");

const BUCKET = process.env.BUCKET || "minitube";

const s3 = new S3Client({
  endpoint: process.env.S3_ENDPOINT || "http://localhost:9000",
  region: "us-east-1",   // MinIO ignores it, but the S3 client needs one
  forcePathStyle: true,  // http://minio:9000/minitube/key instead of http://minitube.minio:9000/key
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY || "minitube",
    secretAccessKey: process.env.S3_SECRET_KEY || "minitube-secret",
  },
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Create the bucket if it doesn't exist. MinIO may still be starting, so try for up to 30 s.
async function ensureBucket() {
  for (let attempt = 1; attempt <= 30; attempt++) {
    try {
      await s3.send(new HeadBucketCommand({ Bucket: BUCKET }));
      return;
    } catch (err) {
      if (err.name === "NotFound" || err.$metadata?.httpStatusCode === 404) {
        await s3.send(new CreateBucketCommand({ Bucket: BUCKET }));
        return;
      }
      await sleep(1000); // MinIO not ready yet
    }
  }
  throw new Error("MinIO did not answer within 30 s");
}

// Small JSON files: upload sessions and video status.
async function putJson(key, value) {
  await s3.send(new PutObjectCommand({
    Bucket: BUCKET, Key: key, Body: JSON.stringify(value, null, 2), ContentType: "application/json",
  }));
}

async function getJson(key) {
  try {
    const res = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
    return JSON.parse(await res.Body.transformToString());
  } catch (err) {
    if (err.name === "NoSuchKey") return null;
    throw err;
  }
}

// A readable stream of an object, for downloading it.
async function getStream(key) {
  const res = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
  return res.Body;
}

async function sizeOf(key) {
  const res = await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }));
  return res.ContentLength;
}

// Download an object into a local file (the worker needs the original on disk for ffmpeg).
async function downloadToFile(key, filePath) {
  await pipeline(await getStream(key), fs.createWriteStream(filePath));
}

// Upload a local file (a segment or a playlist).
async function putFile(key, filePath, contentType) {
  await s3.send(new PutObjectCommand({
    Bucket: BUCKET, Key: key, Body: fs.readFileSync(filePath), ContentType: contentType,
  }));
}

// All objects whose key starts with `prefix`, with their sizes.
async function list(prefix) {
  const objects = [];
  let token;
  do {
    const res = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: prefix, ContinuationToken: token }));
    for (const o of res.Contents || []) objects.push({ key: o.Key, size: o.Size });
    token = res.NextContinuationToken;
  } while (token);
  return objects;
}

async function getText(key) {
  const res = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
  return res.Body.transformToString();
}

// ---- Multipart upload: send a big object in parts, then join them --------------------

async function startMultipart(key, contentType) {
  const res = await s3.send(new CreateMultipartUploadCommand({ Bucket: BUCKET, Key: key, ContentType: contentType }));
  return res.UploadId;
}

// Part numbers start at 1. Sending the same part number again replaces it.
async function uploadPart(key, multipartId, partNumber, body) {
  const res = await s3.send(new UploadPartCommand({
    Bucket: BUCKET, Key: key, UploadId: multipartId, PartNumber: partNumber, Body: body,
  }));
  return res.ETag; // S3's fingerprint of the part, needed to join the parts later
}

async function completeMultipart(key, multipartId, parts) {
  await s3.send(new CompleteMultipartUploadCommand({
    Bucket: BUCKET, Key: key, UploadId: multipartId, MultipartUpload: { Parts: parts },
  }));
}

module.exports = {
  BUCKET, ensureBucket, putJson, getJson, getStream, sizeOf,
  startMultipart, uploadPart, completeMultipart,
  downloadToFile, putFile, list, getText,
};
