import { afterEach, expect, test, vi } from "vitest";
import { createCatalogue, searchBrands, searchServices, serviceById, services, type Entry } from "./services";

const burgers = "burger,hamburgare,snabbmat,fast food";
const small = createCatalogue([
  ["bastardburgers", "Bastard Burgers", "food", "bastardburgers.com", burgers],
  ["ubereats", "Uber Eats", "food", "ubereats.com", `hemleverans,${burgers}`],
  ["mcdonalds", "McDonald's", "food", "mcdonalds.se", `donken,mcdonald,${burgers}`],
  ["maxburgers", "Max", "food", "max.se", `max burgers,${burgers}`],
  ["hbomax", "HBO Max", "subscriptions", "hbomax.com", "max,film,serier"],
  ["netflix", "Netflix", "subscriptions", "netflix.com", "film,serier"],
  ["viaplay", "Viaplay", "subscriptions", "viaplay.se", "film,serier,sport"],
  ["hemkop", "Hemköp", "food", "hemkop.se", "mataffär"],
  ["hemkop", "Hemköp again", "food", "hemkop.se", "livsmedel"],
  ["if", "If", "insurance", "if.se", ""],
]);
const found = (q: string) => small.search(q).map((s) => s.id);

test("search order: name, alias, meaning, inside, typing mistake", () => {
  expect(found("max").slice(0, 2)).toEqual(["maxburgers", "hbomax"]);
  expect(found("donken")).toEqual(["mcdonalds"]);
  expect(found("burgers")).toEqual(["mcdonalds", "maxburgers", "ubereats", "bastardburgers"]);
  for (const q of ["burgare", "hamburgers", "Hamburgare", "fast food", "snabbm"]) expect(found(q), q).toHaveLength(4);
  expect(found("flix")).toEqual(["netflix"]);
  expect(found("uber burger")).toEqual(["ubereats"]);
  expect(found("mcdonalds")).toEqual(["mcdonalds"]);
  expect(found("if")).toEqual(["if"]);
});

test.each(["Netflx", "netfliix", "ntflix", "netlfix", "nwtflix", "netflixx"])("%s still finds Netflix", (q) =>
  expect(found(q)).toEqual(["netflix"]));

test("accents do not matter, and a double id is one company with all its words", () => {
  for (const q of ["hemkop", "HEMKÖP", "livsmedel", "mataffar"]) expect(found(q), q).toEqual(["hemkop"]);
  expect(small.byId.get("hemkop")?.name).toBe("Hemköp");
});

test("only other spellings of the name count as aliases", () => {
  expect(small.byId.get("mcdonalds")?.aliases).toEqual(["mcdonald"]);
  expect(small.byId.get("maxburgers")?.aliases).toContain("max burgers");
  expect(small.byId.get("hbomax")?.aliases).toEqual([]);
});

test("nonsense finds nothing, empty finds everything, no companies is fine", () => {
  for (const q of ["qqqq", "+", "|"]) expect(found(q)).toEqual([]);
  expect(found(" ")).toHaveLength(small.services.length);
  expect(createCatalogue([]).search("netflix")).toEqual([]);
});

test("the wanted kind goes first among equal hits", () =>
  expect(small.search("", ["insurance"])[0]!.id).toBe("if"));

// The real catalogue.
const ids = (q: string, count = 12) => searchServices(q).slice(0, count).map((s) => s.id);

test.each([
  ["NE", "netflix"], ["SP", "spotify"], ["CR", "crunchyroll"], ["CH", "chatgpt"], ["IK", "ikea"], ["IC", "ica"],
  ["Netflx", "netflix"], ["if", "if"], ["E.ON", "eon"], ["disney+", "disneyplus"], ["Västtrafik", "vasttrafik"],
  ["teams", "teams"], ["AirKey", "airkey"], ["my porsche", "porsche"], ["the fork", "thefork"], ["waynes coffee", "waynescoffee"],
  ["max", "maxburgers"], ["sl", "sl"], ["youtube p", "youtubepremium"], ["h&m", "hm"],
])("%s shows %s first", (q, id) => expect(ids(q)[0]).toBe(id));

test.each([
  ["CH", ["crunchyroll"]],
  ["burgers", ["mcdonalds", "maxburgers", "burgerking", "foodora"]],
  ["hamburgare", ["mcdonalds", "maxburgers", "burgerking", "foodora"]],
  ["taxi", ["uber", "bolt", "taxistockholm"]],
  ["gym", ["sats", "nordicwellness", "fitness24seven", "friskissvettis"]],
  ["klippa mig", ["bokadirekt", "cutters"]],
  ["mens", ["flo", "clue"]],
  ["ai", ["chatgpt", "claude", "gemini"]],
])("%s finds them all", (q, wanted) => expect(ids(q, 30)).toEqual(expect.arrayContaining(wanted)));

/** Width and height of a WebP file, or null when it is something else. */
function webpSize(file: Uint8Array): [number, number] | null {
  const text = (from: number, to: number) => String.fromCharCode(...file.subarray(from, to));
  if (text(0, 4) !== "RIFF" || text(8, 12) !== "WEBP") return null;
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (view.getUint32(4, true) + 8 !== file.byteLength) return null; // cut off
  switch (text(12, 16)) {
    case "VP8 ": return [view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff];
    case "VP8L": return [(view.getUint32(21, true) & 0x3fff) + 1, ((view.getUint32(21, true) >> 14) & 0x3fff) + 1];
    case "VP8X": return [(view.getUint32(24, true) & 0xffffff) + 1, (view.getUint32(26, true) >>> 8) + 1];
    default: return null;
  }
}

test("every company has a valid id of its own", () => {
  const files = import.meta.glob<Entry[]>("./catalogue/*.ts", { eager: true, import: "default" });
  const all = Object.values(files).flat().map(([id]) => id);
  expect(all.filter((id) => !/^[a-z0-9-]{1,40}$/.test(id))).toEqual([]);
  expect(all.filter((id, i) => all.indexOf(id) !== i)).toEqual([]);
  expect(all.length).toBeGreaterThan(5000);
});

test("every company has a real 144 by 144 WebP logo, and no logo is left over", async () => {
  // The project has no Node types, so the import is hidden from TypeScript.
  const { readFileSync, readdirSync } = (await import("node:fs" as string)) as {
    readFileSync(path: URL): Uint8Array;
    readdirSync(path: URL): string[];
  };
  const folder = new URL("../../public/logos/", import.meta.url);
  const files = readdirSync(folder);
  const wanted = services.map((s) => `${s.id}.webp`);
  const have = new Set(files), known = new Set(wanted);
  expect(wanted.filter((file) => !have.has(file)), "companies without a logo").toEqual([]);
  expect(files.filter((file) => !known.has(file)), "files without a company").toEqual([]);
  expect(files.filter((file) => String(webpSize(readFileSync(new URL(file, folder)))) !== "144,144"), "not 144x144 WebP").toEqual([]);
});

// The live search.
const answer = (body: object, status = 200) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("live companies get a service, are asked for once, and keep private text on the device", async () => {
  answer({ brands: [{ id: "app:123", name: "Zzyzx", category: "transport" }] });
  const [first] = await searchBrands("Zzyzx ");
  expect(first).toMatchObject({ id: "app:123", name: "Zzyzx", category: "transport" });
  expect(serviceById("app:123")).toBe(first);
  await searchBrands("zzyzx");
  for (const q of ["ab", "anna@example.com", "swish 0701234567"]) expect(await searchBrands(q)).toEqual([]);
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("a limited or offline search is quiet, and waits before it asks again", async () => {
  vi.useFakeTimers();
  answer({ error: "too_many" }, 429);
  expect(await searchBrands("one two")).toEqual([]);
  expect(await searchBrands("three four")).toEqual([]);
  expect(fetch).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(60_001);
  answer({ brands: [{ id: "app:5", name: "One Two", category: "other" }] });
  expect(await searchBrands("one two")).toHaveLength(1);
});

test("3000 companies are searched at once", () => {
  const many = createCatalogue(Array.from({ length: 3000 }, (_, i): Entry =>
    [`c${i}`, `Company ${i} Name`, "food", "example.com", `alias${i},burger,hamburgare,pizza,mat,snabbmat`]));
  const started = performance.now();
  for (const q of ["bu", "burgers", "company 29", "xqzwvk"]) many.search(q);
  expect((performance.now() - started) / 4).toBeLessThan(50);
});
