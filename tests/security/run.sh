#!/usr/bin/env bash
# Run one security check (audit, semgrep or zap) with BuildKit in CI or Docker locally.
# Never receives registry, public-data API or deployment credentials.
set -euo pipefail

target="${1:?usage: run.sh audit|semgrep|zap}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "${here}/../.." && pwd)"
out="${root}/output/security"
summary="${GITHUB_STEP_SUMMARY:-/dev/null}"
run_id="${GITHUB_RUN_ID:-$(date +%s)}-${GITHUB_RUN_ATTEMPT:-1}"

build() {
  if test -n "${BUILDKIT_HOST:-}"; then
    buildctl build --frontend dockerfile.v0 --local context="${root}" --local dockerfile="${here}" \
      --opt platform=linux/amd64 --opt target="${target}" --opt build-arg:RUN_ID="${run_id}" "$@"
  else
    docker build --file "${here}/Dockerfile" --target "${target}" --build-arg RUN_ID="${run_id}" "$@" "${root}"
  fi
}

case "${target}" in
  audit | semgrep | zap)
    rm -rf -- "${out:?}/${target}"
    status=0
    build --output "type=local,dest=${out}" || status=$?
    case "${target}" in
      audit) report="${out}/audit/audit.json" ;;
      semgrep) report="${out}/semgrep/semgrep.json" ;;
      zap) report="${out}/zap/summary.json" ;;
    esac
    python3 "${here}/summary.py" "${target}" "${report}" | tee -a "${summary}" || status=1
    exit "${status}"
    ;;
  *)
    echo "Unknown check: ${target}" >&2
    exit 2
    ;;
esac
