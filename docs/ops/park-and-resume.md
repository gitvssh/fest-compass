---
class: Current
owner: pickDday
last_verified: 2026-12-21
version: v1
summary: "운영 서비스를 지우지 않고 멈춰 둔 상태와, 다시 켜기 전 점검·켜는 순서·켠 뒤 확인을 적습니다."
---

# 멈춰 두기와 다시 켜기

> **2026-12-21 다시 켰다.** 2026 관광데이터 활용 공모전 재심사(심사 기간 2027-01-04 ~ 2027-02-26)에
> 맞춰 소유자 요청으로 가동 중이다. Next.js 16.5.3 보안 패치 이미지
> `sha256:832567d8eb8d5bf51d57d78a09096ca53e75ed12a72f2ebe78fb594f3d633a63`, 멈춘 동안 만료된 Harbor
> `fest-compass-ci`·`fest-compass-runtime`은 표준 교체 도구로 다시 발급했다. 아래 "지금 상태"는
> 멈췄을 때 기록이며, 다시 멈출 때 이 절차를 그대로 쓴다.

2026-11-23 소유자가 pickDday 운영 서비스를 **지우지 않고 멈춰 두기**로 정했다(기록 HLG-126).
구직 기간에 다시 켤 예정이라 자료와 설정은 그대로 두고 실행 중인 앱만 0개로 내렸다.

## 지금 상태

| 항목 | 상태 |
|---|---|
| 앱 Pod(web·festival-source-worker·forecast-worker) | 0개. 운영 선언의 `replicas` 0 |
| 자료(PVC `fest-compass-data`, SQLite·예측·전국 축제 자료) | 그대로 보존 |
| 설정·자격(ConfigMap, Vault 연결, Harbor pull 자격) | 그대로 보존 |
| Service·HTTPRoute·공개 주소 등록 | 그대로 보존. 받아 줄 Pod가 없어 `https://pickday.damecasol.com`은 오류로 응답 |
| 이미지 고정값(digest), Argo CD 등록, CI 실행기 | 그대로 보존 |

멈춘 동안 달라지는 것:

- 매일 09:00 수집·예측 발행·사후 대조가 돌지 않는다. 멈춘 기간에 발행일이 있던 예측은 다시 켠 뒤
  `missed`로 표시되고 소급 발행하지 않는다([자동 처리 운영 절차](forecast-automation.md)).
- 두 수집 작업은 다시 켜면 최근 90일에 걸친 자료를 다시 받는다. **90일을 넘겨 멈추면** 그 앞 기간의
  일별 자료는 자동으로 채워지지 않으니 [전국 축제 분석 자료 운영](festival-sources.md)의 수동 실행을 검토한다.
- 자료는 클러스터 노드 한 대의 로컬 디스크 한 곳에만 있다. PVC를 지우면 자료도 함께 지워지므로 PVC와
  네임스페이스는 지우지 않는다.

## 멈춘 방법

`infra/k8s/fest-compass/overlays/prod/kustomization.yaml`에 아래 블록을 더했다. 다른 선언은 바꾸지 않았다.

```yaml
replicas:
  - name: fest-compass
    count: 0
```

해당 커밋은 `git log --oneline --grep='HLG-126' -- infra/k8s`로 찾는다.
선언 검증(`validate_argocd_registration.py`)은 0개와 1개만 허용하고 2개 이상은 계속 막는다.

## 다시 켜기 전 점검

1. **보안 패치를 반영해 이미지를 다시 만든다.** 멈춘 동안 쌓인 취약점 수정이 고정된 옛 이미지에는 없다.
   - `apps/web`에서 `npm ci`, `npm audit --omit=dev --omit=optional --audit-level=high`, `npm test`,
     `npm run typecheck`, `npm run build`를 통과시킨다. 필요한 의존성 갱신은 먼저 `main`에 올린다.
   - GitHub Actions의 `publish-image`를 `main`에서 수동 실행한다. 전용 실행기 `homelab-fest-compass`가
     떠 있어야 한다. 실행 요약에 나온 검증된 digest를 운영 선언의 두 곳(`images.digest`,
     `service-version` 주석)에 똑같이 적는다.
   - `python3 infra/scripts/validate_argocd_registration.py --release`가 통과해야 한다.
2. **외부 API 키가 아직 유효한지 본다.** 앱은 공용 문서 `kv/projects/external-api/data-go-kr`의
   `service_key`를 `TOUR_API_KEY`로 받는다. 공공데이터포털에서 한국관광공사 API의 활용 기간이 지나지
   않았는지 확인하고, 클러스터에서는 값 없이 상태만 본다.
   ```bash
   kubectl --context homelab-k8s -n fest-compass get vaultstaticsecret,pvc
   ```
   `fest-compass-runtime`·`harbor-pull`이 동기화 상태이고 `fest-compass-data`가 `Bound`여야 한다.
   키 값은 터미널·기록에 출력하지 않는다.
3. **자료 공백을 확인한다.** 멈춘 날짜와 다시 켜는 날짜 사이가 90일을 넘는지, 그 사이에 발행일이 있던
   예측(`apps/web/data/forecast-plan.json`)이 있는지 본다. 새 예측은 새 ID로 등록한다.

## 다시 켜는 순서

1. 운영 선언에서 위 `replicas` 블록을 지운다(기본 선언이 1개다). 점검 1의 새 digest와 같은 커밋 또는
   바로 앞 커밋으로 올린다.
2. 선언 검증을 돌린다.
   ```bash
   python3 -m unittest discover -s infra/scripts -p 'test_*.py'
   python3 infra/scripts/validate_argocd_registration.py --release
   ```
3. `main`에 게시한 뒤 Argo CD 앱 `fest-compass-prod`를 **수동 동기화**한다(자동 동기화가 아니다).
   게시만 하고 동기화하지 않으면 켜지지 않는다.
4. 팀 저장소 `travel-resolver/pick-d-day`를 `tools/sync-team-repo.sh`로 맞춘다.

## 켠 뒤 확인

```bash
kubectl --context homelab-k8s -n fest-compass get deployment,pod
kubectl --context homelab-k8s -n fest-compass logs deployment/fest-compass -c forecast-worker --tail=10
kubectl --context homelab-k8s -n fest-compass logs deployment/fest-compass -c festival-source-worker --tail=10
curl -fsS -o /dev/null -w '%{http_code}\n' https://pickday.damecasol.com/
curl -fsS -o /dev/null -w '%{http_code}\n' https://pickday.damecasol.com/forecast/records
```

- Deployment 1/1, Pod의 컨테이너 3개가 모두 Ready, Argo CD 앱이 Synced·Healthy.
- 공개 주소 두 곳이 200. `/forecast/records`에 수집 상태와 마지막 자료 날짜가 새로 찍힌다(첫 수집은 다음 09:00).
- 기존 예측·사후 기록과 축제 자료가 멈추기 전과 같게 남아 있다.
- 이 문서의 "지금 상태"를 가동 중으로 고치거나, 다시 멈출 때를 위해 날짜만 갱신한다.
