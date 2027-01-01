import { compact, findServices, serviceNamed, type Service } from "../../data/services";
import { type Payment, readPayment } from "../../lib/payment";
import type { Category, Purchase, Waiting } from "../../lib/types";
import { buyCategory } from "../add/logic";

/** What was bought. A null category means that the person must choose. */
export type Match = Pick<Purchase, "name" | "service"> & { category: Category | null };

type Shop = Pick<Payment, "name" | "written" | "person">;

// Words for a kind of place. Longer Swedish words end with them: "stadskafé", "kvarterskrogen". "kaf" is a name cut short by the bank.
const VENUES: [Category, RegExp][] = [
  ["food", /^(?:kaf|bar|baren|pub|puben|grill|grillen|burger|burgers|livs|.*(?:kafe|cafe|caffe|coffee|kaffe|konditori|bageri|restaurang|restaurant|krog|bistro|pizzeria|sushi|kebab|kiosk)(?:e?[nt])?)$/],
  ["health", /^.*(?:apotek|frisor|salong|tandlakare|tandvard)(?:e?[nt])?$/],
  ["transport", /^(?:taxi|bensin|.*parkering(?:en)?)$/],
  ["fun", /^(?:bio|biografen|.*nattklubb(?:en)?|.*biljett(?:er)?)$/],
];
const SHORT_NAMES = new Set(["ica", "sl", "sj", "hm", "max", "kfc", "st1", "sas", "xxl", "tui", "nk", "oob", "eon"]);
// Also ordinary words, so only as the whole name: "MIO RAMEN" is not the furniture shop.
const SHORT_ALONE = new Set(["cos", "voi", "mio", "ul"]);

const venue = (word: string) => VENUES.find(([, words]) => words.test(compact(word)))?.[0] ?? null;

/** "BAREN I HORNET" to "Baren I Hornet". A name with small letters is left alone. */
const readable = (name: string) =>
  name === name.toUpperCase() ? name.replace(/\p{L}{3,}/gu, (word) => word[0] + word.slice(1).toLowerCase()) : name;

/** Nothing is left of a name in other letters than ours when it is compacted. */
const sameName = (a: string, b: string) => (compact(a) ? compact(a) === compact(b) : a === b);

const newest = (purchases: Purchase[], same: (purchase: Purchase) => boolean) =>
  purchases.filter(same).reduce<Purchase | undefined>((last, p) => (last && last.date > p.date ? last : p), undefined);

/** The company with this name, then with one last word less at a time: "WILLYS OREBRO VASTHA" is Willys. */
function companyOf({ name, written }: Shop, place: Category | null): Service | undefined {
  const words = written.replace(/^(?:maxi|stora) (?=ica|coop)/i, "").split(" ");
  const shorter = words.map((_, i) => words.slice(0, words.length - i).join(" "));
  for (const part of new Set([written, ...shorter, name])) {
    const whole = part === written || part === name;
    const short = SHORT_NAMES.has(compact(part)) || (whole && SHORT_ALONE.has(compact(part)));
    const known = short || compact(part).length >= 4 ? serviceNamed(part) : undefined;
    const itself = known && compact(known.name) === compact(part);
    // "CAFE" is also a magazine, but "APOTEKET" is the pharmacy.
    if (part === name && place && !name.includes(" ") && !(itself && buyCategory(known.category) === place)) break;
    // Only the whole name may be another way to write it: "Swedish House" is not SwedishPod101.
    if (known && !short && !whole && !itself) continue;
    // "Next Door Café" is a café, not the clothes shop Next.
    if (known && (whole || !place || buyCategory(known.category) === place)) return known;
  }
  // "APPLE.COM/BILL" is Apple, but "CAFE.SE" is not the magazine.
  const site = /^(.+?)\.(?:com|se|eu|net|ai)(?:\/|$)/i.exec(name)?.[1];
  if (!site || (compact(site).length < 4 && !SHORT_NAMES.has(compact(site)))) return undefined;
  const known = serviceNamed(site);
  const kind = place ?? venue(site);
  return known && (!kind || buyCategory(known.category) === kind) ? known : undefined;
}

/** Finds the category and the logo. What the person chose for the same shop last time wins. */
export async function matchPayment(payment: Shop, purchases: Purchase[]): Promise<Match> {
  const { name, written, person } = payment;
  if (person || !name) return { name, service: null, category: null };

  const before = newest(purchases, (p) => [name, written].some((shop) => sameName(shop, p.name)));
  if (before) return { name: before.name, service: before.service, category: before.category };

  const place = name.split(" ").map(venue).find((category) => category !== null) ?? null;
  await findServices(name); // until the search is ready, only names written exactly so are known
  const company = companyOf(payment, place);
  if (!company) return { name: readable(name), service: null, category: place };
  const chosen = newest(purchases, (p) => p.service === company.id)?.category;
  return { name: company.name, service: company.id, category: chosen ?? buyCategory(company.category) ?? place };
}

/** With the bank's own word for the kind of shop, when Kolla does not know it. */
export async function matchItem(item: Waiting, purchases: Purchase[]): Promise<Match> {
  const match = await matchPayment(readPayment(item), purchases);
  return { ...match, category: match.category ?? item.category ?? null };
}
