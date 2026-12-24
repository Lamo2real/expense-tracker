import { lang } from "../lib/i18n";

const MAX_KRONOR_DIGITS = 9;

/** "1 234,50", "1234.5" and "1.234,50" to öre. "12,500" is twelve thousand. Null when it is not an amount. */
export function parseAmount(text: string): number | null {
  let s = text.replace(/\s|kr$/gi, "");
  const mixed = /^\d{1,3}(?:([.,])\d{3})(?:\1\d{3})*(?!\1)[.,]\d{0,2}$/.exec(s);
  // Three digits after a separator make thousands. More may follow, because this runs on every key.
  const grouped = /^[1-9]\d{0,2}([.,])\d{3}(?:\1\d{3})*(?:\d+|\1\d{0,2})?$/.exec(s);
  const separator = (mixed ?? grouped)?.[1];
  if (separator) s = s.replaceAll(separator, "");
  const m = /^(\d*)(?:[.,](\d{0,2}))?$/.exec(s);
  if (!m || !(m[1] || m[2]) || m[1]!.length > MAX_KRONOR_DIGITS) return null;
  return Number(m[1] || 0) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
}

/**
 * 123450 to "1 234,50", 120000 to "1 200". Always reads back with parseAmount. Thousands get a space in English too:
 * with "12,500" in the field, removing the last digit would leave 12.50.
 */
export function formatAmount(ore: number | null): string {
  if (ore === null) return "";
  const kronor = String(Math.floor(ore / 100)).replace(/\B(?=(\d{3})+$)/g, "\u00a0");
  const rest = ore % 100;
  return rest ? `${kronor}${lang.value === "sv" ? "," : "."}${String(rest).padStart(2, "0")}` : kronor;
}
