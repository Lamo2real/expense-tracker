import { describe, expect, it } from "vitest";
import type { Every, Loan, LoanRow, Recurring } from "../../lib/types";
import { comingUp, companiesFor, dueIn, firstOf, interestAhead, isOver, matches, monthlyShare, needsLastYear, nextPayment, nextPaymentFrom, priceAt, priceMonth, scheduleByYear, type FixedCost } from "./logic";

const bill = ({ prices = [{ from: "2026-01", amount: 12900 }], ...over }: Partial<Omit<Recurring, "prices">> & { prices?: { from: string; amount: number; every?: Every }[] } = {}): Recurring => {
  const start = over.start ?? "2026-01-31";
  const every = over.every ?? 1;
  return {
    id: "1", name: "Netflix", category: "subscriptions", service: "netflix", every, start, end: null, pauses: [], ...over,
    prices: prices.map((p, i) => ({ every, ...p, from: i === 0 ? start.slice(0, 7) : p.from })),
  };
};
const cost = (over: Parameters<typeof bill>[0]): FixedCost => ({ kind: "bill", item: bill(over) });

describe("costs logic", () => {
  it("splits a yearly bill over twelve months and uses the price of that month", () => {
    const prices = [{ from: "2026-01", amount: 120000 }, { from: "2026-06", amount: 240000 }];
    expect(monthlyShare(cost({ every: 12, prices }), "2026-05")).toBe(10000);
    expect(monthlyShare(cost({ every: 12, prices }), "2026-06")).toBe(20000);
  });

  it("uses the first price before the start", () => {
    const r = bill({ prices: [{ from: "2026-01", amount: 100 }, { from: "2026-06", amount: 200 }] });
    expect(["2025-12", "2026-05", "2026-06"].map((month) => priceAt(r, month))).toEqual([100, 100, 200]);
  });

  it("shows an ended cost with the price it had in its last month", () => {
    const month = (end: string | null) => priceMonth(bill({ end }), "2026-12");
    expect([null, "2026-10", "2026-12", "2027-02"].map(month)).toEqual(["2026-12", "2026-10", "2026-12", "2026-12"]);
  });

  it("counts the last month, then nothing", () => {
    const stopped = cost({ end: "2026-05" });
    expect(isOver(stopped, "2026-05")).toBe(false);
    expect(monthlyShare(stopped, "2026-05")).toBe(12900);
    expect(monthlyShare(stopped, "2026-06")).toBe(0);
  });

  it("finds the next payment, also in short months and after a stop", () => {
    expect(nextPayment(bill(), "2026-02")).toBe("2026-02-28");
    expect(nextPayment(bill({ every: 12 }), "2026-03")).toBe("2027-01-31");
    expect(nextPayment(bill({ every: 3, end: "2026-05" }), "2026-05")).toBeNull();
    expect(nextPayment(bill({ start: "2027-03-01" }), "2026-03")).toBe("2027-03-01");
  });

  it("skips a payment that has already been made", () => {
    const rent = bill({ start: "2026-01-01" });
    expect(nextPaymentFrom(rent, "2026-12-24")).toBe("2027-01-01");
    expect(nextPaymentFrom(rent, "2026-12-01")).toBe("2026-12-01");
    expect(nextPaymentFrom(bill({ start: "2025-12-05", every: 12 }), "2026-12-24")).toBe("2027-12-05");
    expect(nextPaymentFrom(bill({ start: "2026-01-01", end: "2026-12" }), "2026-12-24")).toBeNull();
  });

  it("follows a new interval and skips the months of a pause", () => {
    const changed = bill({ start: "2026-01-10", prices: [{ from: "", amount: 100 }, { from: "2026-05", amount: 100, every: 3 }, { from: "2026-07", amount: 120, every: 3 }] });
    expect(nextPayment(changed, "2026-06")).toBe("2026-08-10");
    expect(nextPayment(bill({ pauses: [{ from: "2026-03", to: "2026-05" }] }), "2026-03")).toBe("2026-06-30");
  });

  it("starts the count again after a pause that missed a payment", () => {
    const yearly = (over: Parameters<typeof bill>[0]) => {
      const c = cost({ start: "2025-01-10", every: 12, ...over });
      return Array.from({ length: 36 }, (_, i) => `${2025 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`)
        .filter((month) => dueIn(c, month));
    };
    const missed = { from: "2025-12", to: "2026-01" };
    expect(yearly({ pauses: [missed] })).toEqual(["2025-01", "2026-02", "2027-02"]);
    expect(yearly({ pauses: [{ from: "2025-03", to: "2025-06" }] })).toEqual(["2025-01", "2026-01", "2027-01"]);
    expect(yearly({ pauses: [missed, { from: "2027-02", to: "2027-04" }] })).toEqual(["2025-01", "2026-02", "2027-05"]);
    const prices = [{ from: "", amount: 100 }, { from: "2026-04", amount: 100, every: 3 as const }];
    expect(yearly({ pauses: [missed], prices, end: "2026-12" })).toEqual(["2025-01", "2026-02", "2026-04", "2026-07", "2026-10"]);
  });

  it("shows what is paid in the next 30 days, each cost once", () => {
    const row = (month: string): LoanRow => ({ month, payment: 5000, interest: 0, principal: 5000, balance: 0 });
    const loan = (id: string, summary: Partial<Loan["summary"]>) => ({ id, name: id, start: "2026-01-03", summary }) as Loan;
    const coming = (from: string, to: string, recurring: Recurring[], loans: Loan[] = []) =>
      comingUp({ recurring, loans }, from, to).map((p) => [p.cost.item.name, p.date, p.amount]);

    const rent = bill({ id: "1", name: "Rent", start: "2026-01-01", prices: [{ from: "", amount: 100 }, { from: "2027-01", amount: 200 }] });
    const spotify = bill({ id: "2", name: "Spotify", start: "2026-01-28" });
    const insurance = bill({ id: "3", name: "Insurance", start: "2026-02-03", every: 12 }); // 40 days away
    const loans = [
      loan("Car", { this_month: row("2026-12"), next_month: row("2027-01") }),
      loan("Paid off", { this_month: row("2026-12"), next_month: null }),
      loan("Old copy", { this_month: row("2026-12") }),
    ];
    expect(coming("2026-12-25", "2027-01-24", [spotify, rent, insurance], loans)).toEqual([
      ["Spotify", "2026-12-28", 12900], ["Rent", "2027-01-01", 200], ["Car", "2027-01-03", 5000],
    ]);
    expect(coming("2027-02-01", "2027-03-03", [rent])).toEqual([["Rent", "2027-02-01", 200]]);
    expect(coming("2026-12-03", "2027-01-02", [], loans).map(([, date]) => date)).toEqual(["2026-12-03", "2026-12-03", "2026-12-03"]);
  });

  it("counts a yearly bill in full in the month it is due", () => {
    const yearly = cost({ start: "2026-03-01", every: 12 });
    expect(["2026-12", "2027-03"].map((month) => dueIn(yearly, month))).toEqual([0, 12900]);
  });

  it("keeps an extra loan repayment out of the normal month, but not out of what is paid", () => {
    const this_month: LoanRow = { month: "2026-12", payment: 109_792_00, interest: 5_625_00, principal: 104_167_00, balance: 0 };
    const summary = { this_month, payoff_month: "2040-01" };
    const loan = { kind: "loan", item: { start: "2026-01-25", extras: [{ month: "2026-12", amount: 100_000_00 }], summary } } as FixedCost;
    expect([monthlyShare(loan, "2026-12"), dueIn(loan, "2026-12")]).toEqual([9_792_00, 109_792_00]);
  });

  it("finds by the first letters, without accents", () => {
    expect(matches("NE", "Netflix")).toBe(true);
    expect(matches("ne", "Telefon Vinet")).toBe(false);
    expect(matches("forsak", "Hemförsäkring")).toBe(true);
    expect(matches("", "Hyra")).toBe(true);
  });

  it("finds companies by what they are, but not by a few letters that happen to fit", async () => {
    const [mat, food, music, clothes, mistyped] = await Promise.all(["mat", "food", "musik", "kläder", "netflx"].map(companiesFor));
    expect([mat, food].map((ids) => [ids!.has("maxburgers"), ids!.has("hm"), ids!.has("ikea")])).toEqual([[true, false, false], [true, false, false]]);
    expect([music!.has("spotify"), clothes!.has("kappahl"), mistyped!.has("netflix")]).toEqual([true, true, true]);
  }, 30_000);

  it("compares interest between equal periods, also for a loan that began this year", () => {
    const rows = Array.from({ length: 24 }, (_, i): LoanRow => ({
      month: `${2026 + Math.floor((11 + i) / 12)}-${String(((11 + i) % 12) + 1).padStart(2, "0")}`,
      payment: 0, interest: 3500 - i * 10, principal: 0, balance: 0,
    }));
    const loan = (start: string) => ({ start, summary: { this_year_interest: 3500, next_year_interest: 40000 } }) as Loan;
    expect(interestAhead(loan("2026-12-25"), rows, "2026-12")).toEqual({ by: "month", from: ["2026-12", 3500], to: ["2027-12", 3380] });
    expect(interestAhead(loan("2026-12-25"), rows.slice(0, 12), "2026-12")).toBeNull();
    expect(interestAhead(loan("2026-01-25"), [], "2026-12")).toEqual({ by: "year", from: ["2026", 3500], to: ["2027", 40000] });
  });

  it("cuts a long list without changing what a month cost", () => {
    const groups = [{ key: "b", total: 3, items: [1, 1, 1] }, { key: "a", total: 2, items: [1, 1] }];
    expect(firstOf(groups, 4)).toEqual([groups[0], { key: "a", total: 2, items: [1] }]);
    expect(firstOf(groups, 3)).toEqual([groups[0]]);
    expect(firstOf(groups, 9)).toEqual(groups);
  });

  it("sums a loan schedule per year", () => {
    const years = scheduleByYear([
      { month: "2026-12", payment: 110, interest: 10, principal: 100, balance: 200 },
      { month: "2027-01", payment: 108, interest: 8, principal: 100, balance: 100 },
      { month: "2027-02", payment: 104, interest: 4, principal: 100, balance: 0 },
    ]);
    expect(years.map((y) => [y.year, y.interest, y.principal, y.balance])).toEqual([
      ["2026", 10, 100, 200], ["2027", 12, 200, 0],
    ]);
  });
});

describe("needsLastYear", () => {
  it("is so until this year has as many purchases as Home shows", () => {
    const bought = (count: number) => Array.from({ length: count }, (_, i) => (
      { id: String(i), name: "ICA", category: "food" as const, service: null, date: "2027-01-01", amount: 100 }));
    expect([0, 1, 4, 5, 6].map((count) => needsLastYear(bought(count)))).toEqual([true, true, true, false, false]);
  });
});
