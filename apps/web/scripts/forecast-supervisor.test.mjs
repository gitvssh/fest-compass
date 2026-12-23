import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";

const path = new URL("../docker/forecast-supervisor.cjs", import.meta.url).pathname;
const { koreanDay, releaseDay } = createRequire(import.meta.url)(path);
const now = Date.now(), failed = { status: "failed", calls: 0, error: "daily-processing-failed" };
function withDay(fn) {
  const store = mkdtempSync(join(tmpdir(), "fest-supervisor-")), day = join(store, "runs", koreanDay(now));
  mkdirSync(day, { recursive: true });
  const write = (value) => writeFileSync(join(day, "result.json"), JSON.stringify(value));
  return Promise.resolve(fn(store, day, write)).finally(() => rmSync(store, { recursive: true, force: true }));
}
test("only a day that failed before any API request is released, at most three times, keeping each record", () => withDay((store, day, write) => {
  assert.equal(releaseDay(store, now), false);
  for (const kept of [{ ...failed, calls: 1 }, { ...failed, status: "partial", error: null }, { ...failed, error: "daily-key-missing" }, { ...failed, error: "daily-storage-limit" }]) {
    write(kept); assert.equal(releaseDay(store, now), false);
  }
  for (const n of [1, 2, 3]) {
    write({ ...failed, n }); assert.equal(releaseDay(store, now), true);
    assert.equal(JSON.parse(readFileSync(join(day, `result-before-request-${n}.json`), "utf8")).n, n);
    assert.equal(existsSync(join(day, "result.json")), false);
  }
  write(failed); assert.equal(releaseDay(store, now), false);
}));
test("a day with an API attempt on record is never released", () => withDay((store, day, write) => {
  write(failed); writeFileSync(join(day, "attempts.jsonl"), "{}\n");
  assert.equal(releaseDay(store, now), false);
}));
test("a running worker is restarted once after an unspent failure and still stops cleanly", () => withDay(async (store, day) => {
  const worker = join(store, "worker.cjs");
  // First start fails before any request; the restarted one succeeds.
  writeFileSync(worker, `const fs=require("fs"),d=${JSON.stringify(day)},r=d+"/result.json",again=fs.existsSync(d+"/result-before-request-1.json");
    fs.appendFileSync(${JSON.stringify(join(store, "starts"))},"x");
    fs.writeFileSync(r,JSON.stringify(again?{status:"success",calls:7,error:null}:${JSON.stringify(failed)}));
    const t=setInterval(()=>{},1000);process.on("SIGTERM",()=>{clearInterval(t);});if(again)console.log("recovered");`);
  const child = spawn(process.execPath, [path], { env: { ...process.env, FORECAST_DATA_DIR: store, FORECAST_WORKER_PATH: worker, FORECAST_RETRY_CHECK_MS: "50" }, stdio: ["ignore", "pipe", "inherit"] });
  let out = ""; child.stdout.on("data", (d) => { out += d; });
  while (!out.includes("recovered")) await once(child.stdout, "data");
  await new Promise((done) => setTimeout(done, 300));
  child.kill("SIGTERM");
  const [code] = await once(child, "exit");
  assert.equal(code, 0); assert.equal(readFileSync(join(store, "starts"), "utf8"), "xx");
  assert.equal(JSON.parse(readFileSync(join(day, "result.json"), "utf8")).status, "success");
}));
