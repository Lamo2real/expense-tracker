import { signal } from "@preact/signals";

const two = (n: number) => String(n).padStart(2, "0");

/** The local calendar day as "YYYY-MM-DD", never UTC: at 00:30 "today" must still be today. */
export function dayString(offset = 0, now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** Today for what is on screen. The shell moves it on at midnight, so pages that read it draw again. */
export const today = signal(dayString());

/** "2026-12" and 1 to "2027-01". */
export function shiftMonth(ym: string, by: number): string {
  const [year, month] = ym.split("-").map(Number) as [number, number];
  return dayString(0, new Date(year, month - 1 + by, 1)).slice(0, 7);
}
