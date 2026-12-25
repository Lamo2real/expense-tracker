import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { keepOpener, returnFocus } from "./focus";

let active: unknown;
let openDialogs = 0;
const element = (inDialog = false) => {
  const el = { isConnected: true, closest: () => (inDialog ? {} : null), focus: () => { active = el; } };
  return el;
};
const body = element();
const main = element();

beforeEach(() => {
  active = body;
  openDialogs = 0;
  vi.stubGlobal("document", {
    body,
    get activeElement() { return active; },
    querySelector: (selector: string) => (selector === "main" ? main : openDialogs ? {} : null),
  });
});
afterEach(() => vi.unstubAllGlobals());

test("from a cost to its form and out: the focus is back on the cost", () => {
  const row = element();
  active = row;
  keepOpener();
  active = element(true); // Change, in the first sheet
  keepOpener();
  returnFocus(); // the browser has given it back to Change, in the closed sheet
  expect(active).toBe(row);
});

test("a cancelled question goes back to the sheet, and closing that to the cost", () => {
  const row = element();
  active = row;
  keepOpener();
  const remove = element(true);
  active = remove;
  keepOpener();
  openDialogs = 1;
  returnFocus();
  expect(active).toBe(remove);
  openDialogs = 0;
  returnFocus();
  expect(active).toBe(row);
});

test("when the cost is gone the page itself gets the focus", () => {
  const row = element();
  active = row;
  keepOpener();
  row.isConnected = false;
  active = body;
  returnFocus();
  expect(active).toBe(main);
});
