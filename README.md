# system-design-m25 — Lab 2 complete

Finished code for **Module 25, Lab 2: Chunked Upload Prototype**: the upload service (MinIO + RabbitMQ)
and an uploader that resumes interrupted uploads from the last completed chunk.

```bash
git clone -b lab-02-complete --single-branch https://github.com/poridhioss/system-design-m25.git
```

## What's inside

```text
├── Dockerfile               # node:22-alpine + ffmpeg
├── docker-compose.yml       # api (port 8252) + minio + rabbitmq
├── package.json
├── src/
│   ├── api.js               # upload sessions: start, receive chunks, report missing chunks, complete
│   ├── storage.js           # MinIO through the S3 API, including multipart upload
│   └── queue.js             # publishes transcode jobs to RabbitMQ
├── scripts/
│   ├── make-sample.sh       # makes a 90 s, ~90 MB test video with ffmpeg
│   ├── upload.js            # uploads in 5 MiB chunks and resumes (CRASH_AFTER=N simulates a dropped connection)
│   ├── verify.js            # compares the stored video with the local file (SHA-256)
│   ├── botec.js, check-design.js   # from Lab 1
└── design/youtube-design.md # from Lab 1
```
