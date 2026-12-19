#!/usr/bin/env node
// yaptok encoder worker.
//
// Polls claim_encode_job every 5 seconds using the Neon PostgreSQL connection,
// downloads the source from R2, encodes it to HLS (360p, 720p, 1080p as the
// source allows), makes thumbnails and the preview sprite, uploads it
// all to R2 under hls/<video>/ and calls encode_done. One job at a time.
// Between jobs it empties the R2 folders of videos were deleted.
//
// Settings come from the environment, see lib/env.mjs and ops/encoder/README.md.
//   node index.mjs
import { createDb, createPostgresClient } from "./lib/db.mjs";
import { readConfig } from "./lib/env.mjs";
import { createLogger } from "./lib/log.mjs";
import { runLoop, sleep } from "./lib/loop.mjs";
import { run } from "./lib/run.mjs";
import { createR2Client, createStorage } from "./lib/storage.mjs";

const log = createLogger();
const config = readConfig();

if (config.missing.length) {
  log("config", {}, `missing settings: ${config.missing.join(", ")}. Add them to the env file and restart.`);
  // Wait a little so a restarting container does not spin.
  await sleep(30000);
  process.exit(1);
}

try {
  const version = (await run("ffmpeg", ["-hide_banner", "-version"])).split("\n")[0];
  log("ffmpeg", {}, version);
} catch (err) {
  log("ffmpeg", {}, `ffmpeg is not installed or does not run: ${err.message}`);
  process.exit(1);
}

const stop = new AbortController();
for (const sig of ["SIGTERM", "SIGINT"]) {
  process.once(sig, () => {
    log("signal", { signal: sig }, "stopping after the current step");
    stop.abort();
  });
}

const database = createPostgresClient(config.databaseUrl);

try {
  await runLoop({
  db: createDb(database),
  storage: createStorage(createR2Client(config.r2), config.bucket),
  log,
  config,
  stopSignal: stop.signal,
  });
} finally {
  await database.end();
}
process.exit(0);
