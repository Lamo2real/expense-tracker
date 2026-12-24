import { api } from "../lib/api";
import type { Category } from "../lib/types";

/** One row in `catalogue/<area>.ts`. The id is stored in user data: never rename it. Words are comma separated. */
export type Entry = [id: string, name: string, category: Category, domain: string, words: string];

export interface Service {
  id: string;
  name: string;
  /** Other ways to write the name. Search words such as "burger" are not here. */
  aliases: string[];
  category: Category;
  rank: number; // 0 is the most popular
}

/** Most popular first, mixing areas. The rest follow in the order of their file. */
const popular = [
  "netflix", "spotify", "chatgpt", "ica", "sl", "youtubepremium", "mcdonalds", "klarna", "swish", "claude",
  "maxburgers", "burgerking", "foodora", "ubereats", "boltfood", "wolt", "hm", "ikea", "zalando", "apple",
  "disneyplus", "hbomax", "viaplay", "tv4play", "icloud", "primevideo", "crunchyroll", "snapchatplus", "gemini",
  "tinder", "hinge", "uber", "bolt", "taxistockholm", "greensm", "cabonline", "lime", "voi", "coop", "willys",
  "lidl", "hemkop", "espressohouse", "waynescoffee", "pressbyran", "7eleven", "starbucks", "sats", "nordicwellness",
  "fitness24seven", "friskissvettis", "telia", "tele2", "telenor", "tre", "comviq", "hallon", "vimla", "halebop",
  "vattenfall", "eon", "tibber", "ellevio", "fortum", "if", "folksam", "trygghansa", "lansforsakringar", "hedvig",
  "vasttrafik", "skanetrafiken", "sj", "ul", "swedbank", "nordea", "seb", "handelsbanken", "csn", "revolut",
  "avanza", "nordnet", "sbab", "applemusic", "youtubemusic", "tidal", "skyshowtime", "appletv", "storytel",
  "bookbeat", "nextory", "podme", "audible", "playstationplus", "xboxgamepass", "nintendoswitchonline",
  "discordnitro", "twitch", "steam", "microsoft365", "googleone", "adobecreativecloud", "canva", "duolingo",
  "strava", "systembolaget", "apotea", "apotekhjartat", "vinted", "tradera", "shein", "temu", "amazon", "elgiganten",
  "webhallen", "sephora", "lyko", "kicks", "filmstaden", "ticketmaster", "airbnb", "sas", "ryanair", "hellofresh",
  "bahnhof", "dn", "aftonbladet", "svd", "expressen", "tiktok", "instagram", "bereal", "bumble", "badoo", "onlyfans",
  "patreon", "perplexity", "grok", "microsoftcopilot", "lovable", "cursor", "suno", "midjourney", "elevenlabs",
  "capcut", "picsart", "vsco", "notion", "teams", "outlook", "dropbox", "linkedin", "reddit", "telegram", "xpremium",
  "nordvpn", "expressvpn", "mullvad", "surfshark", "robloxpremium", "minecraftrealms", "fortnitecrew", "eafc",
  "callofduty", "counterstrike", "valorant", "leagueoflegends", "brawlstars", "clashroyale", "epicgames",
  "playstation", "xbox", "kfc", "subway", "dominos", "pizzahut", "pinchos", "sushiyama", "bastardburgers",
  "brodernas", "sibylla", "toogoodtogo", "thefork", "joeandthejuice", "redbull", "nocco", "celsius", "monsterenergy",
  "zyn", "velo", "snusbolaget", "hemmakvall", "mathem", "citygross", "linasmatkasse", "nike", "adidas", "zara",
  "asos", "ginatricot", "lindex", "weekday", "nakd", "nelly", "bershka", "uniqlo", "jdsports", "stadium", "sellpy",
  "plick", "boozt", "normal", "rituals", "bokadirekt", "cutters", "clasohlson", "jysk", "rusta", "jula", "biltema",
  "flyingtiger", "netonnet", "power", "inet", "kjell", "samsung", "legoinsiders", "easypark", "parkster", "circlek",
  "okq8", "preem", "korkortonline", "vr", "flixbus", "arlandaexpress", "norwegian", "ving", "tui", "bookingcom",
  "momondo", "postnord", "dhl", "instabox", "budbee", "paypal", "lunar", "wise", "lysa", "coinbase", "bankid", "stc",
  "actic", "gymshark", "lifesum", "myfitnesspal", "flo", "1177", "kry", "mindler", "folktandvarden", "synsam",
  "specsavers", "headspace", "calm", "github", "shopify", "vercel", "udemy", "quizlet", "kahoot",
  "studentlitteratur", "akademibokhandeln", "adlibris", "bokus", "studentkortet", "mecenat", "sssb", "hsb", "qasa",
  "blocket", "hemnet", "unionen", "kommunal", "akademikernasakassa", "agria", "lassie", "zooplus", "arken",
  "gronalund", "liseberg", "nordiskfilmbio", "svtplay", "soundcloud", "podimo", "discoveryplus", "f1tv",
  "svenskaspel", "atg", "porsche", "tesla", "volvocars", "popmart", "unicef", "cancerfonden", "airalo",
  "skatteverket",
];

const categoryWords: Partial<Record<Category, string>> = {
  home: "boende,bostad,hem,home,housing",
  electricity: "el,elbolag,electricity",
  water: "vatten,water",
  heating: "värme,heating",
  loans: "lån,bank,loan,lender",
  subscriptions: "abonnemang,prenumeration,subscription",
  food: "mat,food",
  transport: "resor,transport,travel",
  insurance: "försäkring,insurance",
  phone: "mobil,telefon,internet,bredband,phone,mobile,broadband",
  health: "hälsa,health",
  family: "familj,barn,family,kids",
  fun: "nöje,fun",
  savings: "sparande,savings",
};

/** "Wayne's Coffee" to "waynes coffee", "Hemköp" to "hemkop". */
const plain = (text: string) =>
  text
    .toLowerCase()
    .replaceAll("ø", "o")
    .replaceAll("æ", "ae")
    .normalize("NFD")
    .replace(/[\u0300-\u036f.'’´`+!]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** The same without spaces, to compare whole names: "Disney Plus" and "disneyplus". */
export const compact = (text: string) => plain(text).replaceAll(" ", "");

/** Drops Swedish and English endings, so that "burgers", "burgare" and "burger" are one word. */
const stem = (word: string) =>
  word.replace(/(?<=\w{3})s$/, "").replace(/(?<=\w{3})(arna|erna|orna|are|ar|er|or|en|et|e|a)$/, "");

/** Whether one wrong, missing, extra or swapped letter turns `q` into `word`, or into its start when `q` is long. */
function nearly(q: string, word: string): boolean {
  if (word.length < q.length - 1 || (q.length < 6 && word.length > q.length + 1)) return false;
  let i = 0;
  while (i < q.length && q[i] === word[i]) i++;
  const rest = q.slice(i);
  return word.startsWith(rest.slice(1), i + 1)
    || word.startsWith(rest, i + 1)
    || word.startsWith(rest.slice(1), i)
    || (rest.length > 1 && word.startsWith(rest[1]! + rest[0]! + rest.slice(2), i));
}

/** Terms as "| max | max burgers |": " bur" finds the start of any word and "| max |" a whole term. */
const joined = (terms: string[]) => `| ${terms.join(" | ")} |`;
const spellings = (text: string) => [...new Set([plain(text), compact(text)])].filter(Boolean);

const COMMON = 3; // a word shared by this many companies says what they do, not who they are
const FEW = 3; // with fewer results than this, look for typing mistakes

export function createCatalogue(entries: Entry[]) {
  const rows = new Map<string, { name: string; category: Category; words: string }>();
  for (const [id, name, category, , words] of entries) {
    const first = rows.get(id);
    if (first) first.words += `,${words}`;
    else rows.set(id, { name, category, words });
  }

  const position = new Map(popular.map((id, i) => [id, i]));
  const place = (id: string) => position.get(id) ?? popular.length;
  const sorted = [...rows].sort(([a], [b]) => place(a) - place(b)); // stable, so files keep their order

  const terms = sorted.map(([, { words }]) => words.split(",").flatMap(spellings));
  const uses = new Map<string, number>();
  for (const list of terms) for (const word of new Set(list.map(stem))) uses.set(word, (uses.get(word) ?? 0) + 1);

  const index = sorted.map(([id, { name, category }], rank) => {
    const names = spellings(name);
    const whole = compact(name);
    const own = terms[rank]!.filter((term) => uses.get(stem(term))! < COMMON);
    const meanings = [
      ...terms[rank]!.filter((term) => uses.get(stem(term))! >= COMMON),
      ...(categoryWords[category]?.split(",").map(plain) ?? []),
    ];
    const aliases = own.filter((term) => {
      const other = compact(term);
      return other.length > 1 && (other.startsWith(whole) || whole.startsWith(other) || (other.length > 3 && nearly(other, whole)));
    });
    const service: Service = { id, name, aliases, category, rank };
    return { service, name: joined(names), alias: joined(own), meaning: joined(meanings), stems: joined(meanings.map(stem)) };
  });

  const services = index.map((row) => row.service);
  const byId = new Map(services.map((s) => [s.id, s]));

  /**
   * Whole name, whole alias, start of a name word or a whole meaning word, start of an alias, start of a meaning word,
   * all words somewhere, inside a name, and last one typing mistake. Popular first within each.
   */
  function tiersOf(query: string): Service[][] {
    const q = plain(query);
    const tiers: Service[][] = Array.from({ length: 8 }, () => []);
    if (!q && query.trim()) return tiers;
    const whole = `| ${q} |`, start = ` ${q}`, root = `| ${stem(q)} |`;
    const words = q.split(" ").map((word) => ` ${word}`);

    const tier = ({ service, name, alias, meaning, stems }: (typeof index)[number]): number => {
      if (!q || name.includes(whole)) return 0;
      if (alias.includes(whole)) return 1;
      // One or two letters fit very many companies, so whole words such as "ai" and "el", and the well-known, come first.
      if (q.length < 3 && meaning.includes(whole)) return 0;
      if (q.length < 3 && position.has(service.id) && (name.includes(start) || alias.includes(start))) return name.includes(start) ? 1 : 2;
      if (name.includes(start) || stems.includes(root)) return 2;
      if (alias.includes(start)) return 3;
      if (meaning.includes(start)) return 4;
      if (words.length > 1 && words.every((w) => name.includes(w) || alias.includes(w) || meaning.includes(w))) return 5;
      return q.length > 2 && (name.includes(q) || alias.includes(q)) ? 6 : -1;
    };
    for (const row of index) tiers[tier(row)]?.push(row.service);

    if (q.length > 3 && tiers.reduce((sum, list) => sum + list.length, 0) < FEW) {
      const seen = new Set(tiers.flat());
      const joinedQuery = q.replaceAll(" ", "");
      const close = (text: string) => text.split(/[ |]+/).some((word) => word && nearly(joinedQuery, word));
      for (const { service, name, alias } of index) {
        if (!seen.has(service) && (close(name) || close(alias))) tiers[7]!.push(service);
      }
    }
    return tiers;
  }

  function search(query: string, kinds: Category[] = []): Service[] {
    const wanted = (s: Service) => kinds.includes(s.category);
    return tiersOf(query).flatMap((list) => [...list.filter(wanted), ...list.filter((s) => !wanted(s))]);
  }

  /** How many hits start with what was typed or mean it; letters inside a name and typing mistakes do not count. */
  const countGoodHits = (query: string) => tiersOf(query).slice(0, 6).flat().length;

  return { services, byId, search, countGoodHits };
}

const files = import.meta.glob<Entry[]>(["./catalogue/*.ts", "!./catalogue/*.test.ts"], { eager: true, import: "default" });
const catalogue = createCatalogue(Object.values(files).flat());

/** Every company, most popular first. */
export const services = catalogue.services;

/** Finds companies by name, alias or meaning. An empty search gives all. `kinds` go first among equally good hits. */
export const searchServices = catalogue.search;
export const countGoodHits = catalogue.countGoodHits;

// Companies outside the catalogue, found in the App Store. Their ids are "app:<number>".
const live = new Map<string, Service>();

export const serviceById = (id: string | null): Service | undefined =>
  id ? catalogue.byId.get(id) ?? live.get(id) : undefined;

type Brand = Pick<Service, "id" | "name" | "category">;

/** Makes a company from the live search known to `serviceById`, also when it comes from a saved cost. */
export function rememberBrand({ id, name, category }: Brand): Service {
  const known = live.get(id);
  if (known) return known;
  const service = { id, name, category, aliases: [], rank: Infinity };
  live.set(id, service);
  return service;
}

/** The catalogue's own entry for an app called "Foodora" or "Foodora Sverige". */
function inCatalogue(name: string): Service | undefined {
  const wanted = compact(name.replace(/\s+(app|se|sverige|sweden)$/i, ""));
  return catalogue.search(name.replace(/\s+(app|se|sverige|sweden)$/i, ""))
    .find((s) => [s.name, ...s.aliases].some((other) => compact(other) === wanted));
}

const PAUSE_MS = 60_000;
const answers = new Map<string, Promise<Service[]>>();
let pausedUntil = 0;

/** Asks our server about companies the catalogue does not have. Offline or limited gives no results, never an error. */
export function searchBrands(query: string): Promise<Service[]> {
  const q = query.trim().replace(/\s+/g, " ").toLowerCase();
  // People also write their own names here: those with an address or a long number stay on the device.
  if (q.length < 3 || q.length > 40 || /@|\d{5}/.test(q) || Date.now() < pausedUntil) return Promise.resolve([]);
  let answer = answers.get(q);
  if (!answer) {
    answer = api.get<{ brands: Brand[] }>(`/api/brands?q=${encodeURIComponent(q)}`).then(
      ({ brands }) => [...new Set(brands.map((brand) => inCatalogue(brand.name) ?? rememberBrand(brand)))],
      () => {
        answers.delete(q);
        pausedUntil = Date.now() + PAUSE_MS;
        return [];
      },
    );
    answers.set(q, answer);
  }
  return answer;
}
