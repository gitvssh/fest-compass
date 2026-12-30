#!/usr/bin/env python3
"""Render npm audit, Semgrep and ZAP reports as Markdown.

Findings are warnings: only a check that did not finish fails.
"""

from __future__ import annotations

from collections import defaultdict
import json
from pathlib import Path
import sys


def cell(value: object) -> str:
    return str(value).replace("|", "\\|").replace("`", "'").replace("\n", " ")


def semgrep(report: dict) -> list[str]:
    results = report["results"]
    scanned = len(report["paths"]["scanned"])
    lines = [
        "## Semgrep (warning only)",
        "",
        f"{len(results)} findings in {scanned} files, {len(report['errors'])} scanner errors.",
    ]
    if scanned == 0:
        lines.append("**No file was scanned, so this result means nothing.**")
    grouped: dict[tuple[str, str], list[str]] = defaultdict(list)
    for item in results:
        key = (item["extra"]["severity"], item["check_id"].rsplit(".", 1)[-1])
        grouped[key].append(f"{item['path']}:{item['start']['line']}")
    if grouped:
        lines += ["", "| Severity | Rule | Count | Locations |", "|---|---|---:|---|"]
        for (severity, rule), places in sorted(grouped.items()):
            shown = ", ".join(f"`{cell(place)}`" for place in places[:5])
            more = f" and {len(places) - 5} more" if len(places) > 5 else ""
            lines.append(
                f"| {cell(severity)} | {cell(rule)} | {len(places)} | {shown}{more} |"
            )
    return lines


def zap(report: dict) -> list[str]:
    lines = [
        "## ZAP on the disposable app (warning only)",
        "",
        f"{len(report['seeds'])} seeded requests reached real handlers; "
        f"app healthy after the scan: {str(report['appHealthyAfterScan']).lower()}.",
        "",
        "| Risk | Confidence | Alert | Count | Example |",
        "|---|---|---|---:|---|",
    ]
    for alert in report["alerts"]:
        lines.append(
            f"| {cell(alert['risk'])} | {cell(alert['confidence'])} | {cell(alert['name'])} "
            f"| {alert['count']} | `{cell(alert['example'])}` |"
        )
    return lines


def audit(report: dict) -> list[str]:
    counts = report["metadata"]["dependencies"]
    lines = ["## Known vulnerabilities in production npm packages", "", f"{counts['prod']} packages checked."]
    for name, item in sorted(report["vulnerabilities"].items()):
        direct = "direct" if item["isDirect"] else "indirect"
        lines.append(f"- {cell(item['severity'])}: {cell(name)} ({direct}, affected {cell(item['range'])})")
    return lines


RENDERERS = {"audit": audit, "semgrep": semgrep, "zap": zap}


def main(argv: list[str]) -> int:
    if len(argv) != 2 or argv[0] not in RENDERERS:
        print("usage: summary.py audit|semgrep|zap REPORT.json", file=sys.stderr)
        return 2
    path = Path(argv[1])
    if not path.is_file():
        print(f"## {argv[0]}\n\n**The check did not finish; there is no result.**")
        return 1
    report = json.loads(path.read_text(encoding="utf-8"))
    print("\n".join(RENDERERS[argv[0]](report)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
