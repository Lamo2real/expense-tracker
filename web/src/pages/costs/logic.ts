import { shiftMonth } from "../../lib/date";
import type { Loan, LoanRow, Purchase, Recurring, State } from "../../lib/types";
import { withoutExtra } from "../add/logic";

export type Filter = "all" | "subscription" | "bill" | "loan" | "purchase";
export type Cost =
  | { kind: "subscription" | "bill"; item: Recurring }
  | { kind: "loan"; item: Loan }
  | { kind: "purchase"; item: Purchase };
export type FixedCost = Exclude<Cost, { kind: "purchase" }>;

export const costKey = (c: Cost) => `${c.kind === "loan" || c.kind === "purchase" ? c.kind : "recurring"}:${c.item.id}`;

export const recurringCost = (item: Recurring): FixedCost => ({
  kind: item.category === "subscriptions" ? "subscription" : "bill",
  item,
});

const monthIndex = (ym: string) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1;

/** The price and interval that apply in a month. Before the start, the first ones. */
export const termsAt = (r: Recurring, month: string) => r.prices.findLast((p) => p.from <= month) ?? r.prices[0]!;

export const priceAt = (r: Recurring, month: string): number => termsAt(r, month).amount;

/** The month whose price is shown: this one, or the last one when the cost has ended, because a later price was never paid. */
export function priceMonth(r: Recurring, now: string): string {
  const end = r.end?.slice(0, 7);
  return end && end < now ? end : now;
}

/** Whether a payment falls in the month. The same rule as `due` in the backend's overview.py. */
export function isDue(r: Recurring, month: string): boolean {
  if (month < r.start.slice(0, 7) || (r.end !== null && month > r.end)) return false;
  if (r.pauses.some((p) => p.from <= month && month <= p.to)) return false;
  // Counted from the month in which this interval began. A new price alone keeps the rhythm.
  const { every } = termsAt(r, month);
  const past = r.prices.filter((p) => p.from <= month);
  const began = past[past.findLastIndex((p) => p.every !== every) + 1]!.from;
  const now = monthIndex(month);
  let begin = monthIndex(began);
  // After a pause that missed a payment, the count starts again. Otherwise the period is already paid.
  for (const pause of r.pauses) {
    const [first, last] = [monthIndex(pause.from), monthIndex(pause.to)];
    const paymentsUntil = (index: number) => Math.floor((index - begin) / every);
    if (begin <= last && last < now && paymentsUntil(last) > paymentsUntil(first - 1)) begin = last + 1;
  }
  return (now - begin) % every === 0;
}

/** Stopped means the last active month has passed. The last month itself still counts. */
export function isOver(c: FixedCost, month: string): boolean {
  if (c.kind === "loan") return c.item.summary.payoff_month < month;
  return c.item.end !== null && c.item.end.slice(0, 7) < month;
}

/** What a cost takes from a normal month: a yearly bill counts as a twelfth, and an extra loan repayment not at all. */
export function monthlyShare(c: FixedCost, month: string): number {
  if (isOver(c, month) || c.item.start.slice(0, 7) > month) return 0;
  if (c.kind === "loan") {
    const row = c.item.summary.this_month;
    return row ? withoutExtra(row, c.item.extras).payment : 0;
  }
  const { amount, every } = termsAt(c.item, month);
  return Math.round(amount / every);
}

/** The day in a month on which something that started on `start` is paid. */
export function payDay(start: string, month: string): string {
  const [year, number] = month.split("-").map(Number) as [number, number];
  const lastDay = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return `${month}-${String(Math.min(Number(start.slice(8, 10)), lastDay)).padStart(2, "0")}`;
}

const LOOK_AHEAD = 24; // months: enough for a yearly bill whose interval changes on the way

/** The first payment in `month` or later, or null when nothing more will be paid. */
export function nextPayment(r: Recurring, month: string): string | null {
  const first = month > r.start.slice(0, 7) ? month : r.start.slice(0, 7);
  for (let i = 0; i < LOOK_AHEAD; i++) {
    const candidate = shiftMonth(first, i);
    if (isDue(r, candidate)) return payDay(r.start, candidate);
  }
  return null;
}

/** The next payment from this day on: one earlier this month is already paid. */
export function nextPaymentFrom(r: Recurring, date: string): string | null {
  const month = date.slice(0, 7);
  const next = nextPayment(r, month);
  return next && next < date ? nextPayment(r, shiftMonth(month, 1)) : next;
}

export interface Payment { cost: FixedCost; date: string; amount: number }

/** The next payment of every fixed cost, those from `from` to `to`, soonest first. */
export function comingUp({ recurring, loans }: Pick<State, "recurring" | "loans">, from: string, to: string): Payment[] {
  const payments: Payment[] = [];
  for (const item of recurring) {
    const date = nextPaymentFrom(item, from);
    if (date) payments.push({ cost: recurringCost(item), date, amount: priceAt(item, date.slice(0, 7)) });
  }
  for (const item of loans) {
    for (const row of [item.summary.this_month, item.summary.next_month]) {
      const date = row && payDay(item.start, row.month);
      if (!date || date < from) continue;
      payments.push({ cost: { kind: "loan", item }, date, amount: row.payment });
      break;
    }
  }
  return payments
    .filter((p) => p.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);
}

/** What is really paid in a month: a yearly bill counts in full, and only when it is due. */
export function dueIn(c: FixedCost, month: string): number {
  if (c.kind === "loan") return c.item.summary.this_month?.payment ?? 0;
  return isDue(c.item, month) ? priceAt(c.item, month) : 0;
}

export const fold = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** Every typed word must start a word in the text, or appear in it once it is 3 letters long. */
export function matches(query: string, text: string): boolean {
  const words = fold(text).split(/[^\p{L}\p{N}]+/u);
  return fold(query)
    .split(/\s+/)
    .every((q) => words.some((w) => w.startsWith(q) || (q.length > 2 && w.includes(q))));
}

const MEANT = 50;

/** The ids of the companies a search means. Only the best hits: "mat" also finds H&M, as number 851 of 1,195. */
export async function companiesFor(search: string): Promise<Set<string>> {
  // The catalogue is large, so it is only fetched when someone searches.
  const { findServices } = await import("../../data/services");
  return new Set((await findServices(search)).found.slice(0, MEANT).map((s) => s.id));
}

/** The state holds this year only, so early in the year the latest purchases may be from last year. */
export const needsLastYear = (purchases: Purchase[]) => purchases.length < 5;

export interface Group<T> { key: string; total: number; items: T[] }

export function purchasesByMonth(purchases: Purchase[]): Group<Purchase>[] {
  const groups = new Map<string, Group<Purchase>>();
  for (const p of purchases.toSorted((a, b) => b.date.localeCompare(a.date))) {
    const key = p.date.slice(0, 7);
    const group = groups.get(key) ?? { key, total: 0, items: [] };
    group.items.push(p);
    group.total += p.amount;
    groups.set(key, group);
  }
  return [...groups.values()];
}

/**
 * What to compare to show how the interest moves. Two whole years, or when the loan did not run all of this year:
 * this payment and the one a year later. Null when the loan ends before that.
 */
export function interestAhead(loan: Loan, rows: LoanRow[], month: string) {
  const { this_year_interest, next_year_interest } = loan.summary;
  const year = month.slice(0, 4);
  if (loan.start.slice(0, 7) <= `${year}-01`) {
    return { by: "year" as const, from: [year, this_year_interest] as const, to: [String(Number(year) + 1), next_year_interest] as const };
  }
  const index = Math.max(0, rows.findIndex((r) => r.month === month));
  const [now, later] = [rows[index], rows[index + 12]];
  return now && later ? { by: "month" as const, from: [now.month, now.interest] as const, to: [later.month, later.interest] as const } : null;
}

/** The first `limit` things, with every group's total still counting all of them. */
export function firstOf<T>(groups: Group<T>[], limit: number): Group<T>[] {
  const shown: Group<T>[] = [];
  for (const group of groups) {
    if (limit <= 0) break;
    shown.push({ ...group, items: group.items.slice(0, limit) });
    limit -= group.items.length;
  }
  return shown;
}

export interface YearRows { year: string; interest: number; principal: number; balance: number; rows: LoanRow[] }

export function scheduleByYear(rows: LoanRow[]): YearRows[] {
  const years: YearRows[] = [];
  for (const row of rows) {
    const year = row.month.slice(0, 4);
    let last = years.at(-1);
    if (last?.year !== year) {
      last = { year, interest: 0, principal: 0, balance: 0, rows: [] };
      years.push(last);
    }
    last.interest += row.interest;
    last.principal += row.principal;
    last.balance = row.balance;
    last.rows.push(row);
  }
  return years;
}
