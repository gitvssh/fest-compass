import { dates, day, SOURCE } from "../region/model";
import { validPoint } from "./distance";
import type { RegionResult, Resource } from "../region/types";
import type { Cost, Edition, SearchContext } from "./types";
export const DAY = 86_400_000;
export const addDays = (date: string, n: number) => new Date(Date.parse(date) + n * DAY).toISOString().slice(0, 10);
export const duration = (e: Edition) => e.start && e.end ? Math.round((Date.parse(e.end) - Date.parse(e.start)) / DAY) + 1 : null;
export const regionKey = (e: Edition) => `${e.region.province}/${e.region.district}`;
export const currentEditionId = (a: Pick<Resource, "id" | "start" | "end">) => `current-${a.id}-${a.start}-${a.end}`;
export function overlaps(a: Edition, b: Edition): number | null {
  if (!a.start || !a.end || !b.start || !b.end) return null;
  if (a.status === "취소" || b.status === "취소") return null;
  const start = a.start > b.start ? a.start : b.start, end = a.end < b.end ? a.end : b.end;
  return end < start ? 0 : Math.round((Date.parse(end) - Date.parse(start)) / DAY) + 1;
}
export function filterEditions(items: Edition[], q: SearchContext): Edition[] {
  const keyword = q.keyword.trim().toLocaleLowerCase("ko-KR");
  return items.filter(e => (!q.regions.length || q.regions.includes(regionKey(e))) && (!q.theme || e.themes.includes(q.theme)) && (!keyword || `${e.name} ${e.region.name}`.toLocaleLowerCase("ko-KR").includes(keyword)) && (e.start && e.end ? e.start <= q.end && (q.dateRule === "starts-within" ? e.start >= q.start : e.end >= q.start) : q.mode === "archive" && e.year >= Number(q.start.slice(0, 4)) && e.year <= Number(q.end.slice(0, 4))));
}
export function currentEditions(r: RegionResult): Edition[] {
  if (r.query.kind !== "15" || r.resources.source !== SOURCE || r.resources.status === "unavailable") return [];
  return r.resources.items.map(a => ({ id: currentEditionId(a), festivalId: `kto-${a.id}`, name: a.title, year: Number(a.start?.slice(0, 4)), region: { province: r.query.province, district: r.query.district, name: `${r.region.provinceName} ${r.region.districtName}` }, origin: "current", ...(validPoint({latitude:a.latitude,longitude:a.longitude}) ? {point:{latitude:a.latitude!,longitude:a.longitude!}} : {}), start: a.start, end: a.end, status: "현재 등록 정보", statusNote: "실제 개최·취소·변경 여부는 확인되지 않았습니다. 현재 등록된 정보이며 과거 회차 보관 자료가 아닙니다.", themes: [], address: a.address || "주소 미확보", source: { title: "한국관광공사 현재 등록 축제·행사", url: SOURCE, checkedAt: r.resources.collectedAt, publishedAt: null, sha256: null, note: `contentId ${a.id} · 수정 표기 ${a.modifiedAt ?? "미확보"} · 전체 ${r.resources.total}건/${r.resources.pages}페이지 조회. 조회 조건 ${r.query.start}~${r.query.end}와 겹치는 등록 행사` }, visits: null, costs: [], missing: ["회차별 보관 원문", "실제 개최·취소 확인", "회차와 연결한 방문 이력", "전체 예산·결산"] }));
}
export function visitReason(e: Edition, reference?: Edition): string | null {
  if (!e.visits || !e.visits.points.some(p => p.value !== null)) return "일별 방문 자료가 확보되지 않음";
  if (!e.start) return "개최 시작일이 확인되지 않음";
  if (e.status === "취소") return "취소된 회차는 개최일 기준으로 비교하지 않음";
  if (reference?.visits && ["metric", "unit", "method", "regionCode"].some(k => e.visits![k as keyof typeof e.visits] !== reference.visits![k as keyof typeof reference.visits])) return "지역·지표·단위·측정 방법이 달라 같은 기준으로 비교하지 않음";
  return null;
}
export function relativePoints(e: Edition, from = -7, to = 7) {
  if (!e.start || !e.visits || !Number.isInteger(from) || !Number.isInteger(to) || from < -7 || to > 7 || from > to) return [];
  const points = new Map(e.visits.points.map(p => [p.date, p.value]));
  return Array.from({ length: to - from + 1 }, (_, i) => { const offset = from + i, date = addDays(e.start!, offset); return { offset, date, value: points.get(date) ?? null }; });
}
export function costReason(a: Cost, b: Cost): string | null {
  if ([a.scopeId, b.scopeId, a.stage, b.stage, a.department, b.department].some(v => !v || v.includes("미확인"))) return "금액 단계·포함 범위·담당 부서 중 미확인 항목이 있어 비교하지 않음";
  if (["scopeId", "stage", "department", "unit"].some(k => a[k as keyof Cost] !== b[k as keyof Cost])) return "사업·포함 범위·금액 단계·담당 부서가 달라 차액과 순위를 비교하지 않음";
  if (a.vat === "미확인" || b.vat === "미확인") return "부가세 포함 여부를 확인할 수 없어 차액과 순위를 비교하지 않음";
  if (a.vat !== b.vat) return "부가세 포함 여부가 달라 비교하지 않음";
  if (a.year !== b.year) return "회계연도가 달라 연도별 가격 기준과 포함 범위를 확인한 뒤 비교해야 함";
  return null;
}
export function composition(c: Cost): { label: string; amount: number; share: number }[] | null {
  if (!c.complete || !c.parts?.length || c.amount <= 0 || !Number.isSafeInteger(c.amount) || c.parts.some(p => !Number.isSafeInteger(p.amount) || p.amount < 0) || new Set(c.parts.map(p => p.label)).size !== c.parts.length || c.parts.reduce((sum,p) => sum + p.amount, 0) !== c.amount) return null;
  return c.parts.map(p => ({ ...p, share: p.amount / c.amount }));
}
export function validRange(start: string, end: string, current = false) {
  if (!day(start) || !day(end) || start > end || start < "2000-01-01" || end > "2035-12-31") throw new Error("2000년~2035년 안에서 시작일이 종료일보다 늦지 않게 기간을 선택해 주세요.");
  if (current) dates(start, end);
}
