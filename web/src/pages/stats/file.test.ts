import { beforeEach, expect, test } from "vitest";
import { lang } from "../../lib/i18n";
import type { Loan, LoanRow, MonthTotal, Purchase, Recurring } from "../../lib/types";
import { yearFile } from "./file";
import { bars, inCategory, periodTotal } from "./logic";

const buy = (date: string, amount: number, name = "Mat"): Purchase => ({ id: date + amount, name, category: "food", service: null, date, amount });
// 100 a month from January, 120 from April. Nothing in February.
const box: Recurring = {
  id: "box", name: "Matkasse", category: "food", service: null, every: 1, start: "2026-01-31", end: null,
  prices: [{ from: "2026-01", amount: 10000, every: 1 }, { from: "2026-04", amount: 12000, every: 1 }],
  pauses: [{ from: "2026-02", to: "2026-02" }],
};
// Every third month from December, and stopped in May: only March is left of this year.
const ended: Recurring = {
  id: "ended", name: "Frukt", category: "food", service: null, every: 3, start: "2025-12-20", end: "2026-05",
  prices: [{ from: "2025-12", amount: 900, every: 3 }], pauses: [],
};
const purchases = [buy("2026-03-02", 5050), buy("2026-05-30", 700), buy("2026-07-01", 9)]; // now is May, and July is planned
const loan = { id: "l", name: "Bil", start: "2025-12-15" } as Loan;
const rows = ["2025-12", "2026-01", "2026-05", "2026-06"].map((month) => ({ month, payment: 200000 }) as LoanRow);

// As the backend adds it up.
const fixed: Record<number, number> = { 1: 10000, 3: 10900, 4: 12000, 5: 12000, 6: 12000, 7: 12000, 8: 12000, 9: 12000, 10: 12000, 11: 12000, 12: 12000 };
const months: MonthTotal[] = Array.from({ length: 12 }, (_, i) => {
  const month = `2026-${String(i + 1).padStart(2, "0")}`;
  const bought = purchases.filter((p) => p.date.startsWith(month)).reduce((sum, p) => sum + p.amount, 0);
  const loans = rows.find((r) => r.month === month)?.payment ?? 0;
  const food = (fixed[i + 1] ?? 0) + bought;
  return { month, fixed: food - bought + loans, total: food + loans, by_category: { food, loans } };
});
const data = { overview: { year: 2026, current_month: "2026-05", months }, purchases, recurring: [box, ended] };

beforeEach(() => { lang.value = "sv"; });

test("the costs behind a category add up to its amount, for a month and for the year", () => {
  for (const kind of ["all", "fixed", "purchases"] as const) {
    const filter = { category: "food", kind } as const;
    for (const month of [null, ...months.map((m) => m.month)]) {
      const sum = inCategory(data, filter, month).reduce((total, row) => total + row.amount, 0);
      expect(sum, `${kind} ${month}`).toBe(periodTotal(bars(data, filter), month, "2026-05").total);
    }
  }
  expect(inCategory(data, { category: "food", kind: "all" }, null).map((r) => [r.cost.item.name, r.amount, r.count]))
    .toEqual([["Matkasse", 44000, 4], ["Mat", 5050, 1], ["Frukt", 900, 1], ["Mat", 700, 1]]);
});

test("the file adds up to the total on screen, and has the day of each payment", () => {
  const lines = yearFile(data, [{ loan, rows }]).trimEnd().split("\r\n");
  const amounts = lines.slice(1).map((line) => Math.round(Number(line.split(";").at(-1)!.replace(",", ".")) * 100));
  expect(amounts.reduce((sum, n) => sum + n, 0)).toBe(periodTotal(bars(data, { category: null, kind: "all" }), null, "2026-05").total);
  expect(lines.slice(0, 4)).toEqual([
    '\uFEFF"Datum";"Namn";"Kategori";"Typ";"Belopp (kr)"',
    '2026-01-15;"Bil";"Lån";"Lån";2000,00',
    '2026-01-31;"Matkasse";"Mat";"Räkning";100,00',
    '2026-03-02;"Mat";"Mat";"Köp";50,50',
  ]);
});

test("a name can hold quotes and separators, and never runs as a formula", () => {
  lang.value = "en";
  const named = (name: string) => yearFile({ ...data, purchases: [buy("2026-01-01", 100, name)], recurring: [] }, []).split("\r\n")[1];
  expect(named('5", röd')).toBe('2026-01-01,"5"", röd","Food","Purchase",1.00');
  for (const start of ["=", "+", "-", "@", " ="]) expect(named(`${start}1+1`)).toContain(`,"'${start}1+1",`);
});
