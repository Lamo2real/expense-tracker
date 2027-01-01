import { expect, test } from "vitest";
import type { Category, MonthTotal, Purchase, Recurring } from "../../lib/types";
import { usualFor, bars, change, joinYears, normalMonth, periodTotal, priceRises, ranked, yearlySubscriptions } from "./logic";

const buy = (date: string, amount: number, category: Category = "food"): Purchase =>
  ({ id: date + amount, name: "x", category, service: null, date, amount });
const purchases = [buy("2026-02-05", 100), buy("2026-02-20", 400), buy("2026-03-04", 50), buy("2026-03-05", 30, "home")];

// Rent of 1000 from February. January is empty, March is now, the rest is planned.
const months: MonthTotal[] = Array.from({ length: 12 }, (_, i) => {
  const month = `2026-${String(i + 1).padStart(2, "0")}`;
  const mine = purchases.filter((p) => p.date.startsWith(month));
  const fixed = i > 0 ? 1000 : 0;
  const by_category: MonthTotal["by_category"] = fixed ? { home: fixed } : {};
  for (const p of mine) by_category[p.category] = (by_category[p.category] ?? 0) + p.amount;
  return { month, fixed, total: fixed + mine.reduce((s, p) => s + p.amount, 0), by_category };
});
const data = { purchases, overview: { year: 2026, current_month: "2026-03", months } };
const all = { category: null, kind: "all" } as const;

test("planned months stay out of the year so far and the normal month", () => {
  const year = bars(data, all);
  expect(periodTotal(year, null, "2026-03")).toEqual({ fixed: 2000, purchases: 580, extra: 0, total: 2580 });
  expect(year.filter((b) => b.planned)).toHaveLength(9);
  expect(normalMonth(data, year)).toEqual({ amount: 1500, count: 1 }); // January had no costs
});

test("a normal month is unknown until a month is finished", () => {
  const started = { ...data, overview: { ...data.overview, current_month: "2026-02" } };
  expect(normalMonth(started, bars(started, all))).toBeNull();
});

test("filters split a category into fixed costs and purchases", () => {
  const march = (kind: "all" | "fixed" | "purchases") => bars(data, { category: "home", kind })[2]!.total;
  expect([march("all"), march("fixed"), march("purchases")]).toEqual([1030, 1000, 30]);
  expect(ranked(data, "purchases", "2026-03")).toEqual([{ category: "food", amount: 50 }, { category: "home", amount: 30 }]);
});

test("this month is compared up to the same day, finished months in full", () => {
  expect(change(data, all, "2026-03", 10)).toBe(-20); // 1080 against 1100, not 1500
  expect(change(data, all, "2026-02", 10)).toBeNull(); // nothing in January
  expect(change(data, all, "2026-04", 10)).toBeNull();
});

test("a purchase dated later this month counts, as in the total above", () => {
  const later = { ...data, purchases: [...purchases, buy("2026-03-30", 7)] };
  expect(change(later, all, "2026-03", 10)).toBe(-13);
});

test("an extra loan repayment is part of the month, but not fixed and not normal", () => {
  const paid = months.map((m) => (m.month === "2026-02"
    ? { ...m, total: m.total + 9000, fixed: m.fixed + 9000, extra: 8000, by_category: { ...m.by_category, loans: 9000 } } : m));
  const year = { ...data, overview: { ...data.overview, months: paid } };
  expect(bars(year, all)[1]).toMatchObject({ fixed: 2000, purchases: 500, extra: 8000, total: 10500 });
  expect(bars(year, { category: "loans", kind: "fixed" })[1]).toMatchObject({ extra: 0, total: 1000 });
  expect(bars(year, { category: "home", kind: "all" })[1]!.total).toBe(1000);
  expect(normalMonth(year, bars(year, all))).toEqual({ amount: 2500, count: 1 });
  expect(ranked(year, "all", "2026-02")[0]).toEqual({ category: "loans", amount: 9000 });
});

test("January looks back at the year before", () => {
  const january = {
    purchases: [buy("2027-01-02", 60)],
    overview: { year: 2027, current_month: "2027-01", months: [{ month: "2027-01", fixed: 1000, total: 1060, by_category: { home: 1000, food: 60 } }] },
  };
  const both = joinYears(data, january);
  expect(normalMonth(both, bars(both, all))).toEqual({ amount: Math.round((11000 + 580) / 11), count: 11 });
  expect(change(both, all, "2027-01", 5)).toBe(60);
  expect(change(january, all, "2027-01", 5)).toBeNull();
});

test("subscriptions per year and price rises use prices that have started", () => {
  const item: Recurring = {
    id: "a", name: "TV", category: "subscriptions", service: null, every: 3, start: "2025-01-01", end: null,
    pauses: [],
    prices: [{ from: "2025-01", amount: 100, every: 3 }, { from: "2026-02", amount: 120, every: 3 }, { from: "2026-09", amount: 500, every: 3 }],
  };
  expect(yearlySubscriptions([item, { ...item, end: "2026-01" }], "2026-03")).toEqual([{ item, amount: 480 }]);
  expect(priceRises([item], "2026-03")).toEqual([{ item, before: 100, after: 120, from: "2026-02" }]);
  const yearly: Recurring = { ...item, prices: [{ from: "2025-01", amount: 100, every: 1 }, { from: "2026-02", amount: 1000, every: 12 }] };
  expect(priceRises([yearly], "2026-03")).toEqual([]); // paid once a year now, which is not a rise
});

test("a month is compared with the other months, never with itself", () => {
  const month = (ym: string, food: number) => ({ month: ym, total: food, fixed: 0, by_category: { food } });
  const overview = { year: 2026, current_month: "2026-12", months: [month("2026-10", 300000), month("2026-11", 900000), month("2026-12", 0)] };
  const purchases = [["2026-10-02", 300000], ["2026-11-02", 900000]].map(([date, amount], i) =>
    ({ id: String(i), name: "ICA", category: "food", service: null, date, amount })) as never[];
  expect(usualFor({ overview, purchases }, ["food"], "all", "2026-11")?.get("food")).toBe(300000);
  expect(usualFor({ overview, purchases }, ["food"], "all", "2026-12")?.get("food")).toBe(600000);
  const first = { ...overview, months: overview.months.slice(1) };
  expect(usualFor({ overview: first, purchases }, ["food"], "all", "2026-11")).toBeNull();
});
