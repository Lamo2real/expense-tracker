import { expect, test } from "vitest";
import { codeDigits, looksLikeEmail } from "./code";

test("a pasted code works with spaces and words around it", () => {
  expect(codeDigits(" 012 345\n")).toBe("012345");
  expect(codeDigits("Kod: 123456")).toBe("123456");
  expect(codeDigits("12a")).toBe("12");
});

test("email check is forgiving but needs a full address", () => {
  expect(looksLikeEmail(" sam@example.com ")).toBe(true);
  expect(looksLikeEmail("sam@example")).toBe(false);
  expect(looksLikeEmail("sam@example.")).toBe(false);
});
