import type { Band, Level, OwnerMonth, OwnerStats } from "../../lib/types";

export type View = "new" | "using";
export type Span = "6" | "12" | "all";
/** Why a month has no range. */
export type Reason = Exclude<OwnerMonth["returning"], Band>;
export type Range = Pick<Band, "low" | "high">;

export const SHORT_SPAN = 6;

/** The newest months. */
export function inSpan(months: OwnerMonth[], span: Span): OwnerMonth[] {
  return span === "all" ? months : months.slice(-Number(span));
}

/** Everyone who used Kolla in a month: the new people are known exactly, those who came back only as a range. */
export function using({ joined, returning }: OwnerMonth): Range | Reason {
  return typeof returning === "string" ? returning : { low: joined + returning.low, high: joined + returning.high };
}

/** The pieces of a bar from the foot up. `maybe` is the space between the two numbers of the range. */
export function parts(month: OwnerMonth, view: View): { part: "new" | "back" | "maybe"; count: number }[] {
  const { joined, returning } = month;
  const all = [{ part: "new" as const, count: joined }];
  if (view === "new") return all.filter((p) => p.count > 0);
  if (typeof returning === "string") return [];
  return [
    ...all,
    { part: "back" as const, count: returning.low },
    { part: "maybe" as const, count: returning.high - returning.low },
  ].filter((p) => p.count > 0);
}

export const barTotal = (month: OwnerMonth, view: View) => parts(month, view).reduce((sum, p) => sum + p.count, 0);

/** The month to show before anyone has chosen: this month, or for Using the newest one that has a range. */
export function firstChoice(months: OwnerMonth[], view: View): string {
  const ready = view === "using" ? months.findLast((m) => typeof m.returning !== "string") : undefined;
  return (ready ?? months.at(-1)!).month;
}

/** The last finished month, or undefined while counting is in its first month. */
export const lastFinished = (months: OwnerMonth[]) => months.at(-2);

/** The finished months in which someone closed their account, newest first. */
export const closedBefore = (months: OwnerMonth[]) => months.slice(0, -1).filter((m) => m.closed > 0).reverse();

/** Mails that do not get through are a problem too, also when the server has had no errors. */
export function worst({ errors, mail }: OwnerStats["health"]): Level {
  const levels: Level[] = ["none", "some", "many"];
  return levels[Math.max(levels.indexOf(errors), levels.indexOf(mail))]!;
}
