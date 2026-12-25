import { useSignal, type Signal } from "@preact/signals";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { api } from "../lib/api";
import { categoryName, exactMoney, money, month } from "../lib/format";
import { lang } from "../lib/i18n";
import { state } from "../lib/store";
import type { Purchase, State } from "../lib/types";
import { Button, Empty, HitCount, Icon, Skeleton } from "../ui";
import { addOpen } from "./add/open";
import { t } from "./costs/copy";
import { CostRow } from "./costs/CostRow";
import { DetailSheet } from "./costs/DetailSheet";
import {
  companiesFor, costKey, dueIn, firstOf, isOver, matches, monthlyShare, needsLastYear, purchasesByMonth, recurringCost,
  type Cost, type Filter, type FixedCost, type Group,
} from "./costs/logic";
import "./Costs.css";

const PAGE = 100; // purchases drawn at a time
const FILTERS: Filter[] = ["all", "subscription", "bill", "loan", "purchase"];

/** Purchases of earlier years, fetched when asked for and refreshed after every change. Last year comes by itself when this year has few. */
function useOlderPurchases(data: State, newestYear: number) {
  const [oldestYear, setOldestYear] = useState(newestYear);
  const [older, setOlder] = useState<Purchase[]>([]);
  const [status, setStatus] = useState<"idle" | "busy" | "failed">("idle");
  const [asked, setAsked] = useState(false);
  const latest = useRef(0); // a slow, older answer must not replace a newer one

  const fetchBackTo = async (year: number) => {
    const request = ++latest.current;
    const years = Array.from({ length: newestYear - year }, (_, i) => newestYear - 1 - i);
    try {
      const states = await Promise.all(years.map((y) => api.get<State>(`/api/state?year=${y}`)));
      if (request !== latest.current) return;
      setOlder(states.flatMap((s) => s.purchases));
      setOldestYear(year);
      setStatus("idle");
    } catch {
      if (request === latest.current) setStatus("failed");
    }
  };

  useEffect(() => {
    const year = oldestYear === newestYear && needsLastYear(data.purchases) ? newestYear - 1 : oldestYear;
    if (year < newestYear) void fetchBackTo(year);
  }, [data]);

  const showMore = () => {
    setStatus("busy");
    setAsked(true);
    void fetchBackTo(oldestYear - 1);
  };
  const loading = status === "idle" && oldestYear === newestYear && needsLastYear(data.purchases);
  return { older, oldestYear, status, loading, asked, showMore };
}

const NO_COMPANIES = { search: "", ids: new Set<string>() };

/** The companies found last, and the search they answer. Until they come, only names and categories match. */
function useCompanies(search: string): typeof NO_COMPANIES {
  const [companies, setCompanies] = useState(NO_COMPANIES);
  useEffect(() => {
    if (!search) return setCompanies(NO_COMPANIES);
    let current = true;
    companiesFor(search).catch(() => NO_COMPANIES.ids).then((ids) => { if (current) setCompanies({ search, ids }); });
    return () => { current = false; };
  }, [search]);
  return companies;
}

/** A year can hold thousands of purchases, so more are drawn as the end of the list comes near. */
function useLongList(groups: Group<Purchase>[], view: string) {
  const [limit, setLimit] = useState(PAGE);
  const [seen, setSeen] = useState(view);
  if (view !== seen) {
    setSeen(view);
    setLimit(PAGE);
  }
  const more = groups.reduce((sum, g) => sum + g.items.length, 0) > limit;
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!more) return;
    const observer = new IntersectionObserver(
      (entries) => { if (entries.some((e) => e.isIntersecting)) setLimit(limit + PAGE); },
      { rootMargin: "1500px" },
    );
    observer.observe(end.current!);
    return () => observer.disconnect();
  }, [more, limit]);
  return { drawn: firstOf(groups, limit), more, end };
}

/** Apart from the list, so that opening a cost does not draw every row again. */
function OpenCost({ costs, now, openKey }: { costs: Cost[]; now: string; openKey: Signal<string | null> }) {
  const open = costs.find((c) => costKey(c) === openKey.value) ?? null;
  return <DetailSheet cost={open} now={now} onClose={() => { openKey.value = null; }} />;
}

function Loaded({ data }: { data: State }) {
  const now = data.overview.current_month;
  const thisYear = Number(now.slice(0, 4));
  const [query, setQuery] = useState("");
  const [chosenFilter, setFilter] = useState<Filter>("all");
  const openKey = useSignal<string | null>(null);
  const { older, oldestYear, status, loading, asked, showMore } = useOlderPurchases(data, thisYear);

  const costs = useMemo<Cost[]>(() => {
    const purchases = new Map([...older, ...data.purchases].map((p) => [p.id, p]));
    return [
      ...data.recurring.map(recurringCost),
      ...data.loans.map((item): Cost => ({ kind: "loan", item })),
      ...[...purchases.values()].map((item): Cost => ({ kind: "purchase", item })),
    ];
  }, [data, older]);

  // Without any costs there is nothing to search or filter, so neither shows.
  const none = costs.length === 0;
  const filter = none ? "all" : chosenFilter;
  const search = none ? "" : query.trim();
  const companies = useCompanies(search);
  const searchField = useRef<HTMLInputElement>(null);
  const setSearchField = (el: HTMLInputElement | null) => {
    searchField.current = el;
    el?.setAttribute("autocorrect", "off"); // as a property, Safari reads the word "off" as true
  };
  const clearSearch = () => {
    setQuery("");
    searchField.current?.focus();
  };
  const ofKind = useMemo(() => costs.filter((c) => filter === "all" || c.kind === filter), [costs, filter]);
  const shown = useMemo(() => {
    if (!search) return ofKind;
    return ofKind.filter((c) => {
      const category = categoryName(c.kind === "loan" ? "loans" : c.item.category);
      return matches(search, `${c.item.name} ${category}`)
        || (c.item.service !== null && companies.ids.has(c.item.service));
    });
  }, [ofKind, search, companies, lang.value]);

  const isFixed = (c: Cost): c is FixedCost => c.kind !== "purchase";
  const fixed = shown.filter(isFixed);
  const byShare = (a: FixedCost, b: FixedCost) => monthlyShare(b, now) - monthlyShare(a, now) || a.item.name.localeCompare(b.item.name);
  const active = fixed.filter((c) => !isOver(c, now)).sort(byShare);
  const over = fixed.filter((c) => isOver(c, now)).sort((a, b) => a.item.name.localeCompare(b.item.name));
  const bought = purchasesByMonth(shown.flatMap((c) => (c.kind === "purchase" ? [c.item] : [])));
  const fixedTotal = active.reduce((sum, c) => sum + monthlyShare(c, now), 0);
  // Everything together is what this month costs, as on Home. One kind of cost shows what it takes from a normal month.
  // A search looks for one of them, and changes neither.
  const whole = filter === "all" ? data.overview.months.find((m) => m.month === now) : undefined;
  const total = whole?.total ?? ofKind.reduce((sum, c) =>
    sum + (isFixed(c) ? (filter === "all" ? dueIn : monthlyShare)(c, now) : c.item.date.startsWith(now) ? c.item.amount : 0), 0);
  const extra = whole?.extra ?? 0;

  const { drawn, more, end } = useLongList(bought, `${filter} ${search}`);
  const row = (c: Cost) => <CostRow key={costKey(c)} cost={c} now={now} onOpen={() => { openKey.value = costKey(c); }} />;
  const monthName = month(now, "long");
  const withPurchases = filter === "all" || filter === "purchase";
  const waiting = loading && withPurchases;
  // Someone without any costs has nothing older either. The button stays when it is the way to try again.
  const canShowOlder = withPurchases && !more && !waiting && (!none || asked || status === "failed");
  const add = () => { addOpen.value = filter === "all" ? {} : { kind: filter }; };

  return (
    <>
      <div class="costs-side">
        <h1>{t("title")}</h1>
        {!none && (
          <>
            <div class="costs-total" aria-live="polite">
              <strong style={{ "--chars": money(total).length }}>{money(total)}</strong>
              <span>
                {filter === "purchase" ? t("boughtIn", { month: monthName })
                  : filter === "all" ? t("totalIn", { month: monthName })
                  : t("perMonthNow")}
              </span>
              {whole && (
                <small>
                  {t(extra ? "splitExtra" : "split", {
                    fixed: exactMoney(whole.fixed - extra), extra: exactMoney(extra), bought: exactMoney(whole.total - whole.fixed),
                  })}
                </small>
              )}
            </div>
            <div class="costs-search">
              <Icon name="search" />
              <input
                ref={setSearchField} type="search" value={query} placeholder={t("search")} aria-label={t("search")}
                autocomplete="off" spellcheck={false} enterkeyhint="search"
                onInput={(e) => setQuery(e.currentTarget.value)}
              />
              {query && (
                <button type="button" aria-label={t("clear")} title={t("clear")} onClick={clearSearch}><Icon name="close" /></button>
              )}
            </div>
            <HitCount count={search && !waiting && companies.search === search ? shown.length : null} />
            <div class="costs-chips" role="group" aria-label={t("show")}>
              {FILTERS.map((f) => (
                <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>{t(f)}</button>
              ))}
            </div>
          </>
        )}
      </div>

      <div class="costs-list">
        {shown.length === 0 && (
          waiting ? <Skeleton height="72px" /> : search ? (
            <Empty
              icon="search" title={t("noMatchTitle")} text={t("noMatchText", { query: search })}
              action={<Button variant="quiet" onClick={() => { clearSearch(); setFilter("all"); }}>{t("showAll")}</Button>}
            />
          ) : (
            <Empty
              icon="costs"
              title={t(filter === "all" ? "emptyTitle" : "emptyKindTitle")}
              text={t(filter === "all" ? "emptyText" : "emptyKindText")}
              action={<Button variant="cta" icon="plus" onClick={add}>{t("add")}</Button>}
            />
          )
        )}
        <div class="costs-groups">
          {fixed.length > 0 && (
            <div>
              {active.length > 0 && (
                <section class="costs-group">
                  <h2><span>{t("fixed")}</span><strong>{t("aboutPerMonth", { amount: money(fixedTotal) })}</strong></h2>
                  {active.some((c) => c.kind !== "loan" && c.item.every > 1) && <p class="costs-group-note">{t("spread")}</p>}
                  <ul>{active.map(row)}</ul>
                </section>
              )}
              {over.length > 0 && (
                <section class="costs-group costs-group-over">
                  <h2>{t("over")}</h2>
                  <ul>{over.map(row)}</ul>
                </section>
              )}
            </div>
          )}
          {drawn.length > 0 && (
            <div>
              {drawn.map((g) => (
                <section key={g.key} class="costs-group">
                  <h2><span>{t("once")} · {month(g.key, "long")}</span><strong>{exactMoney(g.total)}</strong></h2>
                  <ul>{g.items.map((item) => row({ kind: "purchase", item }))}</ul>
                </section>
              ))}
              {more && <div ref={end} />}
            </div>
          )}
        </div>
        {canShowOlder && (
          <div class="costs-older">
            {status === "failed" && <p role="alert">{t("olderFail")}</p>}
            {asked && oldestYear < thisYear && !older.some((p) => p.date.startsWith(String(oldestYear))) && (
              <p>{t("olderEmpty", { year: oldestYear })}</p>
            )}
            <Button variant="quiet" busy={status === "busy"} onClick={showMore}>{t("older", { year: oldestYear - 1 })}</Button>
          </div>
        )}
      </div>

      <OpenCost costs={costs} now={now} openKey={openKey} />
    </>
  );
}

export default function Costs() {
  return state.value && <div class="costs"><Loaded data={state.value} /></div>;
}
