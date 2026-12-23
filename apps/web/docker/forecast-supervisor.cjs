"use strict";
// Runs the registered forecast worker unchanged and restarts it when a day failed before its first API request.
// The worker measures its store while its own heartbeat renames a temporary file every 30s; when both land on the
// same instant the day fails with zero calls. A fresh start collects before the first heartbeat timer fires.
// The worker source is hash-bound to the registered winter trial, so the recovery lives outside it.
const { existsSync, readFileSync, renameSync } = require("node:fs");
const { join } = require("node:path");
const { spawn } = require("node:child_process");

const MAX_RETRIES = 3;
const koreanDay = (now) => new Date(now + 9 * 3600_000).toISOString().slice(0, 10);

/** The path the unspent failed result moves to, or null when the day must be left alone. */
function retryTarget(store, now) {
  const directory = join(store, "runs", koreanDay(now));
  let result;
  try { result = JSON.parse(readFileSync(join(directory, "result.json"), "utf8")); } catch { return null; }
  if (result.status !== "failed" || result.calls !== 0 || result.error !== "daily-processing-failed") return null;
  if (existsSync(join(directory, "attempts.jsonl"))) return null;
  for (let n = 1; n <= MAX_RETRIES; n++) {
    const target = join(directory, `result-before-request-${n}.json`);
    if (!existsSync(target)) return target;
  }
  return null;
}
/** The failed record is kept beside the new one; nothing is deleted. */
function releaseDay(store, now) {
  const target = retryTarget(store, now);
  if (!target) return false;
  renameSync(join(store, "runs", koreanDay(now), "result.json"), target);
  console.log(JSON.stringify({ event: "daily-forecast-retry", date: koreanDay(now), reason: "failed-before-first-request" }));
  return true;
}

function main() {
  const store = process.env.FORECAST_DATA_DIR, worker = process.env.FORECAST_WORKER_PATH || "/app/forecast-worker.cjs";
  const args = process.argv.slice(2), interval = Number(process.env.FORECAST_RETRY_CHECK_MS) || 30_000;
  let child, stopping = false, restarting = false;
  const start = () => {
    releaseDay(store, Date.now());
    child = spawn(process.execPath, [worker, ...args], { stdio: "inherit" });
    child.on("error", () => process.exit(1));
    child.on("exit", (code, signal) => {
      if (restarting && !stopping) { restarting = false; start(); return; }
      process.exit(code ?? (signal ? 1 : 0));
    });
  };
  for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => { stopping = true; child.kill(signal); });
  start();
  if (!args.includes("--once")) setInterval(() => {
    if (!stopping && !restarting && retryTarget(store, Date.now())) { restarting = true; child.kill("SIGTERM"); }
  }, interval);
}
module.exports = { releaseDay, retryTarget, koreanDay };
if (require.main === module) main();
