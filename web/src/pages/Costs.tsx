import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { searchServices } from "../data/services";
import { api } from "../lib/api";
import { categoryName, exactMoney, money, month } from "../lib/format";
import { lang } from "../lib/i18n";
import { state } from "../lib/store";
import type { Purchase, State } from "../lib/types";
import { Button, Empty, Icon } from "../ui";
import { addOpen } from "./add/open";
import { t } from "./costs/copy";
import { CostRow } from "./costs/CostRow";
import { DetailSheet } from "./costs/DetailSheet";
import {
  costKey, dueIn, isOver, matches, monthlyShare, purchasesByMonth, recurringCost,
  type Cost, type Filter, type FixedCost,
} from "./costs/logic";
import "./Costs.css";

const FILTERS: Filter[] = ["all", "subscription", "bill", "loan", "purchase"];

/** Purchases of earlier years, fetched when asked for and refreshed after every change. */
function useOlderPurchases(data: State, newestYear: number) {
  const [oldestYear, setOldestYear] = useState(newestYear);
  const [older, setOlder] = useState<Purchase[]>([]);
  const [status, setStatus] = useState<"idle" | "busy" | "failed">("idle");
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
    if (oldestYear < newestYear) void fetchBackTo(oldestYear);
  }, [data]);

  const showMore = () => {
    setStatus("busy");
    void fetchBackTo(oldestYear - 1);
  };
  return { older, oldestYear, status, showMore };
}

/** The company catalogue is large, so it is only fetched when someone searches. Until then names and categories match. */
function useCompanyIds(search: string): Set<string> {
  const [find, setFind] = useState<{ companies: typeof searchServices } | null>(null);
  const needed = search !== "" && !find;
  useEffect(() => {
    if (needed) import("../data/services").then((m) => setFind({ companies: m.searchServices }), () => {});
  }, [needed]);
  return useMemo(() => new Set(search && find ? find.companies(search).map((s) => s.id) : []), [search, find]);
}

function Loaded({ data }: { data: State }) {
  const now = data.overview.current_month;
  const thisYear = Number(now.slice(0, 4));
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [openKey, setOpenKey] = useState<string | null>(null);
  const { older, oldestYear, status, showMore } = useOlderPurchases(data, thisYear);

  const costs = useMemo<Cost[]>(() => {
    const purchases = new Map([...older, ...data.purchases].map((p) => [p.id, p]));
    return [
      ...data.recurring.map(recurringCost),
      ...data.loans.map((item): Cost => ({ kind: "loan", item })),
      ...[...purchases.values()].map((item): Cost => ({ kind: "purchase", item })),
    ];
  }, [data, older]);

  const search = query.trim();
  const companies = useCompanyIds(search);
  const searchField = useRef<HTMLInputElement>(null);
  const clearSearch = () => {
    setQuery("");
    searchField.current?.focus();
  };
  const shown = useMemo(() => {
    return costs.filter((c) => {
      if (filter !== "all" && c.kind !== filter) return false;
      if (!search) return true;
      const category = categoryName(c.kind === "loan" ? "loans" : c.item.category);
      return matches(search, `${c.item.name} ${category}`)
        || (c.item.service !== null && companies.has(c.item.service));
    });
  }, [costs, filter, search, companies, lang.value]);

  const fixed = shown.filter((c): c is FixedCost => c.kind !== "purchase");
  const byShare = (a: FixedCost, b: FixedCost) => monthlyShare(b, now) - monthlyShare(a, now) || a.item.name.localeCompare(b.item.name);
  const active = fixed.filter((c) => !isOver(c, now)).sort(byShare);
  const over = fixed.filter((c) => isOver(c, now)).sort((a, b) => a.item.name.localeCompare(b.item.name));
  const bought = purchasesByMonth(shown.flatMap((c) => (c.kind === "purchase" ? [c.item] : [])));
  const fixedTotal = active.reduce((sum, c) => sum + monthlyShare(c, now), 0);
  const boughtNow = bought.find((g) => g.key === now)?.total ?? 0;
  // Everything together is what this month costs, as on Home. One kind of cost shows what it takes from a normal month.
  const whole = filter === "all" && !search ? data.overview.months.find((m) => m.month === now) : undefined;
  const total = whole?.total
    ?? (filter === "all" ? active.reduce((sum, c) => sum + dueIn(c, now), 0) : fixedTotal) + boughtNow;

  const open = costs.find((c) => costKey(c) === openKey) ?? null;
  const row = (c: Cost) => <CostRow key={costKey(c)} cost={c} now={now} onOpen={() => setOpenKey(costKey(c))} />;
  const monthName = month(now, "long");
  const canShowOlder = filter === "all" || filter === "purchase";
  const add = () => { addOpen.value = filter === "all" ? {} : { kind: filter }; };

  return (
    <>
      <div class="costs-side">
        <h1>{t("title")}</h1>
        <div class="costs-total" aria-live="polite">
          <strong>{money(total)}</strong>
          <span>
            {filter === "purchase" ? t("boughtIn", { month: monthName })
              : filter === "all" ? t("totalIn", { month: monthName })
              : t("perMonthNow")}
          </span>
          {whole && <small>{t("split", { fixed: exactMoney(whole.fixed), bought: exactMoney(whole.total - whole.fixed) })}</small>}
        </div>
        <div class="costs-search">
          <Icon name="search" />
          <input
            ref={searchField} type="search" value={query} placeholder={t("search")} aria-label={t("search")}
            autocomplete="off" autocorrect="off" spellcheck={false} enterkeyhint="search"
            onInput={(e) => setQuery(e.currentTarget.value)}
          />
          {query && (
            <button type="button" aria-label={t("clear")} title={t("clear")} onClick={clearSearch}><Icon name="close" /></button>
          )}
        </div>
        <div class="costs-chips" role="group" aria-label={t("show")}>
          {FILTERS.map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>{t(f)}</button>
          ))}
        </div>
      </div>

      <div class="costs-list">
        {shown.length === 0 && (
          search ? (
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
          {bought.length > 0 && (
            <div>
              {bought.map((g) => (
                <section key={g.key} class="costs-group">
                  <h2><span>{month(g.key, "long")}</span><strong>{exactMoney(g.total)}</strong></h2>
                  <ul>{g.items.map((item) => row({ kind: "purchase", item }))}</ul>
                </section>
              ))}
            </div>
          )}
        </div>
        {canShowOlder && (
          <div class="costs-older">
            {status === "failed" && <p role="alert">{t("olderFail")}</p>}
            {oldestYear < thisYear && !older.some((p) => p.date.startsWith(String(oldestYear))) && (
              <p>{t("olderEmpty", { year: oldestYear })}</p>
            )}
            <Button variant="quiet" busy={status === "busy"} onClick={showMore}>{t("older", { year: oldestYear - 1 })}</Button>
          </div>
        )}
      </div>

      <DetailSheet cost={open} now={now} onClose={() => setOpenKey(null)} />
    </>
  );
}

export default function Costs() {
  return state.value && <div class="costs"><Loaded data={state.value} /></div>;
}
