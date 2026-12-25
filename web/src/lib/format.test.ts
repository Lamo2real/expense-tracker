import { beforeEach, expect, test } from "vitest";
import { day, money, month, percent } from "./format";
import { lang } from "./i18n";

const plain = (text: string) => text.replace(/\s/g, " ").replace("\u2212", "-");

beforeEach(() => {
  lang.value = "sv";
});

test("money is shown in whole kronor unless decimals are asked for", () => {
  expect(plain(money(123450))).toBe("1 235 kr");
  expect(plain(money(123450, { decimals: true }))).toBe("1 234,50 kr");
  expect(plain(money(-40))).toBe("0 kr");
  lang.value = "en";
  expect(plain(money(-1234500))).toBe("-12,345 kr");
});

test("months and rates follow the language", () => {
  expect(month("2026-01", "short")).toBe("jan");
  expect(month("2026-12", "long")).toBe("december 2026");
  expect(month("2026-12", "name")).toBe("december");
  expect(day("2026-01-05", "short")).toBe("5 jan");
  expect(plain(percent(255))).toBe("2,55 %");
  lang.value = "en";
  expect(month("2026-12", "long")).toBe("December 2026");
  expect(percent(250)).toBe("2.5%");
});
