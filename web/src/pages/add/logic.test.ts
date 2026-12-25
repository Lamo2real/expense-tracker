import { describe, expect, it } from "vitest";
import { setLang } from "../../lib/i18n";
import type { Loan, Recurring } from "../../lib/types";
import { buildLoan, draftFromLoan, buyCategory, firstMonth, parsePercent, startLimit, withoutExtra } from "./logic";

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
