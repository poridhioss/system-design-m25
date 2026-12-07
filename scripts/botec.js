// scripts/botec.js: back-of-the-envelope estimates for a YouTube-like service.
// Change the assumptions below, run it again, and see which numbers move.
// Usage: node scripts/botec.js

// ---- Assumptions: round numbers, written down so others can question them ----------
const A = {
  dailyActiveUsers: 100_000_000,  // people who watch at least one video per day
  viewsPerUserPerDay: 5,          // videos each of them starts
  minutesWatchedPerView: 4,       // how long a view lasts on average
  uploadsPerDay: 500_000,         // new videos per day
  minutesPerUpload: 5,            // average length of an uploaded video
  peakFactor: 2,                  // busiest hour compared to the daily average

  originalMbps: 8,                // bitrate of the uploaded original (1080p)
  ladderMbps: { "1080p": 5, "720p": 2.5, "360p": 0.8 }, // the versions we create
  watchMbps: 2.5,                 // average bitrate viewers actually stream
  copies: 3,                      // every file is stored 3 times, for durability

  cpuMinutesPerVideoMinute: 2,    // CPU-core minutes to make all versions of 1 minute (measure it in Lab 4!)
  coresPerServer: 32,
};

// ---- Helpers: turn big numbers into readable ones ------------------------------------
const SECONDS_PER_DAY = 86_400;
const round = (n) => (n >= 100 ? Math.round(n) : Number(n.toPrecision(3)));
function count(n) {
  for (const [size, unit] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]]) if (n >= size) return `${round(n / size)} ${unit}`;
  return `${round(n)}`;
}
function bytes(n) {
  for (const [size, unit] of [[1e15, "PB"], [1e12, "TB"], [1e9, "GB"], [1e6, "MB"], [1e3, "KB"]]) {
    if (n >= size) return `${round(n / size)} ${unit}`;
  }
  return `${round(n)} B`;
}
function bits(perSecond) {
  for (const [size, unit] of [[1e12, "Tbit/s"], [1e9, "Gbit/s"], [1e6, "Mbit/s"]]) {
    if (perSecond >= size) return `${round(perSecond / size)} ${unit}`;
  }
  return `${round(perSecond)} bit/s`;
}
const mbpsToBytesPerMinute = (mbps) => (mbps * 1e6 * 60) / 8;

// ---- 1. Traffic: how many requests? ---------------------------------------------------
const viewsPerDay = A.dailyActiveUsers * A.viewsPerUserPerDay;
const viewsPerSecond = viewsPerDay / SECONDS_PER_DAY;
const uploadsPerSecond = A.uploadsPerDay / SECONDS_PER_DAY;

// ---- 2. Storage: how much new data per day? -------------------------------------------
const minutesUploadedPerDay = A.uploadsPerDay * A.minutesPerUpload;
const allVersionsMbps = A.originalMbps + Object.values(A.ladderMbps).reduce((a, b) => a + b, 0);
const bytesPerVideoMinute = mbpsToBytesPerMinute(allVersionsMbps); // original + every version
const storagePerDay = minutesUploadedPerDay * bytesPerVideoMinute * A.copies;

// ---- 3. Bandwidth: how much data flows in and out? ------------------------------------
const watchSecondsPerDay = viewsPerDay * A.minutesWatchedPerView * 60;
const viewersAtOnce = watchSecondsPerDay / SECONDS_PER_DAY; // average number of people watching right now
const egressAverage = viewersAtOnce * A.watchMbps * 1e6;    // bits per second leaving to viewers
const ingressAverage = (minutesUploadedPerDay * 60 * A.originalMbps * 1e6) / SECONDS_PER_DAY;

// ---- 4. Transcoding: how many machines? -----------------------------------------------
const cpuMinutesPerDay = minutesUploadedPerDay * A.cpuMinutesPerVideoMinute;
const coresBusyAverage = cpuMinutesPerDay / (24 * 60);
const serversAtPeak = Math.ceil((coresBusyAverage * A.peakFactor) / A.coresPerServer);

// ---- Print -----------------------------------------------------------------------------
const line = (label, value) => console.log(`  ${label.padEnd(42)}${value}`);

console.log("\n1. Traffic");
line("views per day", count(viewsPerDay));
line("views per second (average / peak)", `${count(viewsPerSecond)} / ${count(viewsPerSecond * A.peakFactor)}`);
line("uploads per second (average / peak)", `${round(uploadsPerSecond)} / ${round(uploadsPerSecond * A.peakFactor)}`);
line("views for every upload", `${count(viewsPerDay / A.uploadsPerDay)} : 1`);

console.log("\n2. Storage");
line("video minutes uploaded per day", count(minutesUploadedPerDay));
line("stored per video minute (all versions)", bytes(bytesPerVideoMinute));
line(`new storage per day (x${A.copies} copies)`, bytes(storagePerDay));
line("new storage per year", bytes(storagePerDay * 365));

console.log("\n3. Bandwidth");
line("people watching at the same time (avg)", count(viewersAtOnce));
line("to viewers (average / peak)", `${bits(egressAverage)} / ${bits(egressAverage * A.peakFactor)}`);
line("from uploaders (average)", bits(ingressAverage));

console.log("\n4. Transcoding");
line("CPU-core minutes per day", count(cpuMinutesPerDay));
line("cores busy (average / peak)", `${count(coresBusyAverage)} / ${count(coresBusyAverage * A.peakFactor)}`);
line(`servers at peak (${A.coresPerServer} cores each)`, `${serversAtPeak}`);
console.log("");
