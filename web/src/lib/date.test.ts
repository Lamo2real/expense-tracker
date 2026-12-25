import { expect, test } from "vitest";
import { dayString, shiftMonth } from "./date";

test("uses the Swedish day and rolls over months", () => {
  const night = new Date("2026-02-28T23:30:00Z"); // 00:30 in Sweden
  expect(dayString(0, night)).toBe("2026-03-01");
  expect(dayString(-1, night)).toBe("2026-02-28");
  expect(dayString(0, new Date("2026-12-31T22:59:00Z"))).toBe("2026-12-31"); // already 2027 further east
  expect(dayString(1, new Date("2026-03-28T23:30:00Z"))).toBe("2026-03-30"); // over the start of summer time
  expect([shiftMonth("2026-12", 1), shiftMonth("2027-01", -1)]).toEqual(["2027-01", "2026-12"]);
});
