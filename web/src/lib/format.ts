import { defineCopy, lang } from "./i18n";
import type { Category } from "./types";

const locales = { sv: "sv-SE", en: "en-GB" };

const cached = new Map<string, Intl.NumberFormat>();
/** Creating a formatter is slow and lists need many, so each one is made once. */
function numbers(options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = lang.value + JSON.stringify(options);
  let format = cached.get(key);
  if (!format) cached.set(key, (format = new Intl.NumberFormat(locales[lang.value], options)));
  return format;
}

/** 123450 -> "1 235 kr", or "1 234,50 kr" with decimals. */
export function money(ore: number, { decimals = false }: { decimals?: boolean } = {}): string {
  const digits = decimals ? 2 : 0;
  const kronor = numbers({ minimumFractionDigits: digits, maximumFractionDigits: digits, signDisplay: "negative" });
  return `${kronor.format(ore / 100)}\u00a0kr`;
}

/** With öre only when there are any, so that a list adds up. */
export const exactMoney = (ore: number) => money(ore, { decimals: ore % 100 !== 0 });

const monthStyles = {
  short: { month: "short" },
  name: { month: "long" },
  long: { month: "long", year: "numeric" },
} satisfies Record<string, Intl.DateTimeFormatOptions>;

/** "2026-03" -> "mar", "mars" or "mars 2026". */
export function month(ym: string, style: keyof typeof monthStyles = "long"): string {
  return dateText(`${ym}-01`, monthStyles[style]);
}

const dayStyles = {
  short: { day: "numeric", month: "short" },
  medium: { day: "numeric", month: "short", year: "numeric" },
  long: { day: "numeric", month: "long", year: "numeric" },
} satisfies Record<string, Intl.DateTimeFormatOptions>;

/** "2026-03-05" -> "5 mar", "5 mar 2026" or "5 mars 2026". */
export function day(date: string, style: keyof typeof dayStyles): string {
  return dateText(date, dayStyles[style]);
}

function dateText(date: string, options: Intl.DateTimeFormatOptions): string {
  return new Date(date).toLocaleDateString(locales[lang.value], { ...options, timeZone: "UTC" }).replace(".", "");
}

/** 250 -> "2,5 %". */
export function percent(bp: number): string {
  return numbers({ style: "percent", maximumFractionDigits: 2 }).format(bp / 10_000);
}

export const categoryName: (category: Category) => string = defineCopy<Category>({
  sv: {
    home: "Boende",
    electricity: "El",
    water: "Vatten",
    heating: "Värme",
    loans: "Lån",
    subscriptions: "Abonnemang",
    food: "Mat",
    transport: "Resor",
    insurance: "Försäkring",
    phone: "Mobil och internet",
    health: "Hälsa",
    family: "Familj",
    fun: "Nöje",
    savings: "Sparande",
    other: "Annat",
  },
  en: {
    home: "Home",
    electricity: "Electricity",
    water: "Water",
    heating: "Heating",
    loans: "Loans",
    subscriptions: "Subscriptions",
    food: "Food",
    transport: "Travel",
    insurance: "Insurance",
    phone: "Phone and internet",
    health: "Health",
    family: "Family",
    fun: "Fun",
    savings: "Savings",
    other: "Other",
  },
});
