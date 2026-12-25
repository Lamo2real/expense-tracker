import { expect, test } from "vitest";
import type { OwnerMonth } from "../../lib/types";
import { barTotal, closedBefore, firstChoice, inSpan, lastFinished, parts, using, worst } from "./logic";

const month = (ym: string, joined: number, returning: OwnerMonth["returning"]): OwnerMonth => ({ month: ym, joined, closed: 0, returning });
const partial = month("2027-01", 12, "partial");
const few = month("2027-02", 9, "few");
const ranged = month("2027-03", 10, { low: 35, high: 39, of: 41 });
const now = month("2027-04", 4, "later");
const months = [partial, few, ranged, now];

test("Using adds the exact number of new people to both ends of the range", () => {
  expect(using(ranged)).toEqual({ low: 45, high: 49 });
  expect(parts(ranged, "using")).toEqual([{ part: "new", count: 10 }, { part: "back", count: 35 }, { part: "maybe", count: 4 }]);
  expect(barTotal(ranged, "using")).toBe(49);
});

test("a range from zero, or without new people, has no empty pieces", () => {
  expect(parts(month("2027-03", 0, { low: 0, high: 4, of: 20 }), "using")).toEqual([{ part: "maybe", count: 4 }]);
});

test.each([["few", few], ["later", now], ["partial", partial]] as const)("%s gives a reason and no bar, never 0", (reason, m) => {
  expect(using(m)).toBe(reason);
  expect(parts(m, "using")).toEqual([]);
  expect(parts(m, "new")).toEqual([{ part: "new", count: m.joined }]); // new people are always exact
});

test("New has no bar for a month without new people", () => {
  expect(parts(month("2027-04", 0, "later"), "new")).toEqual([]);
});

test("the time filter keeps the newest months", () => {
  const two = Array.from({ length: 24 }, (_, i) => month(`${2026 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`, i, "few"));
  expect(inSpan(two, "6").map((m) => m.month)).toEqual(["2027-07", "2027-08", "2027-09", "2027-10", "2027-11", "2027-12"]);
  expect(inSpan(two, "12")[0]!.month).toBe("2027-01");
  expect(inSpan(two, "all")).toHaveLength(24);
  expect(inSpan(months, "6")).toEqual(months);
});

test("opens on this month, and Using on the newest month with a range", () => {
  expect(firstChoice(months, "new")).toBe("2027-04");
  expect(firstChoice(months, "using")).toBe("2027-03");
  expect(firstChoice([partial, few, now], "using")).toBe("2027-04");
});

test("a single month has no finished month before it", () => {
  expect(lastFinished([now])).toBeUndefined();
  expect(firstChoice([now], "using")).toBe("2027-04");
  expect(lastFinished(months)).toBe(ranged);
});

test("closed accounts lists earlier months that have any, newest first", () => {
  const closed = [1, 0, 2, 3].map((count, i) => ({ ...months[i]!, closed: count }));
  expect(closedBefore(closed).map((m) => [m.month, m.closed])).toEqual([["2027-03", 2], ["2027-01", 1]]);
  expect(closedBefore(months)).toEqual([]);
});

test("health shows the worse of the two, also when only mails fail", () => {
  expect(worst({ errors: "none", mail: "none" })).toBe("none");
  expect(worst({ errors: "none", mail: "some" })).toBe("some");
  expect(worst({ errors: "many", mail: "some" })).toBe("many");
});
