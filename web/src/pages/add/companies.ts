import { useEffect, useMemo, useState } from "preact/hooks";
import { compact, countGoodHits, searchBrands, searchServices, serviceById, type Service } from "../../data/services";
import type { Category } from "../../lib/types";

const FEW = 5; // with fewer good hits than this in the catalogue, ask the live search too
const WAIT_MS = 350;

/** Hits from the catalogue at once. When they are few, more companies follow in `live`, to be shown below them. */
export function useCompanies(query: string, kinds: Category[]): { found: Service[]; live: Service[] } {
  const q = query.trim();
  const found = useMemo(() => searchServices(q, kinds), [q, kinds.join()]);
  const [live, setLive] = useState<Service[]>([]);
  const ask = useMemo(() => q !== "" && countGoodHits(q) < FEW, [q]);

  useEffect(() => {
    if (!ask) return setLive([]);
    let current = true;
    const timer = setTimeout(async () => {
      const brands = await searchBrands(q);
      if (current) setLive(brands);
    }, WAIT_MS);
    // While the next letter is on its way, companies that still fit stay where they are.
    setLive((before) => before.filter((s) => compact(s.name).includes(compact(q))));
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [q, ask]);

  return { found, live: ask ? live.filter((s) => !found.includes(s)) : [] };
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
export function companyNamed(name: string, kinds: Category[]): Service | undefined {
  const wanted = compact(name);
  if (!wanted) return undefined;
  return searchServices(name, kinds).find((s) => [s.name, ...s.aliases].some((other) => compact(other) === wanted));
}

/** Keeps the logo while the name still says the company: "Netflix" to "Netflix mamma". */
export function serviceFor(name: string, current: string | null, kinds: Category[]): string | null {
  const known = serviceById(current);
  if (known && compact(name).includes(compact(known.name))) return known.id;
  return companyNamed(name, kinds)?.id ?? null;
}
