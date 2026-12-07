# system-design-m25 — Lab 1 complete

Finished work for **Module 25, Lab 1: Full YouTube Design Doc**: a complete RESHADED design document
for MiniTube, a YouTube-like video service, plus the two scripts used in the lab.

Later labs start from this branch:

```bash
git clone -b lab-01-complete --single-branch https://github.com/poridhioss/system-design-m25.git
```

## What's inside

```text
├── design/
│   └── youtube-design.md   # reference design: all 8 RESHADED sections, 5 detailed-design areas
└── scripts/
    ├── botec.js            # back-of-the-envelope estimates from editable assumptions
    └── check-design.js     # PASS/FAIL check that the design doc is complete
```

## Run it

No Node.js needed on the machine, only Docker:

```bash
docker run --rm -v "$PWD":/app -w /app node:22-alpine node scripts/botec.js
docker run --rm -v "$PWD":/app -w /app node:22-alpine node scripts/check-design.js
```
