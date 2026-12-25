import { afterEach, expect, test, vi } from "vitest";
import { createCatalogue as create } from "../lib/search";
import { findServices, guides, popular, searchBrands, searchServices, serviceById, serviceNamed, services, type Entry, type Service } from "./services";

const createCatalogue = (entries: Entry[]) => create({ entries, popular, guides });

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

test("words that very many names share do not decide alone, and a statement's shop comes before how it was paid", () => {
  const shops = createCatalogue([
    ["tinder", "Tinder", "fun", "tinder.com", "love,dejting"],
    ["cafe", "Café Kaka", "food", "example.com", "coffee,kaffe"],
    ["airbnb", "Airbnb", "transport", "airbnb.com", "resa"],
    ["paypal", "PayPal", "other", "paypal.com", ""],
  ]);
  const names = (q: string) => shops.search(q).map((s) => s.id);
  expect(names("love coffee")).toEqual(["cafe"]);
  expect(names("scale ai")).toEqual([]);
  expect(names("cheap kaffe")).toEqual(["cafe"]);
  expect(names("kaffebutik")).toEqual(["cafe"]);
  expect(names("paypal *cafe kaka")).toEqual(["cafe", "paypal"]);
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

test.each([
  // Statement text, brand plus a place or another plain word
  ["apple.com/bill", ["apple", "icloud", "applemusic"]], ["paypal *steam", ["steam", "paypal"]], ["subway lund", ["subway"]],
  ["ICA Malmborgs", ["ica"]], ["kfc sverige", ["kfc"]], ["netflix premium", ["netflix"]], ["burger king meny", ["burgerking"]],
  ["Claude by Anthropic", ["claude"]], ["Telia Företag", ["telia"]], ["mitt friskis", ["friskissvettis"]], ["Notion Calendar", ["notion"]],
  // Meaning
  ["falafel", ["foodora", "ubereats", "wolt", "boltfood"]], ["cigaretter", ["pressbyran", "7eleven"]],
  ["donuts", ["espressohouse", "waynescoffee", "pressbyran"]], ["busskort", ["sl", "vasttrafik", "skanetrafiken", "ul"]],
  ["vattenkokare", ["elgiganten", "ikea", "clasohlson"]], ["ai kodning", ["claude", "cursor", "github", "lovable"]],
  ["lön", ["fortnox", "bokio", "visma"]], ["akne", ["cerave", "larocheposay"]], ["barberare", ["bokadirekt", "cutters"]],
  // Companies in a town first, then those all over the country
  ["taxi malmö", ["uber", "bolt"]], ["gym umeå", ["iksu", "sats", "nordicwellness"]], ["bio umeå", ["filmstaden"]],
  // Typing mistakes, also in words
  ["västraffik", ["vasttrafik"]], ["resturang", ["thefork", "foodora"]], ["hambrugare", ["mcdonalds", "maxburgers", "burgerking"]],
  ["piza", ["dominos", "pizzahut"]], ["electricty", ["vattenfall", "eon"]], ["ikae", ["ikea"]],
  // Everyday words
  ["ägg", ["ica", "coop", "willys"]], ["tofu", ["ica", "coop", "willys"]], ["dim sum", ["pongbuffe", "foodora"]], ["lakan", ["ikea", "jysk"]],
  ["vantar", ["hm", "stadium"]], ["hårtork", ["dyson", "elgiganten"]], ["speglar", ["ikea", "jysk"]], ["kablar", ["kjell", "clasohlson"]], ["nycklar", ["yalehome", "airkey"]],
  ["hard drive", ["sandisk", "samsung", "elgiganten"]], ["blomsterbud", ["interflora"]], ["ansiktsmask", ["kicks", "lyko", "normal"]],
  ["ungdomsbiljett", ["sl", "vasttrafik", "skanetrafiken"]], ["epa", ["biltema", "okq8", "circlek"]], ["risktvåan", ["trafikverket"]],
  ["övningskörning", ["trafikverket", "korkortonline"]], ["bankapp", ["swedbank", "nordea", "seb", "revolut"]], ["hyresrätt", ["qasa"]],
  // Work and school
  ["skolarbete", ["quizlet", "chatgpt", "studentlitteratur"]], ["ssl cert", ["cloudflare", "loopia"]], ["webhook", ["zapier", "n8n"]],
  ["stockbilder", ["shutterstock", "istock"]], ["löneprogram", ["fortnox", "bokio", "visma"]], ["arbetsgivaravgift", ["skatteverket"]],
  ["ai verktyg", ["chatgpt", "claude", "gemini"]], ["ai app", ["chatgpt", "claude", "gemini"]],
  // Filler words, glued endings, and two words that share no company
  ["cheap burgers", ["mcdonalds", "maxburgers", "burgerking"]], ["hamburgerrestaurang", ["mcdonalds", "maxburgers", "burgerking"]],
  ["tasty burgers", ["mcdonalds", "maxburgers", "burgerking"]], ["musikapp", ["spotify", "applemusic"]],
  ["klarna*spotify", ["spotify", "klarna"]], ["google *youtube", ["youtubepremium"]],
  // Compound words, and words that begin like others
  ["grillkorv", ["sibylla", "ica"]], ["cykellås", ["biltema", "sportson"]], ["hyra cykel", ["lime", "voi", "donkeyrepublic"]], ["sovsäck", ["naturkompaniet", "xxl"]],
  ["trans", ["rfsl", "taimi", "her"]], ["bra", ["lindex", "hunkemoller"]], ["mus", ["logitech", "razer"]], ["mattor", ["rugvista", "ikea"]], ["mc", ["mcdonalds", "ducati"]],
  ["lån", ["swedbank", "nordea", "lendo", "zmarta"]], ["pr", ["meltwater"]], ["ps5", ["playstationplus", "webhallen", "elgiganten"]],
  // Phrases
  ["late night food", ["mcdonalds", "foodora", "7eleven"]], ["gym plus", ["sats", "nordicwellness"]], ["send money abroad", ["wise", "revolut"]],
  ["suicide hotline", ["mind", "suicidezero", "bris"]], ["summer job", ["ledigajobb", "arbetsformedlingen"]], ["indisk restaurang", ["indiangarden", "foodora"]],
  ["bygga hemsida", ["wix", "squarespace", "webflow"]], ["pokemonkort värde", ["collectr", "tcgplayer"]],
])("%s finds them among the first", (q, wanted) => expect(ids(q, 8)).toEqual(expect.arrayContaining(wanted)));

test.each([
  ["dator", "apple"], ["lås", "yalehome"], ["säng", "ikea"], ["vin", "systembolaget"], ["Di", "di"], ["x", "xpremium"], ["wa", "whatsapp"],
  ["maccen", "mcdonalds"], ["poké", "hawaiipoke"], ["dagbladet", "svd"], ["loppia", "loopia"], ["vatt", "vattenfall"], ["chat", "chatgpt"],
  ["app store", "apple"], ["apple köp", "apple"], ["airkey app", "airkey"], ["gsm taxi", "greensm"], ["cgpt", "chatgpt"], ["udemi", "udemy"],
  ["sl student", "sl"], ["chicken", "kfc"], ["sushi", "sushiyama"], ["dating app", "tinder"], ["stream anime", "crunchyroll"], ["edge", "edge"],
  ["pub umeå", "rexumea"], ["umebuss", "umealokaltrafik"], ["lund c", "skanetrafiken"], ["tågkompaniet", "vy"], ["rizzo", "neye"],
  ["AMZN Mktp", "amazon"], ["UBR* PENDING", "uber"], ["ICA NARA MOLLAN", "ica"], ["grön sm", "greensm"], ["hallån", "hallon"], ["bokning.com", "bookingcom"],
  ["skype", "teams"], ["outlook", "outlook"], ["teams premium", "teams"], ["posten", "postnord"], ["voice", "elevenlabs"], ["barcelona", "barcelona"], ["svea", "svea"],
  ["folkbladet", "folkbladetvasterbotten"], ["taxi umeå", "umeataxi"], ["umeå simhall", "navetumea"], ["båt till gotland", "destinationgotland"],
  ["buss till flygplatsen", "flygbussarna"], ["tåg till köpenhamn", "oresundstag"], ["night bus", "sl"], ["shopify email", "shopify"], ["goland", "jetbrains"],
  ["route 53", "aws"], ["identifiera mynt", "coinsnap"], ["ultimate custom night", "fivenightsatfreddys"], ["barnbidrag", "forsakringskassan"],
  ["microsoft forms", "microsoft365"], ["adobe bridge", "adobecreativecloud"], ["hyra lager", "shurgard"], ["hyra skidor", "skistar"],
  ["kalender", "googlecalendar"], ["projekt", "trello"], ["tenta", "quizlet"], ["flightradar", "flightradar24"], ["elektronik", "elgiganten"], ["skrivare", "hp"], ["tax", "skatteverket"], ["cystem", "systembolaget"],
])("%s starts with %s", (q, id) => expect(ids(q)[0]).toBe(id));

test.each([
  ["dator", ["tinder", "hinge"]], ["lås", ["storytel", "bookbeat"]], ["säng", ["yousician", "smule"]], ["poker", ["sushiyama", "hawaiipoke"]],
  ["abort", ["photoroom", "moises"]], ["cat food", ["kitkat"]], ["orca", ["capture"]], ["swix", ["swish", "tinder"]], ["h&m", ["hemkop"]],
  ["fylm.ai", ["airbnb", "airalo"]], ["napkin ai", ["airbnb", "airalo"]], ["peace & love", ["tinder", "hinge"]], ["love street vintage", ["tinder"]],
  ["surf & turf", ["telia", "tele2"]], ["lords mobile", ["apple", "telia"]], ["rent camera", ["sssb", "hsb"]], ["hyra skidor", ["sssb", "qasa"]],
  ["guns of glory", ["callofduty", "leagueoflegends"]], ["ring light", ["ring", "pandora"]], ["company email", ["kjell"]], ["maria black", ["mariacasino", "inkclub"]],
  ["trans", ["sats", "nordicwellness"]], ["mattor", ["gauth", "wolframalpha"]], ["goland", ["legoland"]], ["noir", ["nordea", "nordvpn"]], ["ICA NARA MOLLAN", ["jallajalla"]],
  ["UBR* PENDING", ["pendla"]], ["klarna*asos", ["appleads", "appsflyer"]], ["malmö fbc", ["skanetrafiken", "sj"]], ["taxi umeå", ["taxistockholm"]], ["taxi malmö", ["taxistockholm"]],
  ["the past within", ["kungsornen", "barilla"]], ["google ai pro", ["sas", "ryanair"]], ["the fork", ["strepsils", "forklift"]], ["teams phone", ["spond", "apple"]],
])("%s does not show unrelated companies", (q, wrong) => expect(ids(q, 40).filter((id) => wrong.includes(id))).toEqual([]));

test.each([
  // The company that was typed stays first, whatever plain word follows it.
  ["sats faktura", "sats"], ["telia faktura", "telia"], ["hedvig prenumeration", "hedvig"], ["unionen medlemskap", "unionen"], ["preem kort", "preem"],
  // Well-known companies come before unknown apps of the wanted kind.
  ["dejting", "tinder"], ["gym", "sats"], ["hotell", "bookingcom"], ["öl", "systembolaget"], ["nyår", "systembolaget"], ["booking", "bookingcom"],
])("%s starts with %s in the subscription picker", (q, id) => expect(searchServices(q, ["subscriptions"])[0]!.id).toBe(id));

test.each([
  ["arc browser", "arcbrowser"], ["tåg", "sj"], ["3", "tre"], ["twitter", "xpremium"], ["stem", "steam"], ["käka ute", "mcdonalds"],
  ["steampowered.com", "steam"], ["x.com", "xpremium"], ["https://www.adobe.com/", "adobecreativecloud"], ["hinje", "hinge"],
  ["uppsala buss", "ul"], ["buss umeå", "umealokaltrafik"], ["ab bostaden", "bostadenumea"],
])("%s leads to %s", (q, id) => expect(ids(q)[0]).toBe(id));

test("the well-known of the wanted kind come first among the answers to a word", () =>
  expect(searchServices("hund", ["insurance"])[0]!.id).toBe("agria"));

test("everyday words for a bill find those who send it", () => {
  const kinds = (q: string) => searchServices(q).slice(0, 4).map((s) => s.category);
  for (const q of ["fibernät", "fiberavgift", "öppet stadsnät", "stadsnät"]) expect(kinds(q), q).toEqual(Array(4).fill("phone"));
  for (const q of ["hyreslägenhet", "kommunalt bostadsbolag", "hyra första hand"]) expect(kinds(q), q).toEqual(Array(4).fill("home"));
  expect(ids("ny cykel")).toEqual(ids("cykel"));
  expect(ids("lokal bank")).toContain("swedbank");
  for (const q of ["a-kassa avgift", "a-kasseavgift"]) expect(ids(q, 5), q).toEqual(ids("a-kassa", 5));
});

test("a name is found at once, also by another way to write it, and the wanted kind wins", async () => {
  expect(serviceNamed("Disney Plus")?.id).toBe("disneyplus");
  expect(serviceNamed("mcd")?.id).toBe("mcdonalds");
  expect(serviceNamed("burger")).toBeUndefined();
  expect(serviceNamed(" ")).toBeUndefined();
  const twice = services.filter((s, _, all) => all.some((other) => other !== s && other.name === s.name && other.category !== s.category));
  for (const s of twice) expect(serviceNamed(s.name, [s.category])?.category, s.name).toBe(s.category);
});

test("the search a person types in gives the same as the one on the page", async () => {
  const { found, good } = await findServices("netflix", ["subscriptions"]);
  expect(found).toEqual(searchServices("netflix", ["subscriptions"]));
  expect(good).toBeGreaterThan(0);
  expect((await findServices("")).found).toHaveLength(services.length);
});

test("no search word is explained twice", () => {
  const searches = guides.flatMap(([words]) => words.split(","));
  expect(searches.filter((word, i) => searches.indexOf(word) !== i)).toEqual([]);
});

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
}, 300_000); // reads thousands of files, which a slow or busy disk needs minutes for

// The live search.
const answer = (body: object, status = 200) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("live companies get a service, are asked for once, and keep private text on the device", async () => {
  answer({ brands: [{ id: "app:123", name: "Zzyzx", category: "transport" }] });
  const [first] = (await searchBrands("Zzyzx ")) as Service[];
  expect(first).toMatchObject({ id: "app:123", name: "Zzyzx", category: "transport" });
  expect(serviceById("app:123")).toBe(first);
  await searchBrands("zzyzx");
  for (const q of ["ab", "anna@example.com", "swish 0701234567", "070 123 45 67", "8501 01-1234"]) expect(await searchBrands(q)).toEqual([]);
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("a limited search says when to ask again, and waits until then", async () => {
  vi.useFakeTimers();
  answer({ error: "too_many" }, 429);
  const again = Date.now() + 60_000;
  expect(await searchBrands("one two")).toBe(again);
  expect(await searchBrands("three four")).toBe(again);
  expect(fetch).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(60_001);
  answer({ brands: [{ id: "app:5", name: "One Two", category: "other" }] });
  expect(await searchBrands("one two")).toHaveLength(1);
});

test("an offline search is quiet, and waits before it asks again", async () => {
  vi.useFakeTimers({ now: Date.now() + 120_000 });
  vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
  expect(await searchBrands("five six")).toEqual([]);
  expect(await searchBrands("seven eight")).toEqual([]);
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("3000 companies are searched at once", () => {
  const many = createCatalogue(Array.from({ length: 3000 }, (_, i): Entry =>
    [`c${i}`, `Company ${i} Name`, "food", "example.com", `alias${i},burger,hamburgare,pizza,mat,snabbmat`]));
  const started = performance.now();
  for (const q of ["bu", "burgers", "company 29", "xqzwvk"]) many.search(q);
  expect((performance.now() - started) / 4).toBeLessThan(50);
});
