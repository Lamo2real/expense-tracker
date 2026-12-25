import { describe, expect, it } from "vitest";
import { setLang } from "../../lib/i18n";
import type { Loan, Purchase, Recurring } from "../../lib/types";
import { againAmount, buildLoan, changesFrom, draftFromLoan, buyCategory, firstMonth, goodYear, labelChanges, loanChanges, oftenBought, parsePercent, startLimit, withoutExtra } from "./logic";

const draft = { ...draftFromLoan(undefined, "2026-03-15"), principal: 120_000_00, percent: "6", years: "10" };

describe("add sheet logic", () => {
  it("reads percent the way people type it", () => {
    expect(parsePercent("3,45")).toBe(345);
    expect(parsePercent(" 3.45 % ")).toBe(345);
    expect(parsePercent("0")).toBe(0);
    for (const bad of ["", ".", "abc", "-2", "101"]) expect(parsePercent(bad)).toBeNull();
  });

  it("builds a loan request and sorts rate changes", () => {
    const { input } = buildLoan({
      ...draft, months: "6",
      rates: [{ month: "2028-01", percent: "4" }, { month: "2027-01", percent: "5" }],
    }, "Loan");
    expect(input).toMatchObject({
      name: "Loan", months: 126, payment: null,
      rates: [{ from: "2026-03", bp: 600 }, { from: "2027-01", bp: 500 }, { from: "2028-01", bp: 400 }],
    });
  });

  it("names what is missing instead of sending a broken loan", () => {
    expect(buildLoan({ ...draft, principal: null, years: "" }, "Loan")).toEqual({ input: null, missing: ["principal", "term"] });
    expect(buildLoan({ ...draft, method: "fixed" }, "Loan").missing).toEqual(["payment"]);
    expect(buildLoan({ ...draft, rates: [{ month: "2026-03", percent: "5" }] }, "Loan").missing).toEqual(["rates"]);
  });

  it("wants the whole year", () => {
    expect(["2026-12-24", "1950-01-01", "2100-12-31"].every(goodYear)).toBe(true);
    expect(["", "0026-12-24", "1949-12-31", "2612-02-04", "12026-12-24"].some(goodYear)).toBe(false);
    expect(buildLoan({ ...draft, start: "0026-12-24" }, "Loan").missing).toEqual(["start"]);
  });

  it("sends only what changed in a loan", () => {
    const loan = {
      ...buildLoan({ ...draft, extras: [{ month: "2026-05", amount: 5 }], rates: [{ month: "2027-01", percent: "5" }] }, "Loan").input!, id: "a",
    } as Loan;
    const open = draftFromLoan(loan, "");
    const changes = (change: object) => loanChanges(loan, buildLoan({ ...open, ...change }, "Loan").input!);
    expect(changes({})).toEqual({});
    expect(changes({ name: "House" })).toEqual({ name: "House" });
    expect(changes({ method: "fixed", payment: 2_000_00 })).toEqual({ method: "fixed", months: null, payment: 2_000_00 });
    expect(changes({ start: "2026-03-20" })).toEqual({ start: "2026-03-20" });
    expect(changes({ start: "2026-02-15" })).toEqual({ start: "2026-02-15", rates: [{ from: "2026-02", bp: 600 }, { from: "2027-01", bp: 500 }] });
    expect(changes({ rates: [] })).toEqual({ start: "2026-03-15", rates: [{ from: "2026-03", bp: 600 }] });
  });

  it("offers what is bought most often, then newest, once each", () => {
    const bought = (date: string, name: string, service: string | null = null, amount = 1) => ({ date, name, service, amount }) as Purchase;
    const all = [
      bought("2026-01-01", "Old"), bought("2026-01-01", "Old"), bought("2026-01-01", "Old"),
      bought("2026-05-03", "ICA Maxi", "ica", 412), bought("2026-05-01", "ICA", "ica", 90),
      bought("2026-05-04", "Coffee"), bought("2026-05-05", "coffee"), bought("2026-05-02", "SL", "sl"), bought("2026-05-06", "Book"),
    ];
    const often = oftenBought(all, "2026-04-01");
    expect(often.map((p) => p.name)).toEqual(["coffee", "ICA Maxi", "Book", "SL"]);
    expect(often[1]!.amount).toBe(412);
    expect(oftenBought([], "2026-04-01")).toEqual([]);
    expect(oftenBought(Array.from({ length: 9 }, (_, i) => bought("2026-05-01", `Thing ${i}`)), "2026-04-01")).toHaveLength(6);
  });

  it("keeps an amount typed by hand, but not one from another tap", () => {
    const [ica, sl] = [{ amount: 412_00 }, { amount: 43_00 }] as [Purchase, Purchase];
    expect([ica, sl].map((p) => againAmount(null, p))).toEqual([412_00, 43_00]);
    expect(againAmount(99_00, sl)).toBe(99_00);
  });

  it("writes the interest as the language does", () => {
    const loan = { rates: [{ from: "2026-01", bp: 385 }, { from: "2027-01", bp: 400 }], extras: [], months: 12, start: "2026-01-25" } as unknown as Loan;
    setLang("en");
    expect(draftFromLoan(loan, "")).toMatchObject({ percent: "3.85", rates: [{ month: "2027-01", percent: "4" }] });
    setLang("sv");
    expect(draftFromLoan(loan, "").percent).toBe("3,85");
  });

  it("knows how late a first payment may move", () => {
    const cost = { prices: [{ from: "2026-01" }], pauses: [], end: null } as unknown as Recurring;
    expect(startLimit(cost)).toBeNull();
    expect(startLimit({ ...cost, end: "2026-12" })).toBe("2027-01");
    expect(startLimit({ ...cost, end: "2026-12", pauses: [{ from: "2026-05", to: "2026-06" }] })).toBe("2026-05");
    expect(startLimit({ ...cost, prices: [...cost.prices, { from: "2026-03", amount: 1, every: 1 }] })).toBe("2026-03");
  });

  it("counts a new price from this month, also when a first payment in the future is moved back", () => {
    expect(changesFrom(null, "2026-12-25", "2027-12")).toBe("2027-12");
    expect(changesFrom(null, "2026-12-25", "2026-12")).toBe("2026-12");
    expect(changesFrom("2026-06", "2026-12-25", "2026-01")).toBe("2026-06");
    expect(changesFrom("2026-06", "2026-12-25", "2026-09")).toBe("2026-09");
  });

  it("sends the name, logo and category of a cost only when they changed", () => {
    const telia = { name: "Telia", service: "telia", category: "phone" } as const;
    expect(labelChanges(telia, telia)).toEqual({});
    expect(labelChanges(telia, { ...telia, category: "fun" })).toEqual({ category: "fun" });
    expect(labelChanges(telia, { ...telia, name: "Telia mamma" })).toEqual({ name: "Telia mamma", service: "telia" });
    expect(labelChanges(telia, { ...telia, service: null })).toEqual({ name: "Telia", service: null });
  });

  it("shows the normal payment and the extra apart", () => {
    const row = { month: "2026-03", payment: 108_980_90, interest: 5_833_33, principal: 103_147_57, balance: 0 };
    const extras = [{ month: "2026-03", amount: 100_000_00 }, { month: "2026-04", amount: 5_00 }];
    expect(withoutExtra(row, extras)).toEqual({ payment: 8_980_90, interest: 5_833_33, principal: 3_147_57, extra: 100_000_00 });
    expect(withoutExtra({ ...row, month: "2026-05" }, extras)).toMatchObject({ payment: 108_980_90, extra: 0 });
  });

  it("lets the company say what was bought, unless it sells no things", () => {
    expect((["food", "electricity", "loans", "subscriptions", undefined] as const).map(buyCategory)).toEqual(["food", "electricity", null, null, null]);
  });

  it("explains the first payment of each method", () => {
    const first = (extra: object) => firstMonth(buildLoan({ ...draft, ...extra }, "Loan").input!);
    expect(first({})).toEqual({ payment: 1_600_00, interest: 600_00, principal: 1_000_00, shrink: 5_00 });
    expect(first({ method: "annuity" }).payment).toBe(1_332_25);
    expect(first({ method: "annuity", percent: "0" }).payment).toBe(1_000_00);
    expect(first({ method: "fixed", payment: 2_000_00 }).principal).toBe(1_400_00);
  });
});
