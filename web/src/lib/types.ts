/** Shapes shared with backend/. Money is integer öre (minor units). Months are "YYYY-MM", dates "YYYY-MM-DD". */
export type Lang = "sv" | "en";
export type Category =
  | "home" | "electricity" | "water" | "heating" | "loans" | "subscriptions"
  | "food" | "transport" | "insurance" | "phone" | "health" | "family"
  | "fun" | "savings" | "other";

export interface Me {
  id: string; email: string; name: string; role: "owner" | "user"; lang: Lang;
  income: number | null; // per month, optional
  onboarded: boolean; has_passkey: boolean;
  counted: boolean; // false: left out of the owner's statistics
  summary: boolean; // false: no email on the 1st
}

export type Every = 1 | 2 | 3 | 6 | 12;

/** A cost that comes back: rent, avgift, Netflix. A price change adds an entry, so history stays true. */
export interface Recurring {
  id: string; name: string; category: Category;
  service: string | null; // id from data/services
  every: Every; // months between payments, right now
  start: string; // date of first payment
  end: string | null; // last active month, null = ongoing
  prices: { from: string; amount: number; every: Every }[]; // sorted, first.from = start month
  pauses: { from: string; to: string }[]; // months between a stop and a new start, nothing is paid
}
export type RecurringInput = Pick<Recurring, "name" | "category" | "service" | "every" | "start"> & { amount: number };

export type LoanMethod = "straight" | "annuity" | "fixed";
/** straight: same amortisation monthly. annuity: same total monthly over `months`. fixed: user-set total monthly. */
export interface LoanInput {
  name: string; service: string | null; // lender, id from data/services
  principal: number; start: string; // date of first payment
  method: LoanMethod;
  months: number | null; // straight and annuity
  payment: number | null; // fixed
  rates: { from: string; bp: number }[]; // basis points, 2.5 % = 250. sorted
  extras: { month: string; amount: number }[]; // extra repayments
}
export interface Loan extends LoanInput { id: string; summary: LoanSummary }
export interface LoanRow { month: string; payment: number; interest: number; principal: number; balance: number }
export interface LoanSummary {
  balance: number; paid_off: number; this_month: LoanRow | null;
  next_month?: LoanRow | null; // missing in a copy saved by an older version
  total_interest: number; payoff_month: string; next_year_interest: number; this_year_interest: number;
}

/** A one-off purchase. */
export interface Purchase { id: string; name: string; category: Category; service: string | null; date: string; amount: number }
export type PurchaseInput = Omit<Purchase, "id">;

export type Budgets = Partial<Record<Category, number>>; // monthly limit

export interface MonthTotal {
  month: string; total: number; fixed: number;
  extra?: number; // the part of fixed that is extra loan repayments
  by_category: Partial<Record<Category, number>>;
}
export interface Overview {
  year: number; current_month: string; // months: Jan..Dec of the year; future months hold planned fixed costs
  months: MonthTotal[];
}
/**
 * A payment that the person has not added yet. "tap": sent by the phone, title is the shop, text the amount. "bank": a
 * notification. "account": from the bank itself, written like "tap".
 */
export interface Waiting {
  id: string; from: "tap" | "bank" | "account"; title: string; text: string; date: string;
  at: number; // seconds since 1970
  category?: Category; // what the bank says it was, for shops that Kolla does not know
}
/** `until`: when the approval ends, in seconds since 1970, or 0 when the bank has ended it. */
export interface LinkedBank { id: string; bank: string; until: number }
/** GET /api/state: everything the app needs, in one call. */
export interface State {
  me: Me; recurring: Recurring[]; loans: Loan[]; purchases: Purchase[]; // purchases of the year
  budgets: Budgets; overview: Overview;
  // Both are missing in a copy saved by an older version.
  waiting?: Waiting[]; // newest first
  phone?: "off" | "new" | "on"; // the phone's key: none, never used, used
  banks?: LinkedBank[]; // missing for those who cannot connect a bank
}

/** Owner only. Never contains any financial field. */
export interface Person {
  id: string; email: string; name: string; role: "owner" | "user";
  status: "invited" | "active" | "disabled"; created: string; invite_expires: string | null; // created is a date, without a time
}

/** Owner only. Never a person, never money. `low` to `high` of `of` people. */
export interface Band { low: number; high: number; of: number }
export type Level = "none" | "some" | "many";
export type DesktopSystem = "mac" | "windows" | "linux";
export interface OwnerMonth {
  month: string; joined: number; closed: number;
  /** few: under 20 people. later: the month is not over. partial: counting began during it. */
  returning: Band | "few" | "later" | "partial";
}
/** GET /api/owner/stats */
export interface OwnerStats {
  since: string; // the date counting began
  people: number; waiting: number; paused: number;
  months: OwnerMonth[]; // oldest first, from the month of `since`, at most 24; the last is this month
  started: (Band & { from: string; to: string }) | null; // the newest full group; from and to are months
  downloads: Record<DesktopSystem, number | null>; // null: fewer than 10
  health: { errors: Level; mail: Level }; // this month
}

export interface ApiError { error: string } // stable machine code
