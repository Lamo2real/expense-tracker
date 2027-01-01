import { api } from "./api";
import { refresh, state } from "./store";

const KEY = "kolla-bank";
const REST_MS = 60 * 60_000; // the server asks each bank every sixth hour at most

export interface FromBank { code: string | null; state: string | null; error: string | null }

/** The bank sends the person back to /bank?code=... It is kept until they are signed in, which they may not be in this browser. */
export function keepAnswer(url: URL | Location = location): void {
  if (url.pathname !== "/bank") return;
  const said = new URLSearchParams(url.search);
  const answer: FromBank = { code: said.get("code"), state: said.get("state"), error: said.get("error") };
  sessionStorage.setItem(KEY, JSON.stringify(answer));
}

export function readAnswer(): FromBank | null {
  const kept = sessionStorage.getItem(KEY);
  return kept ? (JSON.parse(kept) as FromBank) : null;
}

export const forgetAnswer = () => sessionStorage.removeItem(KEY);

export const hasEnded = (until: number) => until * 1000 <= Date.now();

let asked = 0;
/** Fetches new purchases in the background. Returns how many came. */
export async function syncBanks(now = false): Promise<number> {
  if (!now && (!state.value?.banks?.some((bank) => !hasEnded(bank.until)) || Date.now() - asked < REST_MS)) return 0;
  asked = Date.now();
  const { new: count } = await api.post<{ new: number }>("/api/banks/sync", {});
  if (count > 0 || now) await refresh();
  return count;
}
