"use client";
import Link from "next/link";
import { useId } from "react";
import { percentagePointChange } from "@/lib/datalab/visitor-profile-compare";
import type { HostAreaVisits as HostVisits } from "@/lib/existing/types";
import { editionLabel, rawNumber } from "./format";
import { festivalMemory } from "./memory";
import { Disclosure, InfoDialog, TableScroll } from "./ui";

const oneDecimal = (value: number) => value.toLocaleString("ko-KR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const percent = (ratio: number) => `${(ratio * 100).toFixed(1)}%`;
/** The value as displayed (one decimal), so a stated change always matches the two numbers beside it. */
const shown = (value: number) => Number(value.toFixed(1));
const sign = (value: number) => (value > 0 ? "+" : value < 0 ? "-" : "");
const PARTS = [
  { key: "local", label: "현지인", swatch: "bg-teal" },
  { key: "outside", label: "외지인", swatch: "bg-blue" },
  { key: "foreign", label: "외국인", swatch: "bg-coral" },
] as const;

/**
 * Festival-period visits of the host town (읍·면·동) per selected edition: daily local/outside/foreign on one
 * absolute scale shared by every shown edition. A different area from the district chart above, so kept apart.
 */
export function HostAreaVisits({ festivalId, data }: { festivalId: string; data: HostVisits }) {
  const memory = festivalMemory(festivalId), id = useId();
  const sharedMax = Math.max(0, ...data.editions.map(e => e.total / e.days));
  const width = (daily: number) => `${sharedMax > 0 ? (daily / sharedMax) * 100 : 0}%`;
  return <section aria-labelledby={`${id}-heading`} className="region-card space-y-3">
    <div>
      <h3 id={`${id}-heading`} className="text-lg font-extrabold">축제가 열린 읍·면·동의 방문 구성</h3>
      <p className="text-sm text-muted">{data.festivalName} 개최기간 · 명/일 · 통신 기반 추정</p>
    </div>
    <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
      {PARTS.map(p => <span key={p.key} className="inline-flex items-center gap-1"><span aria-hidden="true" className={`inline-block h-3 w-3 rounded-sm ${p.swatch}`} />{p.label}</span>)}
    </p>
    <p aria-hidden="true" className="flex justify-between text-xs text-muted"><span>0명/일</span><span>{oneDecimal(sharedMax)}명/일</span></p>
    <ul className="space-y-4">
      {data.editions.map(e => {
        const daily = { local: e.local / e.days, outside: e.outside / e.days, foreign: e.foreign / e.days };
        const summary = `${e.year}년 하루 평균 ${oneDecimal(e.dailyMean)}명: ${PARTS.map(p => `${p.label} ${oneDecimal(daily[p.key])}명`).join(", ")}`;
        return <li key={e.editionId} className="min-w-0 space-y-2">
          <p className="font-bold">{editionLabel(e)}</p>
          <div role="img" aria-label={summary} className="flex h-4 w-full overflow-hidden rounded bg-paper">
            {PARTS.map(p => <span key={p.key} className={p.swatch} style={{ width: width(daily[p.key]) }} />)}
          </div>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted">하루 평균</dt><dd className="font-extrabold">{oneDecimal(e.dailyMean)}명/일</dd>
            <dt className="text-muted">외지인</dt><dd>{oneDecimal(daily.outside)}명/일 · 외지인 비율 {percent(e.outsideShare)}</dd>
            <dt className="text-muted">현지인</dt><dd>{oneDecimal(daily.local)}명/일</dd>
            <dt className="text-muted">외국인</dt><dd>{oneDecimal(daily.foreign)}명/일</dd>
          </dl>
        </li>;
      })}
    </ul>
    {data.editions.length >= 2 && <HostChange editions={data.editions} />}
    <div className="flex flex-wrap items-start gap-2">
      <Disclosure label="기간 합계 표 보기" open={!!memory.open["host-visits-table"]} onToggle={open => { memory.open["host-visits-table"] = open; }}>
        <TableScroll label="개최기간 방문 합계 표">
          <table className="w-full min-w-[520px] border-collapse text-sm">
            <caption className="px-3 py-2 text-left font-bold">개최기간 방문 합계(명, 추정)</caption>
            <thead><tr className="bg-paper text-left">
              <th scope="col" className="px-3 py-2">회차</th>
              {["현지인", "외지인", "외국인", "합계", "하루 평균(명/일)"].map(h => <th key={h} scope="col" className="px-3 py-2 text-right">{h}</th>)}
            </tr></thead>
            <tbody>{data.editions.map(e => <tr key={e.editionId} className="border-t border-ink/10">
              <th scope="row" className="px-3 py-1.5 text-left font-normal">{editionLabel(e)}</th>
              {[e.local, e.outside, e.foreign, e.total].map((v, i) => <td key={i} className="px-3 py-1.5 text-right tabular-nums">{rawNumber(v)}</td>)}
              <td className="px-3 py-1.5 text-right tabular-nums">{oneDecimal(e.dailyMean)}</td>
            </tr>)}</tbody>
          </table>
        </TableScroll>
      </Disclosure>
      <InfoDialog label="방문 구성 출처·계산 보기" title="방문 구성 출처와 계산">
        <p>개최기간에 축제가 열린 읍·면·동의 방문 규모를 통신 데이터로 추정한 값이에요. 실제 축제장 입장객 수나 중복을 제외한 고유 방문객 수가 아니에요.
          위의 시군구 전체 방문 흐름과는 집계 지역 범위가 달라 수치를 직접 비교할 수 없어요.</p>
        <p>하루 평균 = 개최기간 합계 ÷ 개최 일수. 외지인 비율 = 외지인 ÷ 합계.</p>
        {data.editions.length >= 2 && <p>두 해 비교는 화면에 보이는 소수 첫째 자리 값끼리의 차이예요. %p(퍼센트포인트)는 두 해의 외지인 비율(%)을 뺀 차이예요.</p>}
        <p>자료: <a className="font-bold text-blue underline" href={data.source.url} target="_blank" rel="noreferrer">{data.source.title} ↗</a> · 내려받은 날 {data.source.downloadedOn}</p>
      </InfoDialog>
      <Link className="region-button" href={data.allYearsHref}>모든 개최연도 보기</Link>
    </div>
  </section>;
}

/** Latest two selected editions: daily mean and outside share changes from displayed one-decimal values. */
function HostChange({ editions }: { editions: HostVisits["editions"] }) {
  const id = useId(), [before, after] = [...editions].sort((a, b) => a.year - b.year).slice(-2);
  const dailyShown = (value: number) => Number(oneDecimal(value).replaceAll(",", ""));
  const daily = (Math.round(dailyShown(after.dailyMean) * 10) - Math.round(dailyShown(before.dailyMean) * 10)) / 10;
  const share = percentagePointChange(shown(before.outsideShare * 100), shown(after.outsideShare * 100));
  return <section aria-labelledby={`${id}-heading`} className="space-y-1 rounded-xl bg-paper p-3 text-sm">
    <h4 id={`${id}-heading`} className="font-extrabold">{before.year}년과 {after.year}년 비교</h4>
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
      <dt className="text-muted">하루 평균</dt>
      <dd>{before.year}년 {oneDecimal(before.dailyMean)}명/일 → {after.year}년 {oneDecimal(after.dailyMean)}명/일 · <strong>{sign(daily)}{oneDecimal(Math.abs(daily))}명/일</strong></dd>
      <dt className="text-muted">외지인 비율</dt>
      <dd>{before.year}년 {percent(before.outsideShare)} → {after.year}년 {percent(after.outsideShare)} · <strong>{sign(share)}{Math.abs(share).toFixed(1)}%p</strong></dd>
    </dl>
    <p className="text-xs text-muted">전체 방문 합계와 하루 평균에는 외국인 방문도 포함된 추정치예요.</p>
  </section>;
}
