import { beforeEach, expect, test } from "vitest";
import { lang } from "../lib/i18n";
import { formatAmount, parseAmount } from "./amount";

beforeEach(() => {
  lang.value = "sv";
});

test.each([
  ["1 234,50", 123450], ["1234.5", 123450], ["1\u00a0234", 123400], ["1.234,50", 123450], ["1,234.50", 123450],
  ["1.234.567,8", 123456780], ["99", 9900], ["99,", 9900], [",5", 50], ["0", 0], ["149 kr", 14900],
  ["12,500", 1250000], ["12.500", 1250000], ["1,234,567", 123456700], ["12,50", 1250],
  ["", null], [",", null], ["0,500", null], ["1,2,3", null], ["-5", null], ["abc", null], ["1234567890", null],
])("parseAmount(%j) is %j", (text, ore) => expect(parseAmount(text)).toBe(ore));

test.each([
  ["1,250", 125000], ["12,500", 1250000], ["12.500", 1250000], ["1,234,567", 123456700], ["1,234.50", 123450], ["12,50", 1250],
])("no key is dropped when %s is typed", (text, ore) => {
  for (let i = 1; i <= text.length; i++) expect(parseAmount(text.slice(0, i)), text.slice(0, i)).not.toBeNull();
  expect(parseAmount(text)).toBe(ore);
});

test("a formatted amount reads back unchanged", () => {
  for (const language of ["sv", "en"] as const) {
    lang.value = language;
    for (const ore of [0, 5, 50, 9900, 123450, 1250000, 100000000, 99999999999]) expect(parseAmount(formatAmount(ore))).toBe(ore);
  }
  expect(formatAmount(123450)).toBe("1\u00a0234.50");
  lang.value = "sv";
  expect(formatAmount(123450)).toBe("1\u00a0234,50");
});
