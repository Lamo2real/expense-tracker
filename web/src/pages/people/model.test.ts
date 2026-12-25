import { expect, test } from "vitest";
import { ApiFail } from "../../lib/api";
import type { Person } from "../../lib/types";
import { t } from "./copy";
import { cleanEmail, errorText, isEmail, isFound, statusOf } from "./model";

const person: Person = {
  id: "1", email: "kim@example.com", name: "Kim", role: "user",
  status: "invited", created: "2026-01-01T00:00:00Z", invite_expires: "2026-01-08T00:00:00Z",
};
const before = Date.parse("2026-01-07T00:00:00Z");
const after = Date.parse("2026-01-09T00:00:00Z");

test("an invite is open until its link expires", () => {
  expect(statusOf(person, false, before)).toBe("invited");
  expect(statusOf(person, false, after)).toBe("expired");
  expect(statusOf({ ...person, invite_expires: null }, false, before)).toBe("moved");
});

test("a mail problem only matters while the person is invited", () => {
  expect(statusOf(person, true, before)).toBe("unsent");
  expect(statusOf({ ...person, status: "active" }, true, before)).toBe("active");
});

test("a person is found by any part of the name or the address", () => {
  const asa = { ...person, name: "Åsa Berg", email: "asa.b@example.com" };
  for (const query of ["", "asa", "Berg å", " b@EX ", "example.com"]) expect(isFound(asa, query)).toBe(true);
  expect(isFound(asa, "asa lund")).toBe(false);
  expect(isFound({ ...asa, name: "" }, "berg")).toBe(false);
});

test("email input is forgiving but not blind", () => {
  expect(cleanEmail(" Kim@Example.com ")).toBe("kim@example.com");
  expect(isEmail(" Kim@Example.com ")).toBe(true);
  for (const bad of ["", "kim", "kim@", "kim@example", "kim@example.", "a@b@c.se"]) expect(isEmail(bad)).toBe(false);
});

test("an address that the server refuses is pointed out", () => {
  expect(errorText(new ApiFail("bad_email", 400))).toBe(t("badEmail"));
});
