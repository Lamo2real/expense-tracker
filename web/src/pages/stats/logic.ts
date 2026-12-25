import type { Category, MonthTotal, Purchase, Recurring, State } from "../../lib/types";
import { priceAt } from "../costs/logic";

export type Kind = "all" | "fixed" | "purchases";
export interface Filter { category: Category | null; kind: Kind }
export interface Bar { month: string; fixed: number; purchases: number; total: number; planned: boolean }
type Year = Pick<State, "overview" | "purchases">;

const sum = (numbers: number[]) => numbers.reduce((total, n) => total + n, 0);

function bought(purchases: Purchase[], month: string, category: Category | null, lastDay = 31): number {
  return sum(purchases
    .filter((p) => p.date.startsWith(month) && (!category || p.category === category) && Number(p.date.slice(8, 10)) <= lastDay)
    .map((p) => p.amount));
}

/** Fixed costs and purchases of one month, after the filter. Fixed is what is left when purchases are taken away. */
function split(month: MonthTotal, purchases: Purchase[], { category, kind }: Filter) {
  const whole = category ? (month.by_category[category] ?? 0) - bought(purchases, month.month, category) : month.fixed;
  return {
    fixed: kind === "purchases" ? 0 : whole,
    purchases: kind === "fixed" ? 0 : bought(purchases, month.month, category),
  };
}

/** The twelve months. Months after the current one only hold what is planned. */
export function bars({ overview, purchases }: Year, filter: Filter): Bar[] {
  return overview.months.map((m) => {
    const parts = split(m, purchases, filter);
    return { month: m.month, ...parts, total: parts.fixed + parts.purchases, planned: m.month > overview.current_month };
  });
}

/** One month, or with null the whole year without its planned months. */
export function inPeriod(bar: { month: string }, month: string | null, current: string): boolean {
  return month ? bar.month === month : bar.month <= current;
}

export function periodTotal(all: Bar[], month: string | null, current: string) {
  const chosen = all.filter((b) => inPeriod(b, month, current));
  return {
    fixed: sum(chosen.map((b) => b.fixed)),
    purchases: sum(chosen.map((b) => b.purchases)),
    total: sum(chosen.map((b) => b.total)),
  };
}

/**
 * The mean of the finished months, from the first month with any cost at all. The filter does not move that start,
 * so a category bought once a year does not look like a monthly habit. Null until a month is finished.
 */
export function normalMonth({ overview }: Year, all: Bar[]): { amount: number; count: number } | null {
  const first = overview.months.findIndex((m) => m.total > 0);
  if (first < 0) return null;
  const finished = all.slice(first).filter((b) => b.month < overview.current_month);
  if (finished.length === 0) return null;
  return { amount: Math.round(sum(finished.map((b) => b.total)) / finished.length), count: finished.length };
}

/**
 * How much more (or less, below 0) a month cost than the one before it. The current month is compared up to the same
 * day. Null when there is nothing fair to compare with: January, planned months, or an empty month before.
 */
export function change({ overview, purchases }: Year, filter: Filter, month: string, today: number): number | null {
  const index = overview.months.findIndex((m) => m.month === month);
  const now = overview.months[index];
  const before = overview.months[index - 1];
  if (!now || !before || before.total === 0 || month > overview.current_month) return null;
  const lastDay = month === overview.current_month ? today : 31;
  const upTo = (m: MonthTotal) =>
    split(m, purchases, filter).fixed + (filter.kind === "fixed" ? 0 : bought(purchases, m.month, filter.category, lastDay));
  return upTo(now) - upTo(before);
}

/** Categories of the period, largest first. */
export function ranked(data: Year, kind: Kind, month: string | null): { category: Category; amount: number }[] {
  const totals = new Map<Category, number>();
  for (const m of data.overview.months.filter((m) => inPeriod(m, month, data.overview.current_month))) {
    for (const category of Object.keys(m.by_category) as Category[]) {
      const { fixed, purchases } = split(m, data.purchases, { category, kind });
      totals.set(category, (totals.get(category) ?? 0) + fixed + purchases);
    }
  }
  return [...totals].map(([category, amount]) => ({ category, amount })).filter((c) => c.amount > 0)
    .sort((a, b) => b.amount - a.amount);
}

export function biggest(data: Year, category: Category | null, month: string | null): Purchase[] {
  return data.purchases
    .filter((p) => inPeriod({ month: p.date.slice(0, 7) }, month, data.overview.current_month) && (!category || p.category === category))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 5);
}

const isActive = (r: Recurring, month: string) =>
  r.start.slice(0, 7) <= month && (r.end === null || r.end.slice(0, 7) >= month);

/** What each running subscription costs in a year at today's price, largest first. */
export function yearlySubscriptions(recurring: Recurring[], month: string) {
  return recurring
    .filter((r) => r.category === "subscriptions" && isActive(r, month))
    .map((item) => ({ item, amount: (priceAt(item, month) * 12) / item.every }))
    .sort((a, b) => b.amount - a.amount);
}

/** Running costs whose latest price change was upwards, newest first. A new interval is not a rise. */
export function priceRises(recurring: Recurring[], month: string) {
  return recurring
    .filter((r) => isActive(r, month))
    .flatMap((item) => {
      const [before, after] = item.prices.filter((p) => p.from.slice(0, 7) <= month).slice(-2);
      return before && after && after.every === before.every && after.amount > before.amount
        ? [{ item, before: before.amount, after: after.amount, from: after.from.slice(0, 7) }] : [];
    })
    .sort((a, b) => b.from.localeCompare(a.from))
    .slice(0, 5);
}
