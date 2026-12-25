import { signal } from "@preact/signals";

const swedish = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm" });

/** The day in Sweden as "YYYY-MM-DD", wherever the device is: the backend counts days and months the same way. */
export function dayString(offset = 0, now = new Date()): string {
  const day = new Date(swedish.format(now)); // midnight UTC, so that adding days never meets summer time
  day.setUTCDate(day.getUTCDate() + offset);
  return day.toISOString().slice(0, 10);
}

/** Today for what is on screen. The shell moves it on at midnight, so pages that read it draw again. */
export const today = signal(dayString());

/** "2026-12" and 1 to "2027-01". */
export function shiftMonth(ym: string, by: number): string {
  const [year, month] = ym.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, month - 1 + by)).toISOString().slice(0, 7);
}
