import { categoryName } from "../../lib/format";
import { lang } from "../../lib/i18n";
import type { Loan, LoanRow, State } from "../../lib/types";
import { payDay } from "../costs/logic";
import { t } from "./copy";
import { inPeriod, payments } from "./logic";

/** A spreadsheet runs a text that starts like a formula, so an apostrophe makes it plain text. */
const quoted = (text: string) => `"${text.replace(/^(?=\s*[=+\-@])/, "'").replaceAll('"', '""')}"`;

/** One row per payment, oldest first. Until the end of this month, so that it adds up to the total on screen. */
export function yearFile(data: Pick<State, "overview" | "purchases" | "recurring">, loans: { loan: Loan; rows: LoanRow[] }[]): string {
  const { year, current_month } = data.overview;
  const rows = [
    ...payments(data, null).map(({ cost, date, amount }) => ({ date, name: cost.item.name, category: cost.item.category, kind: cost.kind, amount })),
    ...loans.flatMap(({ loan, rows }) => rows
      .filter((r) => r.month.startsWith(String(year)) && inPeriod(r, null, current_month))
      .map((r) => ({ date: payDay(loan.start, r.month), name: loan.name, category: "loans" as const, kind: "loan" as const, amount: r.payment }))),
  ].sort((a, b) => a.date.localeCompare(b.date));

  // What Excel expects in each language.
  const [separator, point] = lang.value === "sv" ? [";", ","] : [",", "."];
  const lines = [
    [t("date"), t("name"), t("category"), t("kind"), t("amount")].map(quoted),
    ...rows.map((r) => [
      r.date, quoted(r.name), quoted(categoryName(r.category)), quoted(t(r.kind)), (r.amount / 100).toFixed(2).replace(".", point),
    ]),
  ];
  return `\uFEFF${lines.map((line) => line.join(separator)).join("\r\n")}\r\n`; // the mark at the start keeps å, ä and ö right in Excel
}
