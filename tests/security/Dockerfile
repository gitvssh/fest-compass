# Disposable security checks. They hold no credentials, and the app runs without a network,
# so nothing here can reach the production service or a public-data provider.
#   bash tests/security/run.sh audit|semgrep|zap
ARG NODE_IMAGE=docker.io/library/node:24.20.0-bookworm-slim@sha256:ba849c60be29959425b8734d57b8b4b7d56f98edd9504c9af091d5281095a71e
ARG ZAP_IMAGE=docker.io/zaproxy/zap-stable:2.17.1@sha256:d0fa70b1d435b883ed66ab97f8b50a5406dc75e9fbaeef80a8884293c8f9437c
ARG SEMGREP_IMAGE=docker.io/semgrep/semgrep:1.189.0@sha256:2408c330d17e5454690bb878ecbe48161ca20dca131c763128f0dc4b01e27d40

FROM ${NODE_IMAGE} AS app
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY apps/web/package.json apps/web/package-lock.json ./
# Only the packages that the production image keeps.
# npm audit exits non-zero on findings; the report proves that the lookup finished.
ARG RUN_ID=0
RUN mkdir /report && { npm audit --omit=dev --omit=optional --omit=peer --json > /report/audit.json || grep -q '"vulnerabilities"' /report/audit.json; }
FROM scratch AS audit
COPY --from=app /report /audit

FROM ${NODE_IMAGE} AS build
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY apps/web/package.json apps/web/package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY apps/web ./
RUN npm run build && cp -r .next/static .next/standalone/.next/static && cp -r public .next/standalone/public

FROM ${ZAP_IMAGE} AS zap-scan
COPY --from=build /usr/local/bin/node /usr/local/bin/node
COPY --from=build --chown=zap /app /app
COPY tests/security /security
ENV PYTHONDONTWRITEBYTECODE=1
ARG RUN_ID=0
RUN --network=none python3 /security/scan_app.py /tmp/report
FROM scratch AS zap
COPY --from=zap-scan /tmp/report /zap

# Rules come from the Semgrep registry. Findings never fail this stage; a scanner error does.
FROM ${SEMGREP_IMAGE} AS semgrep-scan
WORKDIR /src
COPY . ./
ARG RUN_ID=0
RUN mkdir /report && semgrep scan --metrics=off --config p/default --json --output /report/semgrep.json apps/web tools infra
FROM scratch AS semgrep
COPY --from=semgrep-scan /report /semgrep
