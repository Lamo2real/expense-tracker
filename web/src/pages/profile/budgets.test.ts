import { expect, test } from "vitest";
import { byUse, LIMIT_ORDER } from "./budgets";

test("the budget that is most used up comes first", () => {
  expect(byUse({ fun: 50000, food: 400000, home: 100 }, { fun: 10000, food: 390000 })).toEqual(["food", "fun", "home"]);
});

test("every category can be chosen once", () => {
  expect(new Set(LIMIT_ORDER).size).toBe(15);
});
