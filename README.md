# system-design-m25 — Lab 3 start

Starting point for **Module 25, Lab 3: Async Transcoding Worker**: Lab 2's upload service plus a worker that
turns each uploaded video into 360p and 720p HLS segments with ffmpeg. The worker acknowledges jobs **too early**;
finding and fixing that is part of the lab.

```bash
git clone -b lab-03-start --single-branch https://github.com/poridhioss/system-design-m25.git ~/code/minitube-transcode
```

## What's inside

```text
├── docker-compose.yml       # api (port 8253) + worker + minio + rabbitmq
├── src/
│   ├── worker.js            # takes transcode jobs, runs ffmpeg, uploads segments, marks the video ready
│   ├── transcode.js         # the ffmpeg commands: 360p and 720p HLS renditions + master playlist
│   ├── api.js, storage.js, queue.js   # from Lab 2 (storage.js gains download/upload/list helpers)
├── scripts/
│   ├── files.js             # lists a video's stored files and prints its master playlist
│   ├── race.js              # uploads N videos and times how long the worker(s) take
│   ├── upload.js, verify.js, make-sample.sh   # from Lab 2
└── design/youtube-design.md # from Lab 1
```
