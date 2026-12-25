import { h, render } from "preact";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { State } from "../lib/types";
import { Node, stubPage } from "./testPage";

const empty = {
  me: { id: "1", name: "Sam", email: "sam@example.com", lang: "en", income: null, role: "user", onboarded: true },
  recurring: [], loans: [], purchases: [], budgets: {}, waiting: [], phone: "off",
  overview: { year: 2027, current_month: "2027-01", months: [] },
} as unknown as State;
const cake = { id: "a", name: "Cake", category: "food", service: null, date: "2027-01-02", amount: 4500 } as const;

let page: Node;
const place = { pathname: "/", hash: "" };

/** Draws a page as someone with this data sees it. */
async function open(name: "Home" | "Profile", data: State) {
  const { setLang } = await import("../lib/i18n");
  const { state } = await import("../lib/store");
  const { default: Page } = await (name === "Home" ? import("./Home") : import("./Profile"));
  setLang("en");
  state.value = data;
  page = new Node("body");
  render(h(Page, null), page as never);
  return page;
}

beforeEach(() => {
  vi.resetModules();
  stubPage();
  vi.stubGlobal("location", Object.assign(place, { pathname: "/", hash: "" }));
  const move = (_: unknown, __: string, to: string) => {
    const [pathname, hash] = to.split("#");
    Object.assign(place, { pathname, hash: hash ? `#${hash}` : "" });
  };
  vi.stubGlobal("history", { replaceState: move, pushState: move });
});
afterEach(() => {
  render(null, page as never);
  vi.unstubAllGlobals();
});

test("when last year cannot be fetched, Home says so and does not greet a new person", async () => {
  let works = false;
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify(works ? empty : { error: "server_error" }), { status: works ? 200 : 503 }));
  await open("Home", empty);
  await vi.waitFor(() => expect(page.text).toContain("Check your internet"));
  expect(page.text).not.toContain("Add your first cost");

  works = true;
  page.find("button")!.click();
  await vi.waitFor(() => expect(page.text).toContain("Add your first cost"));
});

test.each([
  ["Add your income", null, "input", "profile-income"],
  ["Set a budget", 3_000_000, "h2", "profile-limits"],
])("the card %s leads to its place in the profile", async (words, income, element, id) => {
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify(empty)));
  const data = { ...empty, me: { ...empty.me, income }, purchases: [cake] };
  const home = await open("Home", data);
  const card = home.find("a", "class", "home-suggestion")!;
  expect(card.text).toContain(words);
  card.click();
  expect(place).toEqual({ pathname: "/profile", hash: `#${id}` });

  const target = { scrollIntoView: vi.fn(), focus: vi.fn() };
  const getElementById = vi.fn(() => target);
  Object.assign(document, { getElementById });
  const profile = await open("Profile", data);
  await vi.waitFor(() => expect(target.focus).toHaveBeenCalled());
  expect(getElementById).toHaveBeenCalledWith(id);
  expect(target.scrollIntoView).toHaveBeenCalled();
  expect(profile.find(element, "id", id)).toBeDefined();
});
