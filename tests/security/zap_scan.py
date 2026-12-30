"""Run ZAP's spider, passive and active scan against one loopback app and summarize the alerts."""

import json
import os
import socket
import subprocess
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

RISKS = ("info", "low", "medium", "high")
CONFIDENCE = ("false positive", "low", "medium", "high", "confirmed")


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def send(request: dict, headers: dict) -> tuple[int, bytes]:
    own = dict(line.split(":", 1) for line in request.get("headers", []))
    data = request["data"].encode() if "data" in request else None
    call = urllib.request.Request(
        request["url"], data=data, method=request["method"], headers={**headers, **own}
    )
    try:
        with urllib.request.build_opener(_NoRedirect).open(
            call, timeout=20
        ) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as error:
        return error.code, error.read()


def scan(
    origin: str,
    requests: list[dict],
    out: Path,
    headers: dict | None = None,
    exclude: tuple[str, ...] = (),
    health: str = "/healthz",
) -> dict:
    if urlsplit(origin).hostname != "127.0.0.1":
        raise ValueError("ZAP may only scan a disposable loopback app")
    headers = headers or {}
    # Prove the seeds reach real handlers; a scan of error pages would look clean and mean nothing.
    seeds = [
        {
            "method": r["method"],
            "path": urlsplit(r["url"]).path,
            "status": send(r, headers)[0],
        }
        for r in requests
    ]
    broken = [seed for seed in seeds if seed["status"] >= 400]
    if broken:
        raise RuntimeError(f"every seed request must succeed before the scan: {broken}")
    out.mkdir(parents=True, exist_ok=True)
    rules = [
        {
            "description": name,
            "url": f"{origin}.*",
            "matchType": "req_header",
            "matchString": name,
            "matchRegex": False,
            "replacementString": value,
        }
        for name, value in headers.items()
    ]
    context = {
        "name": "app",
        "urls": [origin],
        "includePaths": [f"{origin}.*"],
        "excludePaths": [origin + path for path in exclude],
    }
    plan = {
        "env": {
            "contexts": [context],
            "parameters": {"failOnError": True, "failOnWarning": False},
        },
        "jobs": [
            *([{"type": "replacer", "rules": rules}] if rules else []),
            {
                "type": "passiveScan-config",
                "parameters": {"scanOnlyInScope": True, "maxAlertsPerRule": 10},
            },
            {"type": "requestor", "requests": requests},
            {
                "type": "spider",
                "parameters": {"context": "app", "maxDuration": 2, "maxChildren": 20},
            },
            {"type": "passiveScan-wait", "parameters": {"maxDuration": 3}},
            {
                "type": "activeScan",
                "parameters": {
                    "context": "app",
                    "maxScanDurationInMins": 15,
                    "maxRuleDurationInMins": 3,
                    "threadPerHost": 4,
                },
            },
            {
                "type": "report",
                "parameters": {
                    "template": "traditional-json",
                    "reportDir": str(out),
                    "reportFile": "zap.json",
                },
            },
            {
                "type": "report",
                "parameters": {
                    "template": "traditional-html",
                    "reportDir": str(out),
                    "reportFile": "zap.html",
                },
            },
        ],
    }
    home = Path(os.environ.get("TMPDIR", "/tmp")) / "zap-home"
    plan_path = home.with_suffix(".yaml")
    plan_path.write_text(json.dumps(plan))
    done = subprocess.run(
        [
            "/zap/zap.sh",
            "-cmd",
            "-silent",
            "-port",
            str(free_port()),
            "-dir",
            str(home),
            "-autorun",
            str(plan_path),
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    (out / "zap.log").write_text(done.stdout)
    # 0 = done, 2 = done with warnings (for example a job reached its time limit).
    if done.returncode not in (0, 2):
        raise RuntimeError(f"ZAP did not finish:\n{done.stdout[-3000:]}")
    alerts = [
        {
            "rule": a["pluginid"],
            "name": a["name"],
            "risk": RISKS[int(a["riskcode"])],
            "confidence": CONFIDENCE[int(a["confidence"])],
            "count": int(a["count"]),
            "example": f"{a['instances'][0]['method']} {a['instances'][0]['uri'].removeprefix(origin)}",
        }
        for site in json.loads((out / "zap.json").read_text())["site"]
        for a in site["alerts"]
    ]
    alerts.sort(key=lambda a: -RISKS.index(a["risk"]))
    alive = send({"url": origin + health, "method": "GET"}, {})[0] == 200
    summary = {
        "exitCode": done.returncode,
        "appHealthyAfterScan": alive,
        "seeds": seeds,
        "alerts": alerts,
    }
    (out / "summary.json").write_text(
        json.dumps(summary, indent=2, ensure_ascii=False) + "\n"
    )
    return summary
