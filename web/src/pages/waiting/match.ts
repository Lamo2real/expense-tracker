import { compact, findServices, serviceNamed, type Service } from "../../data/services";
import type { Payment } from "../../lib/payment";
import type { Category, Purchase } from "../../lib/types";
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
const SHORT_NAMES = new Set(["ica", "sl", "sj", "hm", "max", "kfc", "st1"]);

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
    if (part === name && place && !name.includes(" ")) break; // "CAFE" is also a magazine
    const short = SHORT_NAMES.has(compact(part));
    const known = short || compact(part).length >= 4 ? serviceNamed(part) : undefined;
    // Only the whole name may be another way to write it: "Swedish House" is not SwedishPod101.
    if (known && !short && part !== written && part !== name && compact(known.name) !== compact(part)) continue;
    // "Next Door Café" is a café, not the clothes shop Next.
    if (known && (part === written || part === name || !place || buyCategory(known.category) === place)) return known;
  }
  return undefined;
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
