# Design: MiniTube, a YouTube-like video service

**Author:** Reference design (Module 25, Lab 1)
**Date:** 2026-12-07

---

## R: Requirements

### Functional (what it must do)

> Ask yourself: what does an uploader do? What does a viewer do?

- Upload a video, even a large one, over a bad connection
- Convert every video into several qualities (360p, 720p, 1080p) for different screens and connections
- Watch a video in the browser, with the quality adjusting to the connection
- See a video's title, owner, status and view count
- Get a list of recommended videos

### Non-functional (how well it must do it)

> Ask yourself: what would users complain about first? Slow start? Lost videos? Downtime?

- A video starts playing within 2 seconds
- An uploaded video is never lost (durable storage: 3 copies)
- Watching keeps working even when uploading or transcoding is down (high availability for the read path)
- A new video is watchable within a few minutes of upload
- Handles a single video suddenly getting millions of views

### Out of scope

> Naming what you will **not** design keeps the document focused.

- Comments, likes, subscriptions, live streaming, ads, copyright detection

---

## E: Estimation

Output of `node scripts/botec.js` with the default assumptions:

```text
1. Traffic
  views per day                             500 M
  views per second (average / peak)         5.79 K / 11.6 K
  uploads per second (average / peak)       5.79 / 11.6
  views for every upload                    1 K : 1

2. Storage
  video minutes uploaded per day            2.5 M
  stored per video minute (all versions)    122 MB
  new storage per day (x3 copies)           917 TB
  new storage per year                      335 PB

3. Bandwidth
  people watching at the same time (avg)    1.39 M
  to viewers (average / peak)               3.47 Tbit/s / 6.94 Tbit/s
  from uploaders (average)                  13.9 Gbit/s

4. Transcoding
  CPU-core minutes per day                  5 M
  cores busy (average / peak)               3.47 K / 6.94 K
  servers at peak (32 cores each)           218
```

What the numbers tell us:

- Watching is about 1,000 times more common than uploading, so the watch path must scale first; the upload path can be slower and simpler.
- Storage grows by almost 1 PB per day and never shrinks, so storage is the biggest long-term cost. Old, rarely watched videos must move to cheaper storage.
- Bandwidth to viewers is in the terabits per second: no single data center can serve that, so a CDN close to viewers is required.
- Transcoding needs a few hundred servers at peak, and it can run in the background, so it fits a queue with a pool of workers that can grow and shrink.

---

## S: Storage

> Two kinds of data: small facts about videos (in a database) and the big video files (in object storage).

### Database: the `videos` table

| Column | Type | Why |
| --- | --- | --- |
| `video_id` | text, primary key | Every lookup uses it |
| `owner_id` | text, indexed | List a channel's videos |
| `title` | text | Shown on the page |
| `status` | text (`uploading`, `queued`, `transcoding`, `ready`, `failed`) | The player only shows `ready` videos |
| `duration_seconds` | integer | Shown on the page; used for cost estimates |
| `created_at` | timestamp | Sorting, and moving old videos to cheaper storage |

View counts are kept separately (see Metadata and view counts), because they change far more often than everything else.

### Object storage layout

```text
originals/<video_id>.mp4                 the uploaded file
videos/<video_id>/master.m3u8            the master playlist (lists the qualities)
videos/<video_id>/360p/index.m3u8        the 360p playlist
videos/<video_id>/360p/segment_000.ts    360p segments, 4 seconds each
videos/<video_id>/720p/...               the same for 720p
```

---

## H: High-level design

> The main parts and how they connect. The upload path is filled in for you; add the **watch path**: the viewer's player, the metadata service, and the CDN in front of object storage. The architecture diagram at the top of the lab shows all of them.

| Part | What it does | Talks to |
| --- | --- | --- |
| Uploader | Sends the video in chunks | Upload service |
| Upload service | Stores the original, queues a transcode job | Object storage, Queue |
| Queue | Holds transcode jobs until a worker is free | Transcoding workers |
| Transcoding workers | Make the 360p / 720p segments and playlists, set the status to ready | Object storage, Metadata DB |
| Viewer (player) | Loads the playlists and segments, adapts the quality to the connection | Metadata service, CDN |
| Metadata service | Answers with a video's title, status and playlist link | Metadata DB |
| CDN | Keeps copies of segments close to viewers | Object storage (on a cache miss) |

---

## A: APIs

| Endpoint | What it does |
| --- | --- |
| `POST /uploads` | Start an upload session; returns an upload id and chunk size |
| `PUT /uploads/:id/chunks/:n` | Upload one chunk |
| `GET /uploads/:id` | Which chunks have arrived (for resuming) |
| `POST /uploads/:id/complete` | Join the chunks and queue the transcode job |
| `GET /videos/:id` | Get a video's title, status and playlist link |
| `GET /hls/:id/master.m3u8` | Get the master playlist that the player loads (served through the CDN) |

---

## D: Detailed Design

### Chunked upload

> Why chunks? What happens when the connection drops at 80%? Where is the list of received chunks kept, and why there?

The client splits the file into 5 MiB chunks and uploads them one by one. If the connection drops at 80%, only the chunk in progress is lost: the client asks `GET /uploads/:id` which chunks the server has and sends only the missing ones. The list of received chunks is stored with the upload session in object storage, not in the upload server's memory, so a server restart doesn't lose uploads in progress. Sending the same chunk twice simply replaces it, so retries are safe.

### Transcoding pipeline

> Why transcode at all? Which versions do we make? Why does a queue sit between upload and transcoding? What if a worker crashes halfway?

Uploads come in every format and size, but players need a few standard versions: 360p for slow connections, 720p and 1080p for faster ones. Transcoding takes minutes of CPU per video, so the upload service only puts a job in a queue and answers immediately; a pool of workers takes jobs when they have capacity, and more workers can be added at peak. Each quality is independent, but the master playlist needs all of them first: a small job graph (DAG). A worker acknowledges a job only after its files are stored, so if it crashes halfway, the job is delivered again and redone. Writing the same files again is harmless.

### Delivery and adaptive bitrate

> Why cut videos into small segments? What is in a master playlist? How does the player choose a quality? What does the CDN do?

Each quality is cut into 4-second segments listed in a playlist (HLS). The master playlist lists the qualities with their bitrates. The player loads it, starts with a low quality, measures how fast segments arrive, and switches up or down between segments: adaptive bitrate. Small segments mean playback starts after the first few seconds are downloaded, not the whole file. The CDN keeps copies of segments close to viewers, so popular videos are served from the edge and object storage only sees cache misses.

### Metadata and view counts

> Where do title, owner and status live? A viral video gets thousands of views per second: why is one counter row a problem, and what helps?

Title, owner and status live in the `videos` table and change rarely, so they cache well. View counts are different: a viral video could mean thousands of updates per second to one row, which locks and becomes a hot spot. Instead, views are sent as events to a stream (Kafka fits well), and a counter service adds them up in batches; alternatively the counter is split into many sharded counters that are summed when read. The shown count can be a few seconds behind, which users accept.

### Recommendations

> What signals tell us someone liked a video? Do we compute recommendations while the page loads, or ahead of time?

Watch time is the strongest signal (finishing a video says more than clicking on it), plus likes and searches. These events flow into a pipeline that turns them into features, and a model is trained offline. Recommendations are computed ahead of time for each user and stored, so loading the page is only a fast lookup, not a model run.

---

## E: Evaluation

### Bottlenecks

> Name at least one transcoding bottleneck and one delivery bottleneck, and how the design handles each.

- **Transcoding:** transcoding is CPU-bound; a burst of uploads makes the queue grow and new videos take longer to become watchable. The queue absorbs the burst, and the worker pool scales with queue length. Short videos can be prioritised so most uploads stay fast.
- **Delivery:** terabits per second of video can't come from one place. The CDN serves popular segments from the edge; the risk is cache misses for the long tail of rarely watched videos, which go back to object storage.

### Storage cost

> Storage grows by hundreds of TB per day. Do all videos need fast, expensive storage forever?

No. Most views go to recent and popular videos. New videos stay on hot storage; after a few months without views, segments move to warm, then cold storage. Rarely watched old videos could even keep only the original and the 360p version, and recreate other versions on demand.

### A video goes viral

> One video suddenly gets 1% of all views. What breaks first, and what saves us?

Its segments become the hottest objects in the system. Without a CDN, the object storage nodes holding them would be overwhelmed. With a CDN, every edge caches them after the first request, so the extra load mostly stays at the edge. The view counter for that video is the other hot spot, handled by batching or sharded counters.

### Measured on a real system

These rows are filled in with real measurements in Lab 4.

| Measure | Estimate (above) | Measured in Lab 4 |
| --- | --- | --- |
| CPU-core minutes to transcode 1 video minute | 2 | 1.3 (38 s per video minute on 2 cores) |
| Upload speed | not estimated | 30 MB/s (uploader and API on the same machine) |
| Stored MB per video minute (original + 720p + 360p, one copy) | 85 MB | 89 MB |

---

## D: Distinctive Component

> What is the one part that makes this system different from an ordinary web app? Why is it hard?

The video pipeline: every upload becomes many files (qualities × segments) that must be produced in the background and then served at enormous bandwidth. It's hard because it combines very slow, CPU-heavy work (transcoding) with very fast, very high-volume reads (segment delivery), and each side needs its own scaling: a worker pool behind a queue for one, a CDN for the other.

---

## Reflection

> Answer in 3–5 lines after Lab 4, using your measured numbers.

1. How does your measured transcode time per minute of video compare to the fleet size you estimated?

   We measured 1.3 CPU-core minutes per video minute for two renditions (360p + 720p), against an estimate of 2 for three renditions including 1080p. Adding 1080p would bring the measured number close to the estimate, so the fleet size of about 200 servers at peak is the right size; with only two renditions it would be closer to 140.

2. What is the bottleneck: CPU, disk I/O, or the queue? How do you know?

   CPU. ffmpeg kept both cores busy (user time about twice the real time), and a second worker on the same 2-core machine made each video take twice as long, so the batch finished in the same total time. The queue only held jobs until a worker was free, and moving the 92 MB original in and out of MinIO took about a second, much less than the 56 s of transcoding.
