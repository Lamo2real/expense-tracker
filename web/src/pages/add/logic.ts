import { shiftMonth } from "../../lib/date";
import { lang } from "../../lib/i18n";
import type { Category, Loan, LoanInput, LoanMethod, LoanRow, Purchase, Recurring } from "../../lib/types";

export type AddKind = "subscription" | "bill" | "loan" | "purchase";
export type Editable = Recurring | Loan | Purchase;

export const later = (a: string, b: string) => (a > b ? a : b);

/** Whether the backend takes the year. Browsers read a year typed as "26" as 0026. */
export function goodYear(date: string): boolean {
  const year = Number(date.split("-")[0]);
  return year >= 1950 && year <= 2100;
}

export function kindOf(item: Editable): AddKind {
  if ("principal" in item) return "loan";
  if ("date" in item) return "purchase";
  return item.category === "subscriptions" ? "subscription" : "bill";
}

/** "3,45", "3.45 %" -> 345. Null when it is not a rate between 0 and 100 percent. */
export function parsePercent(text: string): number | null {
  const clean = text.replace(/[\s%]/g, "").replace(",", ".");
  if (!/^(\d+\.?\d*|\.\d+)$/.test(clean)) return null;
  const bp = Math.round(Number(clean) * 100);
  return bp <= 10_000 ? bp : null;
}

/** The month that a new first payment must come before: that of the first later change. Null without any. */
export function startLimit({ prices, pauses, end }: Recurring): string | null {
  return [prices[1]?.from, pauses[0]?.from, end && shiftMonth(end, 1)].filter((month) => !!month).sort()[0] ?? null;
}

/** The month a new price counts from: the one that was picked, or else this month, but never before the first payment. */
export const changesFrom = (picked: string | null, today: string, firstMonth: string) => later(picked ?? today.slice(0, 7), firstMonth);

type Label = Pick<Recurring, "name" | "category" | "service">;

/** What a cost is called, only where it differs, so that a change from another device is not undone. The name and the logo go together. */
export function labelChanges(edit: Label, { name, category, service }: Label): Partial<Label> {
  return {
    ...((name !== edit.name || service !== edit.service) && { name, service }),
    ...(category !== edit.category && { category }),
  };
}

export function parseWhole(text: string): number | null {
  const clean = text.trim();
  return /^\d{1,4}$/.test(clean) ? Number(clean) : null;
}

export interface RateDraft { month: string; percent: string }
export interface ExtraDraft { month: string; amount: number | null }
export interface LoanDraft {
  name: string;
  service: string | null;
  principal: number | null;
  percent: string;
  method: LoanMethod;
  years: string;
  months: string;
  payment: number | null;
  start: string;
  rates: RateDraft[];
  extras: ExtraDraft[];
}

export type LoanField = "principal" | "percent" | "term" | "payment" | "start" | "rates" | "extras";

export function draftFromLoan(loan: Loan | undefined, today: string): LoanDraft {
  if (!loan) {
    return {
      name: "", service: null, principal: null, percent: "", method: "straight", years: "", months: "",
      payment: null, start: today, rates: [], extras: [],
    };
  }
  const percent = (bp: number) => String(bp / 100).replace(".", lang.value === "sv" ? "," : ".");
  return {
    name: loan.name,
    service: loan.service,
    principal: loan.principal,
    percent: percent(loan.rates[0].bp),
    method: loan.method,
    years: loan.months === null ? "" : String(Math.floor(loan.months / 12)),
    months: loan.months && loan.months % 12 ? String(loan.months % 12) : "",
    payment: loan.payment,
    start: loan.start,
    rates: loan.rates.slice(1).map((r) => ({ month: r.from, percent: percent(r.bp) })),
    extras: loan.extras.map((e) => ({ ...e })),
  };
}

const byMonth = <T extends { month: string }>(rows: T[]) => [...rows].sort((a, b) => a.month.localeCompare(b.month));

/** Turns the form into a request, or names the fields that still need an answer. */
export function buildLoan(d: LoanDraft, fallbackName: string): { input: LoanInput | null; missing: LoanField[] } {
  const missing: LoanField[] = [];
  const bp = parsePercent(d.percent);
  const years = d.years.trim() ? parseWhole(d.years) : 0;
  const extraMonths = d.months.trim() ? parseWhole(d.months) : 0;
  const term = years === null || extraMonths === null ? 0 : years * 12 + extraMonths;
  const firstMonth = d.start.slice(0, 7);

  if (!d.principal) missing.push("principal");
  if (bp === null) missing.push("percent");
  if (d.method === "fixed" ? !d.payment : term < 1 || term > 1200) missing.push(d.method === "fixed" ? "payment" : "term");
  if (!goodYear(d.start)) missing.push("start");
  const changes = byMonth(d.rates).map((r) => ({ from: r.month, bp: parsePercent(r.percent) }));
  if (changes.some((r, i) => r.bp === null || r.from <= firstMonth || r.from === changes[i - 1]?.from)) missing.push("rates");
  if (d.extras.some((e) => !e.amount || e.month < firstMonth)) missing.push("extras");
  if (missing.length) return { input: null, missing };

  return {
    missing,
    input: {
      name: d.name.trim() || fallbackName,
      service: d.service,
      principal: d.principal!,
      start: d.start,
      method: d.method,
      months: d.method === "fixed" ? null : term,
      payment: d.method === "fixed" ? d.payment : null,
      rates: [{ from: firstMonth, bp: bp! }, ...changes.map((r) => ({ from: r.from, bp: r.bp! }))],
      extras: byMonth(d.extras).map((e) => ({ month: e.month, amount: e.amount! })),
    },
  };
}

const TERMS: (keyof LoanInput)[] = ["method", "months", "payment"]; // these only make sense together

/** The part of the form that differs from the loan it was opened with, so that nothing another device added is lost. */
export function loanChanges(edit: Loan, input: LoanInput): Partial<LoanInput> {
  const old = buildLoan(draftFromLoan(edit, ""), edit.name).input;
  const differs = (field: keyof LoanInput) => JSON.stringify(input[field]) !== JSON.stringify(old?.[field]);
  const fields = (Object.keys(input) as (keyof LoanInput)[]).filter((field) =>
    differs(field) || (TERMS.includes(field) && TERMS.some(differs)) || (field === "start" && differs("rates")));
  return Object.fromEntries(fields.map((field) => [field, input[field]]));
}

export interface FirstMonth { payment: number; interest: number; principal: number; shrink: number }

/** What the first bill looks like. The full plan comes from the server; this only explains month one. */
export function firstMonth(loan: LoanInput): FirstMonth {
  const rate = loan.rates[0].bp / 120_000;
  const interest = Math.round(loan.principal * rate);
  if (loan.method === "straight") {
    const principal = Math.round(loan.principal / loan.months!);
    return { payment: principal + interest, interest, principal, shrink: Math.round(principal * rate) };
  }
  const total = loan.method === "fixed"
    ? loan.payment!
    : Math.round(rate === 0 ? loan.principal / loan.months! : (loan.principal * rate) / (1 - (1 + rate) ** -loan.months!));
  const payment = Math.min(total, loan.principal + interest);
  return { payment, interest, principal: payment - interest, shrink: 0 };
}

/** The normal payment of a month apart from the extra money that was paid in it. */
export function withoutExtra(row: LoanRow, extras: LoanInput["extras"]) {
  const planned = extras.filter((e) => e.month === row.month).reduce((sum, e) => sum + e.amount, 0);
  const extra = Math.min(planned, row.principal);
  return { payment: row.payment - extra, interest: row.interest, principal: row.principal - extra, extra };
}

export type BillId =
  | "rent" | "avgift" | "electricity" | "water" | "heating" | "insurance"
  | "phone" | "internet" | "transport" | "childcare" | "savings" | "otherBill";

export const BILLS: { id: BillId; category: Category }[] = [
  { id: "rent", category: "home" },
  { id: "avgift", category: "home" },
  { id: "electricity", category: "electricity" },
  { id: "water", category: "water" },
  { id: "heating", category: "heating" },
  { id: "insurance", category: "insurance" },
  { id: "phone", category: "phone" },
  { id: "internet", category: "phone" },
  { id: "transport", category: "transport" },
  { id: "childcare", category: "family" },
  { id: "savings", category: "savings" },
  { id: "otherBill", category: "other" },
];

export const BUY_CATEGORIES: Category[] = [
  "food", "fun", "transport", "home", "health", "family", "phone", "other",
];

/** What a purchase from this company is. Null when it may be anything: lenders and subscriptions sell nothing by themselves. */
export const buyCategory = (company: Category | undefined): Category | null =>
  company && company !== "loans" && company !== "subscriptions" ? company : null;

const AGAIN = 6;

/** What makes two purchases the same thing: the company, or else the name. */
export const sameThing = ({ service, name }: Pick<Purchase, "service" | "name">) => service ?? name.trim().toLowerCase();

/** What is bought most often since a day, most frequent first, then newest. Each is the newest purchase of its kind. */
export function oftenBought(purchases: Purchase[], since: string): Purchase[] {
  const groups = new Map<string, { newest: Purchase; count: number }>();
  for (const purchase of purchases) {
    if (purchase.date < since) continue;
    const { newest = purchase, count = 0 } = groups.get(sameThing(purchase)) ?? {};
    groups.set(sameThing(purchase), { newest: purchase.date >= newest.date ? purchase : newest, count: count + 1 });
  }
  return [...groups.values()]
    .sort((a, b) => b.count - a.count || b.newest.date.localeCompare(a.newest.date))
    .slice(0, AGAIN).map(({ newest }) => newest);
}

/** The amount after a tap on "Buy again": one typed by hand stays, one from another tap does not. */
export const againAmount = (byHand: number | null, purchase: Purchase) => byHand ?? purchase.amount;
