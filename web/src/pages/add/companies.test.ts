import { afterEach, expect, it, vi } from "vitest";
import { rememberBrand, type Service } from "../../data/services";
import { askLive, companyNamed, costNamed, groupCompanies, joinLive, nameWith, ownGoesFirst, savedName, serviceFor, shouldAskLive } from "./companies";

it("fills in the company only when the whole name matches", () => {
  expect(companyNamed(" netflix ", [])?.id).toBe("netflix");
  expect(companyNamed("disney plus", [])?.id).toBe("disneyplus");
  expect(companyNamed("Netf", [])).toBeUndefined();
  expect(companyNamed("burger", ["food"])).toBeUndefined();
  expect(companyNamed("", [])).toBeUndefined();
});

it("keeps the company while its name is still there", () => {
  expect(serviceFor("Netflix mamma", "netflix", [])).toBe("netflix");
  expect(serviceFor("Veckopeng", "netflix", [])).toBeNull();
  rememberBrand({ id: "app:77", name: "Zzyzx Taxi", category: "transport" });
  expect(serviceFor("zzyzx taxi hem", "app:77", [])).toBe("app:77");
  expect(serviceFor("zzyzx", "app:77", [])).toBeNull();
});

it("never loses what was typed when the company is pressed", () => {
  const ikea = companyNamed("ikea", [])!;
  expect(["", "ik", "ikea", "IKEA", "Ikea soffa"].map((name) => nameWith(name, ikea))).toEqual(["IKEA", "IKEA", "IKEA", "IKEA", "Ikea soffa"]);
  expect(nameWith("mcd", companyNamed("mcd", [])!)).toBe("McDonald's");
});

it("saves a company under its own name, and leaves other names alone", () => {
  expect([savedName("ica", "ica"), savedName("mcd", "mcdonalds")]).toEqual(["ICA", "McDonald's"]);
  expect([savedName("Netflix mamma", "netflix"), savedName("Filmkväll", "netflix"), savedName("hyra", null)]).toEqual(["Netflix mamma", "Filmkväll", "hyra"]);
});

it("shows the best hits first, then a few of each category", () => {
  const make = (category: Service["category"], count: number) =>
    Array.from({ length: count }, (_, i): Service => ({ id: `${category}${i}`, name: "", aliases: [], category, rank: 0 }));
  const groups = groupCompanies([...make("food", 14), ...make("transport", 2)]);
  expect(groups.map((g) => [g.category, g.companies.length])).toEqual([[null, 6], ["food", 6], ["transport", 2]]);
  expect(groupCompanies([])).toEqual([]);
});

it("puts a live company first only when it alone has the typed name", () => {
  const make = (id: string, name: string): Service => ({ id, name, aliases: [], category: "other", rank: 0 });
  const [planet, plant, other] = [make("planet", "Planet Zoo"), make("app:1", "PlantNet"), make("app:2", "PlantIn")];
  expect(joinLive("plantnet", [planet], [other, plant])).toEqual({ found: [plant, planet], live: [other] });
  expect(joinLive("plant", [planet], [other, plant])).toEqual({ found: [planet], live: [other, plant] });
  const known = make("plantnet", "PlantNet");
  expect(joinLive("plantnet", [known], [plant])).toEqual({ found: [known], live: [plant] });
});

it("asks the live search when hits are few, or nobody in the catalogue has the name of several words", () => {
  const ask = (q: string, good: number) => shouldAskLive({ q, good, found: [] });
  expect(ask("zzyzx", 0)).toBe(true);
  expect(ask("burger", 40)).toBe(false);
  expect(ask("sushi house", 33)).toBe(true);
  expect(ask("disney plus", 33)).toBe(false);
});

it("puts the typed name before many guesses, but not before a company that was probably meant", () => {
  const make = (name: string): Service => ({ id: name, name, aliases: [], category: "other", rank: 0 });
  const many = ["Pressbyrån", "7-Eleven", "Tempo", "ICA", "Coop"].map((name) => make(name));
  expect(ownGoesFirst("mormors kiosk", many)).toBe(true);
  expect(ownGoesFirst("press", many)).toBe(false);
  expect(ownGoesFirst("netflx", many)).toBe(false); // a known way to write Netflix
  expect(ownGoesFirst("netflic", [make("Netflix")])).toBe(false);
  expect(ownGoesFirst("zzyzx", [])).toBe(true);
});

it("leaves the typed name where it is when live companies arrive", () => {
  const live = rememberBrand({ id: "app:77", name: "Zzyzx", category: "other" });
  expect(ownGoesFirst("zzyzx", joinLive("zzyzx", [], [live]).found)).toBe(true);
});

it("gives a cost from the welcome its company and type", () => {
  expect(costNamed("spotify")).toEqual({ name: "Spotify", category: "subscriptions", service: "spotify" });
  expect(costNamed("swedbank")).toMatchObject({ category: "other", service: "swedbank" }); // no bill is a loan
  expect(costNamed("Mormors kiosk")).toEqual({ name: "Mormors kiosk", category: "other", service: null });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("asks a busy live search once more after the pause, only for the last text", async () => {
  vi.useFakeTimers();
  let status = 429;
  const fetch = vi.fn(async (_path: string) => new Response(JSON.stringify({ brands: [{ id: "app:9", name: "Zorkmarket", category: "food" }] }), { status }));
  vi.stubGlobal("fetch", fetch);
  const unfinished = vi.fn(), finished = vi.fn();
  const stop = askLive("zorkmark", unfinished);
  await vi.advanceTimersByTimeAsync(5_000);
  stop();
  askLive("zorkmarket", finished);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(finished).not.toHaveBeenCalled();

  status = 200;
  await vi.advanceTimersByTimeAsync(120_000);
  expect(fetch.mock.calls.map(([path]) => path)).toEqual(["/api/brands?q=zorkmark", "/api/brands?q=zorkmarket"]);
  expect(unfinished).not.toHaveBeenCalled();
  expect(finished.mock.calls).toEqual([[[expect.objectContaining({ id: "app:9" })]]]);
});
