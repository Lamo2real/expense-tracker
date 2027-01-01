import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { api } from "../lib/api";
import { hasEnded } from "../lib/bank";
import { dayString, today } from "../lib/date";
import { categoryName, day, exactMoney, money, month } from "../lib/format";
import { defineCopy, t as common } from "../lib/i18n";
import { Link } from "../lib/router";
import { state } from "../lib/store";
import type { Budgets, Category, MonthTotal, Purchase, State } from "../lib/types";
import { Button, Empty, Icon, ServiceLogo } from "../ui";
import { addOpen } from "./add/open";
import { t as bankText } from "./bank/copy";
import { DetailSheet } from "./costs/DetailSheet";
import { comingUp, type Cost, costKey, needsLastYear, type Payment, recurringCost } from "./costs/logic";
import { PhoneInstall } from "./install/PhoneInstall";
import { byUse } from "./profile/budgets";
import { Waiting, waiting } from "./waiting/Waiting";
import "./Home.css";

const t = defineCopy({
  sv: {
    left: "Kvar i {month}",
    over: "För mycket i {month}",
    cost: "Kostar i {month}",
    leftNote: "När alla kända kostnader är betalda.",
    overNote: "Kostnaderna är större än inkomsten.",
    ofIncome: "Inkomst",
    paid: "Betalat",
    toCome: "Att betala",
    budgetUsed: "{spent} av {limit} i budgeten",
    barLabel: "Använt den här månaden",
    next: "På gång",
    nextNone: "Inget att betala de närmaste 30 dagarna.",
    today: "I dag",
    tomorrow: "I morgon",
    yesterday: "I går",
    pots: "Budget",
    potLeft: "{amount} kvar",
    potOver: "{amount} för mycket",
    potOf: "av {limit}",
    latest: "Senaste köpen",
    latestNone: "Inga köp än. Tryck på plus när du har köpt något.",
    all: "Visa alla",
    addIncome: "Lägg till din inkomst",
    addIncomeText: "Då ser du hur mycket du har kvar.",
    addBudget: "Sätt en budget",
    addBudgetText: "Bestäm hur mycket mat eller nöje får kosta.",
    firstTitle: "Lägg till din första kostnad",
    firstText: "Börja med en du känner till, som hyran eller Netflix.",
    firstAction: "Lägg till kostnad",
  },
  en: {
    left: "Left in {month}",
    over: "Too much in {month}",
    cost: "Costs in {month}",
    leftNote: "After all known costs are paid.",
    overNote: "Your costs are higher than your income.",
    ofIncome: "Income",
    paid: "Spent",
    toCome: "Still to pay",
    budgetUsed: "{spent} of {limit} in your budget",
    barLabel: "Used this month",
    next: "Coming up",
    nextNone: "Nothing to pay in the next 30 days.",
    today: "Today",
    tomorrow: "Tomorrow",
    yesterday: "Yesterday",
    pots: "Budget",
    potLeft: "{amount} left",
    potOver: "{amount} too much",
    potOf: "of {limit}",
    latest: "Latest purchases",
    latestNone: "No purchases yet. Press plus when you have bought something.",
    all: "Show all",
    addIncome: "Add your income",
    addIncomeText: "Then you can see how much you have left.",
    addBudget: "Set a budget",
    addBudgetText: "Choose how much food or fun may cost.",
    firstTitle: "Add your first cost",
    firstText: "Start with one you know, like rent or Netflix.",
    firstAction: "Add a cost",
  },
});

const SHOWN = 5;
const DAYS_AHEAD = 30; // always reaches the end of this month

function dayLabel(date: string): string {
  if (date === today.value) return t("today");
  if (date === dayString(1)) return t("tomorrow");
  if (date === dayString(-1)) return t("yesterday");
  return day(date, "short");
}

const share = (part: number, whole: number) => Math.min(100, Math.max(0, (part / whole) * 100));

/** `used` is gone, `planned` will be used before the month ends. When it is too much, a line marks the limit. */
function Bar({ used, planned = 0, limit, label }: { used: number; planned?: number; limit: number; label: string }) {
  const whole = Math.max(limit, used + planned, 1);
  const over = used + planned > limit;
  return (
    <div
      class="home-bar"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(share(used + planned, limit))}
    >
      <span class="home-bar-used" style={{ width: `${share(used, whole)}%` }} />
      <span class="home-bar-planned" style={{ width: `${share(planned, whole)}%` }} />
      {over && <span class="home-bar-limit" style={{ left: `${share(limit, whole)}%` }} />}
    </div>
  );
}

function Hero({ income, budgets, now, planned }: {
  income: number | null; budgets: [Category, number][]; now: MonthTotal; planned: number;
}) {
  const name = month(now.month, "name");
  const used = Math.max(0, now.total - planned);
  const left = income ? income - now.total : null;
  const amount = money(left === null ? now.total : Math.abs(left));
  const title = left === null ? "cost" : left < 0 ? "over" : "left";

  const limit = budgets.reduce((sum, [, l]) => sum + l, 0);
  const budgetSpent = budgets.reduce((sum, [c]) => sum + (now.by_category[c] ?? 0), 0);

  return (
    <section class={left !== null && left < 0 ? "home-hero home-hero-over" : "home-hero"}>
      <div class="home-hero-main">
        <h1 class="home-hero-title">{t(title, { month: name })}</h1>
        <p class="home-hero-amount" style={{ "--chars": Math.max(amount.length, 7) }}>{amount}</p>
        {left !== null && <p class="home-hero-note">{t(left < 0 ? "overNote" : "leftNote")}</p>}
      </div>
      <div class="home-hero-side">
        {income ? (
          <Bar used={used} planned={planned} limit={income} label={t("barLabel")} />
        ) : limit > 0 && (
          <>
            <Bar used={budgetSpent} limit={limit} label={t("barLabel")} />
            <p class="home-hero-note">{t("budgetUsed", { spent: money(budgetSpent), limit: money(limit) })}</p>
          </>
        )}
        {(income || planned > 0) && (
          <dl class="home-facts">
            <Fact label={t("paid")} value={used} dot={income ? "used" : undefined} />
            {planned > 0 && <Fact label={t("toCome")} value={planned} dot={income ? "planned" : undefined} />}
            {income ? <Fact label={t("ofIncome")} value={income} /> : null}
          </dl>
        )}
      </div>
    </section>
  );
}

function Fact({ label, value, dot }: { label: string; value: number; dot?: "used" | "planned" }) {
  return (
    <div>
      <dt>{dot && <span class={`home-dot home-bar-${dot}`} />}{label}</dt>
      <dd>{money(value)}</dd>
    </div>
  );
}

const PLACES = { addIncome: "/profile#profile-income", addBudget: "/profile#profile-limits" };

function Suggestion({ kind }: { kind: "addIncome" | "addBudget" }) {
  return (
    <Link href={PLACES[kind]} class="home-suggestion">
      <span>
        <strong>{t(kind)}</strong>
        <span>{t(`${kind}Text`)}</span>
      </span>
      <Icon name="chevron-right" />
    </Link>
  );
}

/** The law lets an approval last half a year at most. */
function EndedBank({ bank }: { bank: string }) {
  return (
    <Link href="/profile#profile-banks" class="home-suggestion">
      <span>
        <strong>{bankText("homeEnded", { bank })}</strong>
        <span>{bankText("homeEndedText")}</span>
      </span>
      <Icon name="chevron-right" />
    </Link>
  );
}

function Section({ title, href, children }: { title: string; href?: string; children: ComponentChildren }) {
  return (
    <section class="home-section">
      <header>
        <h2>{title}</h2>
        {href && <Link href={href} aria-label={`${t("all")}: ${title}`}>{t("all")}</Link>}
      </header>
      {children}
    </section>
  );
}

function Row({ name, category, service, date, amount, onClick }: {
  name: string; category: Category; service: string | null; date: string; amount: number; onClick: () => void;
}) {
  return (
    <li>
      <button type="button" class="home-row" onClick={onClick}>
        <ServiceLogo service={service} name={name} category={category} size={44} />
        <span class="home-row-text">
          <span class="home-row-name">{name}</span>
          <span class="home-row-day">{dayLabel(date)}</span>
        </span>
        <span class="home-row-amount">{exactMoney(amount)}</span>
      </button>
    </li>
  );
}

function Next({ payments, onOpen }: { payments: Payment[]; onOpen: (cost: Cost) => void }) {
  return (
    <Section title={t("next")} href={payments.length > SHOWN ? "/costs" : undefined}>
      {payments.length === 0 ? <p class="home-none">{t("nextNone")}</p> : (
        <ul class="home-list">
          {payments.slice(0, SHOWN).map(({ cost, date, amount }) => (
            <Row
              key={costKey(cost)}
              name={cost.item.name}
              category={cost.kind === "loan" ? "loans" : cost.item.category}
              service={cost.item.service}
              date={date}
              amount={amount}
              onClick={() => onOpen(cost)}
            />
          ))}
        </ul>
      )}
    </Section>
  );
}

function Pots({ budgets, spent }: { budgets: [Category, number][]; spent: MonthTotal["by_category"] }) {
  return (
    <Section title={t("pots")}>
      <ul class="home-list">
        {budgets.map(([category, limit]) => {
          const used = spent[category] ?? 0;
          const left = limit - used;
          return (
            <li key={category} class="home-pot">
              <Icon name={category} />
              <span class="home-pot-name">{categoryName(category)}</span>
              <span class="home-pot-left">
                <strong class={left < 0 ? "home-over" : undefined}>
                  {t(left < 0 ? "potOver" : "potLeft", { amount: money(Math.abs(left)) })}
                </strong>
                <span>{t("potOf", { limit: money(limit) })}</span>
              </span>
              <Bar used={used} limit={limit} label={categoryName(category)} />
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function Latest({ purchases, onOpen }: { purchases: Purchase[]; onOpen: (cost: Cost) => void }) {
  const latest = purchases.toSorted((a, b) => b.date.localeCompare(a.date)).slice(0, SHOWN);
  return (
    <Section title={t("latest")} href={purchases.length > SHOWN ? "/costs" : undefined}>
      {latest.length === 0 ? <p class="home-none">{t("latestNone")}</p> : (
        <ul class="home-list">
          {latest.map((p) => (
            <Row key={p.id} {...p} onClick={() => onOpen({ kind: "purchase", item: p })} />
          ))}
        </ul>
      )}
    </Section>
  );
}

const pots = (budgets: Budgets, spent: MonthTotal["by_category"]) =>
  byUse(budgets, spent).map((category): [Category, number] => [category, budgets[category]!]);

/**
 * The state holds this year only, so early in the year the latest purchases may be from last year. A payment that waits
 * is compared with last year's too. `latest` is null while asking. `failed` says that last year is not in it.
 */
function useLatestPurchases(data: State | null, waits: boolean) {
  const [before, setBefore] = useState<Purchase[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const needed = data !== null && (needsLastYear(data.purchases) || waits);
  useEffect(() => {
    if (!needed) return;
    let stale = false;
    setAsking(true);
    api.get<State>(`/api/state?year=${data.overview.year - 1}`).then(
      (last) => { if (!stale) setBefore(last.purchases); },
      () => { if (!stale) setFailed(true); },
    ).then(() => { if (!stale) setAsking(false); });
    return () => { stale = true; };
  }, [data, needed, attempt]);

  const latest = useMemo(() => {
    if (!data) return null;
    if (!needed) return data.purchases;
    if (!before) return failed ? data.purchases : null;
    // A purchase that was moved to this year may still be in the older answer.
    const ids = new Set(data.purchases.map((p) => p.id));
    return [...data.purchases, ...before.filter((p) => !ids.has(p.id))];
  }, [data, needed, before, failed]);
  return { latest, failed: failed && !before, asking, retry: () => setAttempt(attempt + 1) };
}

export default function Home() {
  const data = state.value;
  const waits = waiting.value.length > 0;
  const { latest, failed, asking, retry } = useLatestPurchases(data, waits);
  const [openKey, setOpenKey] = useState<string | null>(null);
  if (!data) return null;

  const { me, recurring, loans, purchases, overview } = data;
  const nothingThisYear = recurring.length + loans.length + purchases.length === 0;
  if (nothingThisYear && !waits && !latest) return null; // last year decides whether this is the first time
  if (nothingThisYear && !waits && failed) {
    return (
      <div class="home home-center">
        <Empty icon="globe" title={common("failedTitle")} text={common("failedText")}
          action={<Button variant="cta" busy={asking} onClick={retry}>{common("retry")}</Button>} />
      </div>
    );
  }
  if (nothingThisYear && !waits && latest?.length === 0) {
    return (
      <div class="home home-center">
        <Empty
          icon="home"
          title={t("firstTitle")}
          text={t("firstText")}
          action={<Button variant="cta" icon="plus" onClick={() => (addOpen.value = {})}>{t("firstAction")}</Button>}
        />
        <PhoneInstall calm />
      </div>
    );
  }

  const ym = overview.current_month;
  const now = overview.months.find((m) => m.month === ym) ?? { month: ym, total: 0, fixed: 0, by_category: {} };
  const budgets = pots(data.budgets, now.by_category);
  const payments = comingUp(data, today.value, dayString(DAYS_AHEAD));
  const planned = payments.reduce((sum, p) => sum + (p.date.startsWith(ym) ? p.amount : 0), 0);
  const costs: Cost[] = [
    ...recurring.map(recurringCost),
    ...loans.map((item): Cost => ({ kind: "loan", item })),
    ...(latest ?? purchases).map((item): Cost => ({ kind: "purchase", item })),
  ];
  const ended = data.banks?.find((bank) => hasEnded(bank.until));
  const open = (cost: Cost) => setOpenKey(costKey(cost));

  return (
    <div class="home">
      {waits ? <Waiting purchases={latest} /> : <PhoneInstall />}
      {ended && <EndedBank bank={ended.bank} />}
      <Hero income={me.income} budgets={budgets} now={now} planned={planned} />
      {me.income === null ? <Suggestion kind="addIncome" /> : budgets.length === 0 && <Suggestion kind="addBudget" />}
      <div class="home-sections">
        <Next payments={payments} onOpen={open} />
        {budgets.length > 0 && <Pots budgets={budgets} spent={now.by_category} />}
        {(latest || purchases.length > 0) && <Latest purchases={latest ?? purchases} onOpen={open} />}
      </div>
      <DetailSheet cost={costs.find((c) => costKey(c) === openKey) ?? null} now={ym} onClose={() => setOpenKey(null)} />
    </div>
  );
}
