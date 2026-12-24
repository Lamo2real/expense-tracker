import { describe, expect, it } from "vitest";
import { buildLoan, draftFromLoan, firstMonth, parsePercent } from "./logic";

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

  it("explains the first payment of each method", () => {
    const first = (extra: object) => firstMonth(buildLoan({ ...draft, ...extra }, "Loan").input!);
    expect(first({})).toEqual({ payment: 1_600_00, interest: 600_00, principal: 1_000_00, shrink: 5_00 });
    expect(first({ method: "annuity" }).payment).toBe(1_332_25);
    expect(first({ method: "annuity", percent: "0" }).payment).toBe(1_000_00);
    expect(first({ method: "fixed", payment: 2_000_00 }).principal).toBe(1_400_00);
  });
});
