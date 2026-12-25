import { parseAmount } from "../ui/amount";
import type { Waiting } from "./types";

export interface Payment {
  amount: number | null; // öre, null when the person must type it
  foreign: string | null; // as written, "12,50 €", when there are no kronor
  name: string; // the shop, "" when it is not known
  written: string; // the same before towns and numbers were taken off, which a few shops have in their names: "Gröna Lund"
  person: boolean; // sent with Swish, so the name can be a friend's
  /** Why it does not look like something bought. */
  skip: null | "refund" | "incoming" | "declined" | "later" | "code" | "balance";
}

const MAX_NAME = 60; // as in the add form

const NUMBER = String.raw`\d{1,3}(?:[ .,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?`;
const ABROAD = String.raw`EUR|USD|GBP|NOK|DKK|CHF|PLN|TRY|CZK|HUF|ISK|JPY|THB|US\$|[$€£¥]`;
const MONEY = new RegExp(
  String.raw`(?<![\d.,])(?:(?<before>SEK|${ABROAD}) ?[-+]?(?<n1>${NUMBER})|(?:[-+] ?)?(?<n2>${NUMBER}) ?(?<after>SEK|kr|:-|${ABROAD}))(?![\d\p{L}])`, "giu");
const BALANCE = String.raw`saldo|balance|disponibelt|tillgängligt|kvar|available|spent today|spenderat i ?dag`;
const BALANCE_BEFORE = new RegExp(String.raw`(?:${BALANCE})(?: belopp| på kontot| credit)?\s*:?\s*$`, "i");
/** Stands where a sum was, so that the words around it can be read. */
const SUM = "¤";

const SKIP = [
  ["code", /engångskod|verifieringskod|säkerhetskod|din kod|passcode|one-time|to verify|verifiera|godkänn/i],
  ["declined", /nekad|nekat|avvisa|misslyckad|medges ej|gick inte igenom|makulera|declined|failed|reverted|afvist|mislykkedes/i],
  ["refund", /återbetal|återköp|\bretur\b|refund/i],
  ["incoming", /du har fått|du fick|mottagit|insättning|insatt|\blön\b|har skickat|swishat dig|received|sent you|topped up/i],
  ["later", /förfaller|kommer att dras|påminnelse|betalningsförfrågan|begär|will be charged|is due/i],
] as const;

/** Words that say what the message is, or who sent it, and never where something was bought. */
const NO_SHOP = new RegExp(String.raw`^(?:revolut|klarna|swish|swedbank|seb|nordea|handelsbanken|danske bank|ica banken|länsförsäkringar|`
  + String.raw`lunar|northmill|amex|american express|google (?:wallet|pay)|apple pay|wallet|plånbok|(?:nytt |ditt )?(?:kort)?köp|notis|betaling|betalning|`
  + String.raw`payment|purchase|transaktion|transaction|reserver|återbetalning|återköp|retur$|refund|insättning|lön$|nekat|declined|saldo|balance)`
  + String.raw`|\b(?:visa|mastercard|maestro|konto|kontot|kort|kortet|card|account)\b`, "i");

const FROM_PROVIDER = /^(?:i?zettle_?|iz|sumup|paypal|klarna|k|google|sq|vipps|nyx)\s*\*\s*/i;
const TOWNS = new Set((
  "stockholm göteborg gothenburg malmö uppsala lund umeå örebro solna sundbyberg helsingborg linköping norrköping västerås jönköping "
  + "borås gävle sundsvall eskilstuna halmstad växjö karlstad södertälje täby nacka huddinge kista trollhättan luleå östersund kalmar "
  + "falun skövde kristianstad karlskrona uddevalla varberg visby mölndal partille kungsbacka lidingö sollentuna norrtälje nyköping"
).split(" ").map(plain));

function plain(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

function shopOnly(name: string) {
  let shop = name.trim();
  while (FROM_PROVIDER.test(shop)) shop = shop.replace(FROM_PROVIDER, "");
  return shop;
}

/** "ZETTLE_*KVARTERETS KAFÉ 412 STOCKHOLM" to "KVARTERETS KAFÉ". Empty when only the payment company is known. */
export function cleanShop(name: string): string {
  let shop = shopOnly(name);
  for (let before = ""; shop !== before;) {
    before = shop;
    shop = shop.replace(/[\s.,;:!-]+$/, "").replace(/\s+kl\.? ?\d.*$/i, "").replace(/[\s,]+(?:se|swe|sweden|sverige|#?\d{2,})$/i, "");
    const last = /[\s,]+(\S+)$/.exec(shop);
    if (last && TOWNS.has(plain(last[1]!))) shop = shop.slice(0, last.index);
  }
  return shop.slice(0, MAX_NAME);
}

interface Sum { ore: number | null; kronor: boolean; plus: boolean; text: string }

/** Takes the sums out of a text, without what is left on the account. */
function takeSums(text: string): { rest: string; sums: Sum[]; balance: boolean } {
  const sums: Sum[] = [];
  let balance = new RegExp(BALANCE, "i").test(text);
  const rest = text.replace(MONEY, (whole, ...more) => {
    const { before, after, n1, n2 } = more.at(-1) as Record<string, string | undefined>;
    const earlier = text.slice(0, more.at(-3) as number);
    if (BALANCE_BEFORE.test(earlier)) return "";
    const number = (n1 ?? n2)!;
    let ore = parseAmount(number);
    if (ore === 0) return "";
    let shop = "";
    // "COOP 412 125 kr" can be shop 412 and 125 kr, so the person must say.
    if (/^\d{2,3} \d{3}/.test(number) && !before && /\p{Lu}[\p{L}&'-]*\s*$/u.test(earlier) && !NO_SHOP.test(/\S+\s*$/.exec(earlier)![0])) {
      ore = null;
      shop = " ";
    }
    sums.push({ ore, kronor: /^(?:SEK|kr|:-)$/i.test((before ?? after)!), plus: /^\+|^\D+\+/.test(whole), text: whole.replace(/^[-+ ]+/, "") });
    return `${shop}${SUM}`;
  });
  return { rest, sums, balance };
}

const END = String.raw`(?=\s+(?:med|with|den|kl\.?)\s|\s+(?:SEK\s+)?(?:${BALANCE})|[\s,.:!]*(?:${SUM}|\n|$)|\.\s)`;
const PLACES = ["hos|vid|at", "till|to", "på"].map((words) =>
  new RegExp(String.raw`(?:^|\s)(?:${words})\s+(?!ditt|din|your|kort)([^\s${SUM}].*?)${END}`, "iu"));

/** The shop as written in a notification. */
function shopIn(title: string, text: string): string {
  if (title && !title.includes(SUM) && !NO_SHOP.test(title)) return title;
  for (const place of PLACES) {
    const found = place.exec(text)?.[1];
    if (found) return found;
  }
  const good = (part: string) => /^[\p{Lu}\d]/u.test(part) && /\p{L}/u.test(part) && !NO_SHOP.test(part);
  const parts = (piece: string) => piece.split(/\n|\.\s/).map((part) => part.trim());
  const [first = "", ...after] = text.split(SUM);
  // The words just before a sum are a sentence, not a shop.
  const lines = first.split("\n").slice(0, after.length ? -1 : undefined);
  const bought = /(?:^|\s)köp\s+(\S.*)$/iu.exec(first)?.[1]?.trim() ?? "";
  return [...after.flatMap(parts), bought, ...lines.map((line) => line.trim())].find(good) ?? "";
}

/** Reads what the phone sent. A guess for the person to check: it is never saved without a tap. */
export function readPayment({ from, title, text }: Pick<Waiting, "from" | "title" | "text">): Payment {
  const tidy = (words: string) =>
    words.replace(/[\u00a0\u202f\t ]+/g, " ").replaceAll("−", "-").replace(/[\p{Extended_Pictographic}\ufe0f]/gu, "").replace(/ {2,}/g, " ").trim();
  const [head, body] = [tidy(title), tidy(text)];
  const top = takeSums(head);
  const main = takeSums(body);
  const sums = [...top.sums, ...main.sums];
  const kronor = sums.filter((sum) => sum.kronor);
  // "Updated from 1 kr to 4 kr" costs 4 kr.
  const changed = new RegExp(`(?:from|från) ${SUM} (?:to|till) ${SUM}`, "i").test(main.rest);
  const sum = kronor.at(changed ? -1 : 0);
  const money = { amount: sum?.ore ?? null, foreign: sum ? null : sums[0]?.text ?? null };
  if (from === "tap") return { ...money, name: cleanShop(head), written: shopOnly(head), person: false, skip: null };

  const shop = shopIn(top.rest, main.rest);
  // The words of a shop's own name say nothing about the payment: "Retur Café".
  const words = `${top.rest}\n${main.rest}`.replace(shop, "");
  const person = /swish/i.test(words);
  const skip = SKIP.find(([, pattern]) => pattern.test(words))?.[0]
    ?? (sums.some((s) => s.plus) ? "incoming" : !sums.length && (top.balance || main.balance) ? "balance" : null);
  return { ...money, name: person ? shop.slice(0, MAX_NAME) : cleanShop(shop), written: shopOnly(shop), person, skip };
}
