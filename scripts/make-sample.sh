#!/bin/sh
# scripts/make-sample.sh: make a test video with ffmpeg: a moving test pattern with a beep.
# No download and no copyright question. Usage: sh scripts/make-sample.sh [seconds]   (default 90)
LENGTH=${1:-90}
mkdir -p samples

# 720p at a steady 8 Mbit/s, like a phone recording, so 90 s is about 90 MB.
ffmpeg -y -loglevel error \
  -f lavfi -i "testsrc2=size=1280x720:rate=30:duration=$LENGTH" \
  -f lavfi -i "sine=frequency=440:sample_rate=48000:duration=$LENGTH" \
  -c:v libx264 -preset veryfast -pix_fmt yuv420p \
  -b:v 8M -minrate 8M -maxrate 8M -bufsize 16M -x264-params nal-hrd=cbr \
  -c:a aac -b:a 128k -shortest \
  samples/sample.mp4

ls -lh samples/sample.mp4
