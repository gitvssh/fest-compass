"""Start pickDday in public mode on a throwaway SQLite file and scan it.

Every server action is called first: public mode must refuse them all and leave the database unchanged.
No API key is set and there is no network, so public-data requests fail inside the app instead of leaving it.
"""

import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import time
import urllib.error
import urllib.request

from zap_scan import free_port, scan, send

APP = Path("/app")
WORK = Path("/tmp/app-data")
FESTIVAL = "seed-spring-flower"
REGION = "province=44&district=230"
FIELDS = {"festivalId": FESTIVAL, "name": "점검", "keyword": "점검", "contentId": "1", "item": "inflow",
          "condition": "점검", "plannedAction": "점검", "owner": "점검", "trigger": "점검", "action": "점검",
          "occurredAt": "2026-01-01T00:00", "metric": "점검", "kind": "visitor", "zone": "점검", "reason": "점검",
          "approver": "점검", "changeSummary": "점검"}


def get(origin: str, path: str) -> dict:
    return {"url": origin + path, "method": "GET"}


def dump(database: Path) -> str:
    with sqlite3.connect(database) as db:
        return "\n".join(db.iterdump())


def call_action(origin: str, action: str) -> int:
    boundary = "security-check"
    parts = {**{f"1_{key}": value for key, value in FIELDS.items()}, "0": '["$K1"]'}
    body = "".join(f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'
                   for key, value in parts.items()) + f"--{boundary}--\r\n"
    request = urllib.request.Request(f"{origin}/festivals/{FESTIVAL}/evidence", data=body.encode(), headers={
        "Next-Action": action, "Origin": origin, "Accept": "text/x-component",
        "Content-Type": f"multipart/form-data; boundary={boundary}"})
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            return response.status
    except urllib.error.HTTPError as error:
        return error.code


def main() -> None:
    out = Path(sys.argv[1])
    out.mkdir(parents=True)
    WORK.mkdir()
    database = WORK / "app.db"
    port = free_port()
    origin = f"http://127.0.0.1:{port}"
    env = {"PATH": os.environ["PATH"], "HOME": "/tmp", "LANG": "C.UTF-8", "NODE_ENV": "production",
           "NEXT_TELEMETRY_DISABLED": "1", "APP_MODE": "public-readonly", "SITE_URL": origin,
           "DATABASE_URL": f"file:{database}", "HOSTNAME": "127.0.0.1", "PORT": str(port)}
    subprocess.run(["node", "scripts/migrate-sqlite.mjs"], cwd=APP, env=env, check=True)
    subprocess.run(["node", ".next/seed.cjs"], cwd=APP, env=env, check=True)
    log = out / "app.log"
    with log.open("w") as stream:
        app = subprocess.Popen(["node", "server.js"], cwd=APP / ".next/standalone", env=env,
                               stdout=stream, stderr=subprocess.STDOUT)
    try:
        for _ in range(120):
            try:
                if send(get(origin, "/health/livez"), {})[0] == 200:
                    break
            except OSError:
                time.sleep(0.5)
        else:
            raise RuntimeError("app did not start")

        manifest = json.loads((APP / ".next/server/server-reference-manifest.json").read_text())
        before = dump(database)
        answers = {action: call_action(origin, action) for action in manifest["node"]}
        accepted = {action: status for action, status in answers.items() if status != 500}
        refused = log.read_text().count("APP_READ_ONLY")
        if not answers or accepted or refused < len(answers) or dump(database) != before:
            raise RuntimeError(f"public mode must refuse every server action: {accepted}, refused {refused}")
        print(f"read-only passed: {len(answers)} server actions are refused and the database is unchanged", flush=True)

        pages = ["/", "/regions", "/guide", "/privacy", "/evidence", "/new", "/existing", "/workspace", "/logs", "/compare",
                 "/forecast", "/festivals/new", "/existing/search", "/planning/options", "/planning/budget",
                 "/planning/proposal", "/planning/outcomes", "/compare/annual", "/compare/scale", "/forecast/records",
                 "/forecast/history", "/forecast/calendar", *[f"/festivals/{FESTIVAL}{tab}" for tab in
                 ("", "/report", "/scenarios", "/ledger", "/evidence")]]
        apis = [f"/api/regions?{REGION}&start=2025-01-01&end=2025-01-31&kind=12",
                f"/api/new/resource-detail?{REGION}&kind=12&id=1", f"/api/new/visits?{REGION}",
                "/api/existing/history?festival=nonsan-strawberry", f"/api/existing/schedule?{REGION}&start=2025-01-01&end=2025-01-31",
                f"/api/existing/monthly?{REGION}", f"/api/existing/resources?{REGION}", "/api/existing/festivals?q=test",
                f"/api/signals/crowd?{REGION}", f"/api/signals/related?{REGION}",
                "/api/datalab/festival?festival=nonsan-strawberry", f"/api/resources/detail?{REGION}&kind=12&id=1"]
        requests, skipped = [], []
        for path in pages + apis:
            status = send(get(origin, path), {})[0]
            (requests if status < 400 else skipped).append(get(origin, path) if status < 400 else f"{path.split('?')[0]} {status}")
        print(f"not answered without public data: {skipped}", flush=True)
        result = scan(origin, requests, out, health="/health/livez")
        print(json.dumps({"alerts": len(result["alerts"]), "healthy": result["appHealthyAfterScan"]}), flush=True)
        if not result["appHealthyAfterScan"]:
            raise RuntimeError("app stopped answering during the scan")
    except BaseException:
        print(log.read_text()[-3000:], file=sys.stderr)
        raise
    finally:
        app.terminate()
        app.wait(timeout=20)


if __name__ == "__main__":
    main()
