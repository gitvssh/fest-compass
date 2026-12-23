import catalogue from "../../data/region-catalogue.json";
import { resourcePhoto } from "../resources/media";
import type { History, Observation, Query, Region, Resource } from "./types";
export const REGIONS: Region[] = catalogue.rows;
export const CATALOGUE = { ...catalogue, rows: undefined };
export const TYPES = { "12": "관광지", "14": "문화시설", "39": "음식점", "32": "숙박", "15": "축제·행사" } as const;
export const SOURCE = "https://www.data.go.kr/data/15101578/openapi.do";
export const HISTORY_SOURCE = "https://www.data.go.kr/data/15101972/openapi.do";
export function day(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
export function dates(start: string, end: string): string[] {
  if (!day(start) || !day(end) || end < start || Date.parse(end) - Date.parse(start) > 365 * 86400000) throw new Error("시작일이 종료일보다 늦지 않도록 최대 366일 이내로 기간을 선택해 주세요.");
  return Array.from({ length: (Date.parse(end) - Date.parse(start)) / 86400000 + 1 }, (_, n) => new Date(Date.parse(start) + n * 86400000).toISOString().slice(0, 10));
}
export function parseQuery(params: URLSearchParams): Query {
  const province = params.get("province") ?? "", district = params.get("district") ?? "", start = params.get("start") ?? "", end = params.get("end") ?? "", kind = params.get("kind") ?? "";
  if (!REGIONS.some(r => r.provinceCode === province && r.districtCode === district)) throw new Error("지역 목록에서 시도와 시군구를 선택하세요.");
  dates(start, end);
  if (start < "2000-01-01" || end > "2035-12-31" || !Object.hasOwn(TYPES, kind)) throw new Error("2000년~2035년 안의 기간과 조회할 자료 종류를 선택해 주세요.");
  return { province, district, start, end, kind: kind as Query["kind"] };
}
export function regionOf(q: Query): Region { return REGIONS.find(r => r.provinceCode === q.province && r.districtCode === q.district)!; }
export function coordinate(value: unknown, min: number, max: number): number | null {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const n = Number(value); return Number.isFinite(n) && n >= min && n <= max ? n : null;
}
export function mapResource(row: Record<string, unknown>, q: Query): Resource {
  // Preserve KTO's own code system, including Sejong's verified 36110/36110 pair.
  if (String(row.lDongRegnCd) !== q.province || String(row.lDongSignguCd) !== q.district) throw new Error("공공데이터에 다른 지역 자료가 섞여 있어 목록을 표시하지 않았습니다. 잠시 후 다시 조회해 주세요.");
  // Tourism lists are queried with one contentTypeId; each row must state that same type explicitly.
  if (q.kind !== "15" && (row.contenttypeid === undefined || row.contenttypeid === null || String(row.contenttypeid).trim() !== q.kind)) throw new Error("공공데이터에 다른 종류의 자료가 섞여 있어 목록을 표시하지 않았습니다. 잠시 후 다시 조회해 주세요.");
  if (!/^\d+$/.test(String(row.contentid)) || typeof row.title !== "string" || !row.title.trim()) throw new Error("공공데이터에서 자료 번호나 이름을 확인하지 못해 목록을 표시하지 않았습니다. 잠시 후 다시 조회해 주세요.");
  const date = (v: unknown) => { const s = String(v ?? "").replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3"); return day(s) ? s : null; };
  const start = date(row.eventstartdate), end = date(row.eventenddate);
  if (q.kind === "15" && (!start || !end || end < start || end < q.start || start > q.end)) throw new Error("조회 기간과 일정이 맞지 않는 행사가 포함되어 목록을 표시하지 않았습니다. 잠시 후 다시 조회해 주세요.");
  const longitude = coordinate(row.mapx, 124, 132), latitude = coordinate(row.mapy, 32, 39);
  return { id: String(row.contentid), title: row.title.slice(0, 300), address: String(row.addr1 ?? "").slice(0, 500),
    longitude: latitude === null ? null : longitude, latitude: longitude === null ? null : latitude,
    start, end, modifiedAt: /^\d{14}$/.test(String(row.modifiedtime)) ? String(row.modifiedtime) : null,
    photo: resourcePhoto(row, "common") };
}
export type Dataset = { snapshotId: string; collectedAt: string; source: string; region: { code: string; name: string }; points: { date: string; value: number | null; quality: string; collectedAt?: string }[] };
export function selectHistory(q: Query, datasets: Dataset[], warning = ""): History {
  const points: Observation[] = dates(q.start, q.end).map(date => ({ date, value: null, quality: "missing", snapshotId: null, collectedAt: null }));
  const matching = datasets.filter(d => d.region.code === `${q.province}${q.district}` && d.region.name === regionOf(q)?.districtName);
  const selected = matching.length > 0;
  if (selected) for (const d of [...matching].sort((a, b) => a.collectedAt.localeCompare(b.collectedAt))) {
    const byDate = new Map(d.points.map(p => [p.date, p]));
    for (const p of points) {
      const v = byDate.get(p.date), at = v?.collectedAt ?? d.collectedAt;
      if (v && at >= (p.collectedAt ?? "")) Object.assign(p, { value: v.quality === "complete" && v.value !== null && Number.isFinite(v.value) && v.value >= 0 ? v.value : null, quality: v.quality, snapshotId: d.snapshotId, collectedAt: at });
    }
  }
  return { status: points.some(p => p.value !== null) ? "available" : "unavailable", source: HISTORY_SOURCE, unit: "명 (통신 기반 추정)", metric: "시군구 일별 외지인 방문",
    message: `${selected ? `${regionOf(q).districtName}의 일별 방문 보관 자료입니다` : "선택한 지역의 일별 방문 이력이 아직 확보되지 않았습니다"}. 행사장 실제 입장객이나 혼잡도를 뜻하지 않으며, 날짜별 수치를 더해도 중복을 뺀 방문객 수가 되지 않습니다.${warning ? ` ${warning}` : ""}`, points };
}
export function lineSegments(points: Observation[], x: (i: number) => number, y: (v: number) => number): string[] {
  const segments: string[] = []; let segment = "";
  points.forEach((p, i) => { if (p.value === null) { if (segment) segments.push(segment); segment = ""; } else segment += `${segment ? "L" : "M"}${x(i)},${y(p.value)}`; });
  if (segment) segments.push(segment); return segments;
}
