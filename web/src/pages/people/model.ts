import { ApiFail } from "../../lib/api";
import type { IconName } from "../../ui";
import type { Person } from "../../lib/types";
import { fold } from "../costs/logic";
import { t } from "./copy";

/** unsent: the invite mail failed. moved: no link is out, because the address changed or an earlier mail failed. */
export type Status = Person["status"] | "expired" | "unsent" | "moved";

export const statusIcon: Record<Status, IconName> = {
  active: "check",
  invited: "mail",
  expired: "mail",
  unsent: "mail",
  moved: "mail",
  disabled: "pause",
};

export function statusOf(person: Person, mailFailed = false, now = Date.now()): Status {
  if (person.status !== "invited") return person.status;
  if (mailFailed) return "unsent";
  if (!person.invite_expires) return "moved";
  return Date.parse(person.invite_expires) <= now ? "expired" : "invited";
}

/** Someone who has just joined by themselves has not told us their name yet. */
export const nameOf = (person: Person) => person.name || person.email;

/** Every typed word is somewhere in the name or the address. */
export function isFound(person: Person, query: string): boolean {
  const text = fold(`${person.name} ${person.email}`);
  return fold(query).split(/\s+/).every((word) => text.includes(word));
}

/** Forgives spaces and capitals, which phone keyboards like to add. */
export const cleanEmail = (text: string) => text.replace(/\s/g, "").toLowerCase();
export const isEmail = (text: string) => /^[^@]+@[^@.]+(\.[^@.]+)+$/.test(cleanEmail(text));

export function errorText(error: unknown): string {
  if (error instanceof ApiFail && error.code === "email_taken") return t("taken");
  if (error instanceof ApiFail && error.code === "already_joined") return t("joined");
  if (error instanceof ApiFail && error.code === "bad_email") return t("badEmail");
  if (error instanceof ApiFail && error.status === 429) return t("tooMany");
  return t("failed");
}
