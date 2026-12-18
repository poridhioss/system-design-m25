# system-design-m25 — Lab 4 complete

Finished code for **Module 25, Lab 4: Integration: YouTube Vertical Slice**: the full MiniTube pipeline
(chunked upload → RabbitMQ → ffmpeg worker → MinIO) plus the watch path: a player page with hls.js and an
`/hls` route that serves playlists and segments. The design doc has measured numbers and a reflection.


```bash
git clone -b lab-04-complete --single-branch https://github.com/poridhioss/system-design-m25.git
```

## What's inside

```text
├── docker-compose.yml       # api (port 8254) + worker + minio + rabbitmq
├── public/watch.html        # the player: hls.js, current quality, bandwidth estimate, quality buttons
├── src/
│   ├── api.js               # uploads (Lab 2) + home page, /watch/:id and /hls/:id/... (Lab 4)
│   ├── worker.js, transcode.js   # from Lab 3 (acks after the work)
│   ├── storage.js, queue.js
├── scripts/
│   ├── check-slice.js       # PASS/FAIL for the whole slice + measured numbers (--doc: only the design doc)
│   ├── upload.js, make-sample.sh, verify.js, files.js, race.js, botec.js, check-design.js
└── design/youtube-design.md # the full design: measured numbers in the Evaluation, and the reflection
```
