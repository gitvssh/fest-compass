---
class: Current
doc_class: current
doc_kind: runbook
authority: canonical
owner: pickDday
last_verified: 2026-12-30
summary: "일회용 공개 모드 앱으로 패키지 취약점, 읽기 전용 경계, 화면·API 공격 점검을 로컬에서 실행하는 방법입니다."
---

# 보안 점검

이 저장소는 공개라 CI 기록에 취약점 위치가 그대로 보인다. 그래서 워크플로를 두지 않고 배포 전에 로컬 Docker로 실행한다.

```bash
bash tests/security/run.sh audit
bash tests/security/run.sh zap
bash tests/security/run.sh semgrep
```

| 점검 | 하는 일 | 실패로 처리하는 경우 |
|---|---|---|
| `audit` | 운영 이미지에 남는 npm 패키지의 알려진 취약점 | 점검이 끝나지 못할 때 |
| `zap` | 예시 축제가 든 일회용 SQLite로 앱을 공개 모드로 띄워, 모든 서버 액션이 거부되고 DB가 그대로인지 확인한 뒤 ZAP으로 화면과 API를 공격한다 | 액션이 받아들여지거나 점검이 끝나지 못할 때. ZAP 알림은 경고만 |
| `semgrep` | `apps/web`, `tools`, `infra`의 위험한 코드 모양 | 경고만 |

- 결과는 Git이 무시하는 `output/security/`에 남는다. 고치기 전의 취약점은 공개 이슈나 문서에 적지 않는다.
- 점검 앱은 네트워크와 API 키가 없다. 공공데이터를 부르는 경로는 자료 없음 응답까지만 확인한다.
- 화면이나 API를 더하면 `tests/security/scan_app.py`에 정상 요청을 하나 넣는다.
