/** Searches outside the page's own thread, so that typing never waits for ten thousand companies. */
import { createCatalogue, type Source } from "./search";
import type { Category } from "./types";

export interface Question { id: number; query: string; kinds: Category[] }
export interface Answer { id: number; ranks: number[]; good: number }
export interface Ready { spellings: Map<string, number[]>; aliases: string[][] }

const QUIET_MS = 300;

let catalogue: ReturnType<typeof createCatalogue>;
let quiet: ReturnType<typeof setTimeout>;

// The companies come first, from the page that already has them, then one question at a time.
addEventListener("message", ({ data }: MessageEvent<Source | Question>) => {
  if ("entries" in data) {
    catalogue = createCatalogue(data);
    postMessage({ spellings: catalogue.spellings, aliases: catalogue.services.map((s) => s.aliases) } satisfies Ready);
  } else {
    const ranks = catalogue.search(data.query, data.kinds).map((s) => s.rank);
    postMessage({ id: data.id, ranks, good: catalogue.countGoodHits(data.query) } satisfies Answer);
  }
  clearTimeout(quiet);
  quiet = setTimeout(() => catalogue.prepare(), QUIET_MS);
});
