import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { compact, findServices, searchBrands, searchServices, serviceById, serviceNamed, type Service } from "../../data/services";
import type { Category, RecurringInput } from "../../lib/types";

const FEW = 5; // with fewer good hits than this in the catalogue, ask the live search too
const WAIT_MS = 800; // long enough for a slow typist: the server takes only a few searches a minute

interface Hits { q: string; found: Service[]; good: number }

/** Also for a name of several words that nobody in the catalogue has: "Sushi House" finds many who sell sushi, but not that one. */
export const shouldAskLive = ({ q, good }: Hits) => good < FEW || (/\s/.test(q) && !serviceNamed(q));

/**
 * Hits from the catalogue, a moment after each letter. Until they come the last ones stay, or the companies whose name
 * begins so, and `waiting` is true. When they are few, more companies follow in `live`, to be shown below them.
 * Only one with exactly the name that was typed goes first in `found`. `looking` is true until the live search has answered.
 * Without `asks` there is no live search, so the name stays on the device.
 */
export function useCompanies(query: string, kinds: Category[], asks = true): { found: Service[]; live: Service[]; waiting: boolean; looking: boolean } {
  const q = query.trim();
  const kindsKey = kinds.join();
  const all = useMemo(() => searchServices("", kinds), [kindsKey]);
  const [hits, setHits] = useState<Hits | null>(null);
  const [live, setLive] = useState<Service[]>([]);
  const [answered, setAnswered] = useState("");
  const turn = useRef(Promise.resolve());
  const waiting = q !== "" && hits?.q !== q;

  useEffect(() => {
    if (!q) return setHits(null);
    let current = true;
    // One search at a time, so that only the newest text is searched when typing is faster than the answers.
    turn.current = turn.current.then(async () => {
      if (!current) return;
      const answer = await findServices(q, kinds);
      if (current) setHits({ q, ...answer });
    });
    return () => {
      current = false;
    };
  }, [q, kindsKey]);

  useEffect(() => {
    if (!q) return setLive([]);
    // While the next letter is on its way, companies that still fit stay where they are.
    setLive((before) => before.filter((s) => compact(s.name).includes(compact(q))));
    if (hits?.q !== q) return;
    if (!asks || !shouldAskLive(hits)) return setLive([]);
    return askLive(q, (brands) => {
      setLive(brands);
      setAnswered(q);
    });
  }, [q, hits, asks]);

  return useMemo(() => {
    if (!q) return { found: all, live: [], waiting, looking: false };
    const found = hits?.found ?? all.filter((s) => s.name.toLowerCase().startsWith(q.toLowerCase()));
    const looking = asks && !waiting && hits !== null && shouldAskLive(hits) && answered !== q;
    return { ...joinLive(q, found, live), waiting, looking };
  }, [q, all, hits, live, waiting, answered, asks]);
}

/** Asks the live search a moment after the last letter, and again when the server was busy. The returned function stops it. */
export function askLive(q: string, give: (brands: Service[]) => void): () => void {
  let current = true;
  const ask = async () => {
    const answer = await searchBrands(q);
    if (!current) return;
    if (typeof answer === "number") timer = setTimeout(ask, answer - Date.now());
    else give(answer);
  };
  let timer = setTimeout(ask, WAIT_MS);
  return () => {
    current = false;
    clearTimeout(timer);
  };
}

/** Puts a live company before the catalogue when only it has exactly the typed name. */
export function joinLive(query: string, found: Service[], live: Service[]): { found: Service[]; live: Service[] } {
  const exact = (s: Service) => compact(s.name) === compact(query);
  const more = live.filter((s) => !found.includes(s));
  const first = found.some(exact) ? undefined : more.find(exact);
  return first ? { found: [first, ...found], live: more.filter((s) => s !== first) } : { found, live: more };
}

const BEST = 6;
const PER_CATEGORY = 6;

export interface Group { category: Category | null; companies: Service[] }

/** The best hits first (category null), then the others by category. */
export function groupCompanies(found: Service[]): Group[] {
  const groups = new Map<Category | null, Service[]>();
  found.forEach((service, i) => {
    const key = i < BEST ? null : service.category;
    const group = groups.get(key) ?? [];
    if (key === null || group.length < PER_CATEGORY) group.push(service);
    groups.set(key, group);
  });
  return [...groups].map(([category, companies]) => ({ category, companies }));
}

/** The company a typed name means, when it is exactly its name or another way to write it. */
export const companyNamed = serviceNamed;

/**
 * Whether adding the typed name itself goes before the companies: when none in the catalogue has it, also not as a part of
 * its own, and they are too many to see past. A few guesses are often a misspelled company ("netflic"), so they stay first.
 * Live companies do not count: they come later, and the row must not move under a finger.
 */
export function ownGoesFirst(name: string, found: Service[]): boolean {
  const guesses = found.filter((s) => !s.id.startsWith("app:"));
  return (!guesses.length || guesses.length >= FEW)
    && !companyNamed(name) && !guesses.some((s) => compact(s.name).includes(compact(name)));
}

/** What a subscription or bill can be. */
export const recurringKinds: Category[] = [
  "home", "electricity", "water", "heating", "subscriptions", "phone", "insurance", "transport",
  "food", "health", "family", "fun", "savings", "other",
];

/** A cost known only by its typed name, with the company it means. */
export function costNamed(name: string): Pick<RecurringInput, "name" | "category" | "service"> {
  const company = companyNamed(name, recurringKinds);
  if (!company) return { name, category: "other", service: null };
  return { name: company.name, category: recurringKinds.includes(company.category) ? company.category : "other", service: company.id };
}

/** The name after choosing a company: its own, unless the person already wrote more, as in "Netflix mamma". */
export function nameWith(name: string, company: Service): string {
  const [typed, own] = [compact(name), compact(company.name)];
  return typed !== own && typed.includes(own) ? name : company.name;
}

/** The name to save: "ica" with ICA's logo becomes "ICA". Anything else the person wrote is left alone. */
export function savedName(name: string, service: string | null): string {
  const company = serviceById(service);
  const same = company && (compact(name) === compact(company.name) || companyNamed(name, [company.category]) === company);
  return same ? company.name : name;
}

/** Keeps the logo while the name still says the company: "Netflix" to "Netflix mamma". */
export function serviceFor(name: string, current: string | null, kinds: Category[]): string | null {
  const known = serviceById(current);
  if (known && compact(name).includes(compact(known.name))) return known.id;
  return companyNamed(name, kinds)?.id ?? null;
}
