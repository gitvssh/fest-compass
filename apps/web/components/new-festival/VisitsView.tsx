"use client";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { dateOnly, timeLabel } from "@/components/existing/format";
import { MonthChart, MonthTable } from "@/components/existing/ObservedMonths";
import { Disclosure, FreshnessNote, InfoDialog, LoadState } from "@/components/existing/ui";
import { RegionProfileCards } from "@/components/RegionProfile";
import { RegionTrendCards } from "@/components/RegionTrend";
import { useKeyedRequest } from "@/components/existing/useKeyedRequest";
import { newVisitsKey, parseNewVisits } from "@/lib/new-festival/request";
import type { NewVisitsResponse } from "@/lib/new-festival/types";
import { setAddressParam } from "./address";
import { readYear } from "./durable";
import { tab } from "./memory";
import { MonthDaily } from "./MonthDaily";
import { useNewRegion, useViewHeadingFocus } from "./NewShell";
import { RegionAnnual } from "./RegionAnnual";
import { mondayFirst, WeekdayMeans } from "./WeekdayMeans";

const YEAR_SELECT = "new-visits-year";

/**
 * Past observed visits of the whole district in one observation year: monthly and weekday daily means and the
 * daily values of a chosen month. Retrospective observations only — not a forecast or a festival audience.
 * The observation year is independent of the calendar month and future candidate periods.
 */
export function VisitsView() {
  const { region, memory, href } = useNewRegion(), saved = memory.visits;
  const heading = useRef<HTMLHeadingElement>(null);
  useViewHeadingFocus("visits", heading);
  const address = useSearchParams()?.toString() ?? "";
  const year = useMemo(() => readYear(new URLSearchParams(address)), [address]);
  const params = new URLSearchParams({ province: region.province, district: region.district, ...(year !== null ? { year: String(year) } : {}) });
  const key = (() => { try { return newVisitsKey(parseNewVisits(params)); } catch { return null; } })();
  const result = useKeyedRequest<NewVisitsResponse>(key ? `/api/new/visits?${params}` : null, undefined, key);

  // The first answer without a year carries the server's default year. Writing that year into the address makes it
  // the applied condition (kept across menus and region changes). While that same region-year is re-requested, or if
  // that request fails, keep showing the answer already shown (with its own time and a retry). Any other region or
  // year never reuses it.
  const shownBefore = useRef<NewVisitsResponse | null>(null);
  if (result.data) shownBefore.current = result.data;
  const kept = shownBefore.current, data = result.data
    ?? (kept && (result.loading || result.failure) && year !== null && kept.region.code === region.code && kept.year === year ? kept : null);
  useEffect(() => {
    if (year === null && result.data && result.data.request.year === null && result.data.year !== null) setAddressParam("year", String(result.data.year));
  }, [year, result.data]);

  const shownYear = data?.year ?? year;
  const [observedMonth, setObservedMonth] = useState<string | null>(saved.observedMonth);
  const [open, setOpen] = useState(saved.open);
  useEffect(() => { saved.observedMonth = observedMonth; }, [saved, observedMonth]);
  useEffect(() => { saved.open = open; }, [saved, open]);
  // A chosen month belongs to its observation year.
  useEffect(() => { if (observedMonth && shownYear !== null && !observedMonth.startsWith(`${shownYear}-`)) setObservedMonth(null); }, [observedMonth, shownYear]);

  // Back from a month's calendar link: restore that month and focus its button once the data is shown.
  useEffect(() => {
    const target = saved.returnFocus;
    if (!target || !data) return;
    const element = document.getElementById(target);
    if (element) { saved.returnFocus = null; element.focus(); }
  }, [saved, data]);

  const years = data?.years ?? [];
  const options = [...years.map(y => ({ year: y.year, label: `${y.year}년${y.complete ? "" : ` (${y.observedDays}/${y.days}일 자료 있음)`}` }))];
  if (shownYear !== null && !years.some(y => y.year === shownYear)) options.push({ year: shownYear, label: `${shownYear}년 (자료 없음)` });
  options.sort((a, b) => a.year - b.year);
  const [draft, setDraft] = useState(shownYear === null ? "" : String(shownYear));
  useEffect(() => { setDraft(shownYear === null ? "" : String(shownYear)); }, [shownYear]);
  function submitYear(event: FormEvent) {
    event.preventDefault();
    if (!/^\d{4}$/.test(draft) || Number(draft) === year) return;
    setObservedMonth(null);
    setAddressParam("year", draft);
  }
  const focusYearSelect = () => document.getElementById(YEAR_SELECT)?.focus();
  const changeYear = years.length > 0 ? <button type="button" className="region-button" onClick={focusYearSelect}>연도 바꾸기</button> : null;

  const months = data?.months ?? [];
  const selected = observedMonth ? months.find(m => m.month === observedMonth) ?? null : null;
  const hasValues = !!data && (data.status === "complete" || data.status === "partial") && months.length > 0;
  const weekdays = data?.weekdays;

  // Yearly totals and year coverage do not depend on the observation year: while another year of this region loads
  // or fails, keep this region's last answer for them (never another region's).
  const regionAnswer = data ?? (kept && kept.region.code === region.code ? kept : null);
  const annual = regionAnswer?.annual && regionAnswer.annual.regionCode === region.code ? regionAnswer.annual : null;
  const regionProfile = regionAnswer?.regionProfile && regionAnswer.regionProfile.profile.code === region.code ? regionAnswer.regionProfile : null;
  const regionTrend = regionAnswer?.regionTrend && regionAnswer.regionTrend.trend.code === region.code ? regionAnswer.regionTrend : null;
  // An annual year button applies that year; focus moves to the monthly heading once that year's answer is shown.
  const [focusYear, setFocusYear] = useState<{ code: string; year: number } | null>(null);
  useEffect(() => {
    if (!focusYear) return;
    if (focusYear.code !== region.code || result.failure) { setFocusYear(null); return; }
    if (result.data && result.data.year === focusYear.year && result.data.region.code === focusYear.code) {
      setFocusYear(null);
      document.getElementById("new-monthly-heading")?.focus();
    }
  }, [focusYear, result.data, result.failure, region.code]);
  function chooseAnnualYear(next: number) {
    setObservedMonth(null);
    setFocusYear({ code: region.code, year: next });
    if (next !== year) setAddressParam("year", String(next));
  }

  return <section aria-labelledby="new-visits-heading" className="space-y-4">
    <div>
      <h2 id="new-visits-heading" ref={heading} tabIndex={-1} className="text-xl font-extrabold">{region.districtName} 방문 흐름</h2>
      <p className="text-sm text-muted">{region.name} 전체 외지인 방문 · {annual ? "" : "일평균(명/일) · "}통신 기반 추정 · 과거 방문 기록</p>
    </div>
    {options.length > 0 && <form onSubmit={submitYear} className="flex flex-wrap items-end gap-2">
      <label className="text-sm font-bold" htmlFor={YEAR_SELECT}>조회 연도
        <select id={YEAR_SELECT} className="workspace-input mt-1 block" value={draft} onChange={e => setDraft(e.target.value)}>
          {draft === "" && <option value="">연도 선택</option>}
          {options.map(o => <option key={o.year} value={o.year}>{o.label}</option>)}
        </select>
      </label>
      <button type="submit" className="region-button" disabled={!draft || Number(draft) === year}>이 연도 보기</button>
    </form>}
    <LoadState loading={result.loading} failure={result.failure} hasData={!!data} retrievedAt={data?.retrievedAt} subject="방문 자료를" onRetry={result.retry} />

    {data && !hasValues && <div className="region-card space-y-2 text-sm">
      <p>{data.status === "not-selected" ? "1년 전체 자료가 모두 있는 해가 없어 연도를 자동으로 고르지 않았어요. 위에서 살펴볼 연도를 골라 주세요."
        : data.year !== null ? (annual ? `${data.year}년 월·요일별 방문 자료가 없어요.` : `${data.year}년 ${region.districtName} 방문 자료가 없어요.`) : `${region.districtName}의 방문 자료가 없어요.`}</p>
      {changeYear && <div className="flex flex-wrap gap-2">{changeYear}</div>}
    </div>}

    {data && hasValues && shownYear !== null && <>
      <div data-visit-analysis="monthly-weekday" className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section aria-labelledby="new-monthly-heading" className="region-card space-y-3">
        <div>
          <h3 id="new-monthly-heading" tabIndex={-1} className="text-lg font-extrabold">{shownYear}년 월별 일평균</h3>
          <p className="text-sm text-muted">{region.districtName} 외지인 방문 · 명/일 · 추정{data.status === "partial" ? " · 일부 날짜 자료가 비어 있는 연도" : ""}</p>
        </div>
        <MonthChart months={months} selected={observedMonth} onSelect={m => setObservedMonth(m)} />
        <div role="group" aria-label="일별 값을 볼 달" className="flex flex-wrap gap-1.5">
          {months.map(m => <button key={m.month} id={`new-observed-month-${m.month}`} type="button" className="region-button min-w-12 px-2" aria-pressed={m.month === observedMonth}
            aria-label={`${shownYear}년 ${Number(m.month.slice(5))}월 일별 값`} onClick={() => setObservedMonth(m.month === observedMonth ? null : m.month)}>{Number(m.month.slice(5))}월</button>)}
        </div>
        {selected && <MonthDaily month={selected} daily={data.daily.filter(d => d.date.startsWith(`${selected.month}-`))}
          calendarHref={href("timing", { month: selected.month })} onCalendar={() => { saved.returnFocus = `new-observed-month-${selected.month}`; tab.focusHeading = "timing"; }} />}
        <Disclosure label="월별 수치 표 보기" open={!!open["monthly-table"]} onToggle={v => setOpen(o => ({ ...o, "monthly-table": v }))}><MonthTable months={months} /></Disclosure>
      </section>

      <section aria-labelledby="new-weekday-heading" className="region-card space-y-3">
        <div>
          <h3 id="new-weekday-heading" className="text-lg font-extrabold">{shownYear}년 요일별 일평균</h3>
          <p className="text-sm text-muted">월요일부터 일요일 순 · 명/일 · 추정</p>
        </div>
        {weekdays && weekdays.yearComplete && weekdays.status === "complete" && weekdays.items.length === 7
          ? <WeekdayMeans year={shownYear} items={weekdays.items} tableOpen={!!open["weekday-table"]} onTable={v => setOpen(o => ({ ...o, "weekday-table": v }))} />
          : <div className="space-y-2 text-sm"><p>이 연도의 요일별 흐름을 불러올 수 없어요.</p>{changeYear}</div>}
      </section>

      </div>
      <div className="flex flex-wrap gap-2">
        <InfoDialog label="출처·계산 방법 보기" title="방문 자료 출처와 계산 방법">
          <p>대상: {region.name} 전체의 날짜별 외지인 방문(통신 기반 추정). 과거 방문 기록을 추정한 값이며 앞으로의 방문 전망이나 축제 관람객 수가 아니에요. 공휴일과 기존 행사 기간이 포함돼 있어요.</p>
          <p>월별 일평균 = 그 달의 일별 방문 합계 ÷ 그 달의 날짜 수. 하루라도 자료가 비어 있는 달은 평균을 계산하지 않아요.</p>
          <p>요일별 일평균 = 그 해 같은 요일의 방문 합계 ÷ 그 해 해당 요일 수. 1년 전체 날짜의 자료가 모두 있을 때만 계산해요.
            {weekdays?.items.length ? ` ${shownYear}년 날짜 수: ${mondayFirst(weekdays.items).map(w => `${w.label} ${w.days}일`).join(" · ")}.` : ""}</p>
          <p>집계값이 0인 날은 0으로 계산하고, 자료가 비어 있는 날은 0으로 채우지 않아요.</p>
          {data.source && <p>자료: <a className="font-bold text-blue underline" href={data.source.url} target="_blank" rel="noreferrer">{data.source.title} ↗</a>
            {data.source.collectedAt ? ` · 수집 ${timeLabel(data.source.collectedAt)}` : ""}{data.source.checkedAt ? ` · 확인 ${dateOnly(data.source.checkedAt)}` : ""}</p>}
          <p className="text-xs text-muted">{timeLabel(data.retrievedAt)} 조회</p>
        </InfoDialog>
      </div>
    </>}
    {annual && <RegionAnnual annual={annual} districtName={region.districtName} selectedYear={shownYear} viewedYear={hasValues ? shownYear : null}
      monthlyYears={(regionAnswer?.years ?? []).filter(y => y.complete).map(y => y.year)} onYear={chooseAnnualYear}
      tableOpen={!!open["annual-table"]} onTable={v => setOpen(o => ({ ...o, "annual-table": v }))} />}
    {regionProfile && <RegionProfileCards profile={regionProfile.profile} officialUrl={regionProfile.officialUrl} />}
    {/* The yearly outside visitors of these districts are already in the annual block above. */}
    {regionTrend && <RegionTrendCards trend={regionTrend.trend} officialUrl={regionTrend.officialUrl} visitors={false} />}
    {data && <FreshnessNote freshness={data.freshness} retrievedAt={data.retrievedAt} onRetry={result.retry} />}
  </section>;
}
