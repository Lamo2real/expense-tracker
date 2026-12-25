import { expect, test } from "vitest";
import { dayString, shiftMonth } from "./date";

test("uses the local day and rolls over months", () => {
  expect(dayString(0, new Date(2026, 2, 1, 0, 30))).toBe("2026-03-01");
  expect(dayString(-1, new Date(2026, 2, 1, 0, 30))).toBe("2026-02-28");
  expect([shiftMonth("2026-12", 1), shiftMonth("2027-01", -1)]).toEqual(["2027-01", "2026-12"]);
});
