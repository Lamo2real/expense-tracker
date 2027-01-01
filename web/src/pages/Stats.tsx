import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "../lib/api";
import { dayString } from "../lib/date";
import { categoryName, day, money, month as monthName } from "../lib/format";
import { inDesktopApp } from "../lib/install";
import { state } from "../lib/store";
import type { Category, State } from "../lib/types";
import { Button, Empty, Icon, ServiceLogo, Skeleton } from "../ui";
import { addOpen } from "./add/open";
import { t as costsText } from "./costs/copy";
import { costKey, termsAt } from "./costs/logic";
import { Chart } from "./stats/Chart";
import { t } from "./stats/copy";
import { bars, type Behind, change, type Filter, inCategory, joinYears, type Kind, normalMonth, periodTotal, ranked, usualFor } from "./stats/logic";
import { Item, More } from "./stats/More";
import { SaveYear } from "./stats/SaveYear";
import { StatsTabs } from "./stats/Tabs";
import "./Stats.css";

const FIRST_YEAR = 2000;
const SHORT_LIST = 6;

const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The current year is already in the store. Other years are fetched, and again after every change. */
function useYear(now: State, year: number) {
  const [fetched, setFetched] = useState(now);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const isNow = year === now.overview.year;

  useEffect(() => {
    setFailed(false);
    if (isNow) return setFetched(now);
    let stale = false;
    api.get<State>(`/api/state?year=${year}`).then(
      (data) => { if (!stale) setFetched(data); },
      () => { if (!stale) setFailed(true); },
    );
    return () => { stale = true; };
  }, [now, year, attempt]);

  const data = isNow ? now : fetched; // the year before stays on screen while the next one loads
  const waiting = data.overview.year !== year;
  return { data, waiting: waiting && !failed, failed: waiting && failed, retry: () => setAttempt(attempt + 1) };
}

/** Last year, in January only: until a month of this year is finished, the ones before it tell what is normal. */
function useYearBefore(data: State, isNow: boolean): State | null {
  const [before, setBefore] = useState<State | null>(null);
  const year = isNow && data.overview.current_month.endsWith("-01") ? data.overview.year - 1 : null;
  useEffect(() => {
    if (year === null) return setBefore(null);
    let stale = false;
    api.get<State>(`/api/state?year=${year}`).then((last) => { if (!stale) setBefore(last); }, () => {});
    return () => { stale = true; };
  }, [data, year]);
  return before;
}

function Figure({ title, value, note, main }: { title: string; value: string; note: string; main?: boolean }) {
  return (
    <section class={main ? "stats-figure stats-figure-main" : "stats-figure"} aria-live={main ? "polite" : undefined}>
      <h2>{title}</h2>
      <p class="stats-amount" style={{ "--chars": Math.max(value.length, 9) }}>{value}</p>
      <p class="stats-note">{note}</p>
    </section>
  );
}

function Select<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void;
}) {
  return (
    <span class="stats-select">
      <select aria-label={label} value={value} onChange={(e) => onChange(e.currentTarget.value as T)}>
        {options.map((o) => <option key={o.value} value={o.value} selected={o.value === value}>{o.label}</option>)}
      </select>
      <Icon name="chevron-down" size={20} />
    </span>
  );
}

function Categories({ list, usual, finished, chosen, onChoose }: {
  list: { category: Category; amount: number }[];
  usual: Map<Category, number> | null; // what each costs in a normal month; null when that says nothing
  finished: boolean; // an unfinished month is not "less" than usual yet
  chosen: Category | null; onChoose: (category: Category | null) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = list.filter((c, i) => all || i < SHORT_LIST || c.category === chosen);
  const most = Math.max(...list.map((c) => Math.max(c.amount, usual?.get(c.category) ?? 0)));
  return (
    <>
      <ol class="stats-categories">
        {shown.map(({ category, amount }) => {
          const normal = usual?.get(category);
          // Whole kronor, so that the words and the amount never disagree.
          const apart = normal === undefined ? 0 : Math.round((amount - normal) / 100);
          return (
          <li key={category} class={apart > 0 ? "stats-above" : undefined}>
            <button type="button" aria-pressed={category === chosen} onClick={() => onChoose(category === chosen ? null : category)}>
              <Icon name={category} />
              <span class="stats-category-name">{categoryName(category)}</span>
              <strong>{money(amount)}</strong>
              <span class="stats-track">
                <span style={{ width: `${(amount / most) * 100}%` }} />
                {normal !== undefined && normal > 0 && <i style={{ left: `${(normal / most) * 100}%` }} />}
              </span>
              {normal !== undefined && (apart > 0 || finished) && (
                <small>{t(apart > 0 ? "aboveUsual" : apart < 0 ? "belowUsual" : "asUsual", { amount: money(Math.abs(apart) * 100) })}</small>
              )}
            </button>
          </li>
          );
        })}
      </ol>
      {list.length > SHORT_LIST && (
        <button type="button" class="stats-text-button" aria-expanded={all} onClick={() => setAll(!all)}>
          {t(all ? "showFewer" : "showAll")}
        </button>
      )}
    </>
  );
}

/** The costs behind the chosen category's amount. */
function BehindList({ title, rows }: { title: string; rows: Behind[] }) {
  const [all, setAll] = useState(false);
  const note = ({ cost, date, count }: Behind) => (cost.kind === "purchase" ? day(date, "short")
    : count > 1 ? t("payments", { count })
    : upperFirst(costsText(`every${termsAt(cost.item, date.slice(0, 7)).every}`)));
  return (
    <section class="stats-behind">
      <h3>{title}</h3>
      <ul>
        {(all ? rows : rows.slice(0, SHORT_LIST)).map((row) => (
          <Item key={costKey(row.cost)} icon={<ServiceLogo {...row.cost.item} size={36} />} name={row.cost.item.name}
            note={note(row)} amount={money(row.amount)} />
        ))}
      </ul>
      {rows.length > SHORT_LIST && (
        <button type="button" class="stats-text-button" aria-expanded={all} onClick={() => setAll(!all)}>
          {t(all ? "showFewer" : "showAll")}
        </button>
      )}
    </section>
  );
}

function comparison(data: Pick<State, "overview" | "purchases">, filter: Filter, month: string): string {
  const { current_month } = data.overview;
  if (month > current_month) return t("plannedNote");
  const difference = change(data, filter, month, Number(dayString().slice(8)));
  if (difference === null) return "";
  // Whole kronor, so that the words and the amount never disagree.
  const kronor = Math.round(difference / 100);
  const word = kronor < 0 ? "less" : kronor > 0 ? "more" : "same";
  const amount = money(Math.abs(kronor) * 100);
  if (month === current_month) return t(`${word}Now`, { amount });
  const index = data.overview.months.findIndex((m) => m.month === month);
  return t(word, { amount, month: monthName(data.overview.months[index - 1]!.month, "name") });
}

function Year({ now, data }: { now: State; data: State }) {
  const { year, current_month: current } = data.overview;
  const isNow = year === now.overview.year;
  // "now" follows the calendar: the page may open on a saved copy from last month before the new numbers are here.
  const [choice, setChoice] = useState("now");
  const period = choice === "year" || (choice === "now" && !isNow) ? null : choice === "now" ? current : choice; // null is the whole year
  const setPeriod = (month: string | null) => setChoice(month === null ? "year" : month === current ? "now" : month);
  const [category, setCategory] = useState<Category | null>(null);
  const [kind, setKind] = useState<Kind>("all");
  const filter = { category, kind };

  const all = bars(data, filter);
  const chosen = periodTotal(all, period, current);
  const before = useYearBefore(data, isNow);
  const known = before ? joinYears(before, data) : data;
  const normal = normalMonth(known, before ? bars(known, filter) : all);
  const list = ranked(data, kind, period);
  // Against the other months: compared with itself, a month is always as usual.
  const usual = period && period <= current ? usualFor(known, list.map((c) => c.category), kind, period) : null;
  const behind = category && category !== "loans" ? inCategory(data, filter, period) : []; // a loan's months are not in the state
  const where = useRef<HTMLHeadingElement>(null);
  const clear = () => {
    setCategory(null);
    setKind("all");
    where.current?.focus(); // the button goes away
  };

  const used = new Set(data.overview.months.flatMap((m) => Object.keys(m.by_category) as Category[]));
  const categories = [...used].map((c) => ({ value: c, label: categoryName(c) })).sort((a, b) => a.label.localeCompare(b.label));

  const title =
    period === null ? (isNow ? t("soFar") : t("allOf", { year }))
    : period === current ? t("thisMonth")
    : period > current ? t("plannedIn", { month: monthName(period, "name") })
    : upperFirst(monthName(period));
  const note = period ? comparison(known, filter, period) : isNow && current.endsWith("-01") ? upperFirst(monthName(current, "name"))
    : t("until", { month: monthName(isNow ? current : `${year}-12`, "name") });

  return (
    <>
      <div class="stats-figures">
        <Figure main title={title} value={money(chosen.total)} note={note} />
        <Figure
          title={t("normal")}
          value={normal ? money(normal.amount) : t("normalLater")}
          note={!normal ? t("normalLaterNote") : normal.count === 1 ? t("normalOne") : t("normalMany", { count: normal.count })}
        />
      </div>

      <div class="stats-filters" role="group" aria-label={t("filters")}>
        <div class="stats-time">
          {isNow && <button type="button" aria-pressed={period === current} onClick={() => setPeriod(current)}>{t("thisMonth")}</button>}
          <button type="button" aria-pressed={period === null} onClick={() => setPeriod(null)}>{t("wholeYear")}</button>
        </div>
        <Select<Category | "all"> label={t("category")} value={category ?? "all"}
          options={[{ value: "all", label: t("allCategories") }, ...categories]}
          onChange={(value) => setCategory(value === "all" ? null : value)} />
        <Select<Kind> label={t("kind")} value={kind} onChange={setKind}
          options={[
            { value: "all", label: t("all") },
            { value: "fixed", label: t("fixedOnly") },
            { value: "purchases", label: t("purchasesOnly") },
          ]} />
      </div>

      <div class="stats-main">
        <Chart bars={all} kind={kind} normal={normal && normal.amount > 0 ? normal.amount : null}
          selected={period} onSelect={setPeriod} period={{ name: title, ...chosen }} />
        <section class="stats-where">
          <h2 ref={where} tabIndex={-1}>{t("where")}</h2>
          {usual && list.length > 0 && <p class="stats-quiet">{t("usualHelp")}</p>}
          {list.length > 0 ? <Categories list={list} usual={usual} finished={period !== current} chosen={category} onChoose={setCategory} /> : <p class="stats-quiet">{t("nothing")}</p>}
          {chosen.total === 0 && (category || kind !== "all") && (
            <button type="button" class="stats-text-button" onClick={clear}>{t("clear")}</button>
          )}
          {behind.length > 0 && (
            <BehindList key={`${category} ${period}`} rows={behind} title={period
              ? t("categoryMonth", { category: categoryName(category!), month: monthName(period, "name") })
              : t("categoryYear", { category: categoryName(category!), year })} />
          )}
        </section>
      </div>

      <More now={now} data={data} filter={filter} month={period} />
      {/* Not proven to save files in the computer app. */}
      {!inDesktopApp && data.overview.months.some((m) => m.month <= current && m.total > 0) && <SaveYear data={data} />}
    </>
  );
}

const hasCosts = (data: State) => data.overview.months.some((m) => m.total > 0);

function Page({ now }: { now: State }) {
  const thisYear = now.overview.year;
  const [chosen, setChosen] = useState<number | null>(null); // null follows the calendar into a new year
  const year = chosen ?? thisYear;
  const setYear = (next: number) => setChosen(next === thisYear ? null : next);
  const { data, waiting, failed, retry } = useYear(now, year);
  // Early in the year nothing may be saved yet. The year before tells whether this is the first time.
  const before = useYear(now, hasCosts(now) ? thisYear : thisYear - 1);

  const backToNow = () => {
    setYear(thisYear);
    document.querySelector("main")?.focus({ preventScroll: true }); // the button goes away
  };

  let content: ComponentChildren;
  const empty = !hasCosts(data);
  const unsure = empty && data.overview.year === thisYear; // only then does the year before matter
  if (failed || (unsure && before.failed)) {
    content = (
      <Empty icon="globe" title={t("errorTitle")} text={t("errorText")}
        action={<Button variant="cta" onClick={failed ? retry : before.retry}>{t("retry")}</Button>} />
    );
  } else if (!empty) {
    content = <Year key={data.overview.year} now={now} data={data} />;
  } else if (!unsure) {
    content = (
      <Empty icon="chart" title={t("emptyYearTitle", { year: data.overview.year })} text={t("emptyYearText")}
        action={<Button onClick={backToNow}>{t("backToNow", { year: thisYear })}</Button>} />
    );
  } else if (before.waiting) {
    content = <Skeleton height="172px" />;
  } else if (hasCosts(before.data)) {
    content = (
      <Empty icon="chart" title={t("emptyYearTitle", { year: thisYear })} text={t("lastYearText")}
        action={<Button variant="cta" onClick={() => setYear(thisYear - 1)}>{t("showYear", { year: thisYear - 1 })}</Button>} />
    );
  } else {
    content = (
      <Empty icon="chart" title={t("emptyTitle")} text={t("emptyText")}
        action={<Button variant="cta" icon="plus" onClick={() => (addOpen.value = {})}>{t("emptyAction")}</Button>} />
    );
  }

  return (
    <div class="stats">
      <header class="stats-head">
        <h1>{t("title")}</h1>
        <div class="stats-year">
          <button type="button" aria-label={t("previousYear")} title={t("previousYear")} aria-disabled={year <= FIRST_YEAR}
            onClick={() => year > FIRST_YEAR && setYear(year - 1)}><Icon name="chevron-left" /></button>
          <span aria-live="polite">{year}</span>
          <button type="button" aria-label={t("nextYear")} title={t("nextYear")} aria-disabled={year >= thisYear}
            onClick={() => year < thisYear && setYear(year + 1)}><Icon name="chevron-right" /></button>
        </div>
      </header>
      <StatsTabs />
      <div class="stats-body" aria-busy={waiting}>{content}</div>
    </div>
  );
}

export default function Stats() {
  return state.value && <Page now={state.value} />;
}
