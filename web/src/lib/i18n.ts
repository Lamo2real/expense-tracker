import { signal } from "@preact/signals";
import type { Lang } from "./types";

type Vars = Record<string, string | number>;

function firstLang(): Lang {
  try {
    const saved = localStorage.getItem("lang");
    if (saved === "sv" || saved === "en") return saved;
  } catch {
    // Storage can be blocked; the browser language is good enough.
  }
  return /^(sv|nb|nn|no|da)\b/i.test(navigator.language) ? "sv" : "en";
}

export const lang = signal<Lang>(firstLang());

export function setLang(next: Lang) {
  lang.value = next;
  try {
    localStorage.setItem("lang", next);
  } catch {
    // Not remembered on this device, but still used now.
  }
}

/** Both languages must have the same keys. `{name}` in a text is replaced by `vars.name`. */
export function defineCopy<K extends string>(copy: { sv: Record<K, string>; en: Record<NoInfer<K>, string> }) {
  return (key: K, vars: Vars = {}): string =>
    copy[lang.value][key].replace(/\{(\w+)\}/g, (whole, name: string) => String(vars[name] ?? whole));
}

/** Words used on more than one page. */
export const t = defineCopy({
  sv: {
    home: "Hem",
    costs: "Kostnader",
    add: "Lägg till",
    stats: "Statistik",
    profile: "Profil",
    people: "Personer",
    users: "Användare",
    privacy: "Så skyddar vi dig",
    save: "Spara",
    retry: "Försök igen",
    menu: "Meny",
    loading: "Laddar",
    offline: "Inget internet. Du ser det som sparades senast.",
    unreachable: "Kolla går inte att nå just nu. Du ser det som sparades senast.",
    failedTitle: "Det gick inte att öppna sidan",
    failedText: "Kolla att du har internet och försök igen.",
  },
  en: {
    home: "Home",
    costs: "Costs",
    add: "Add",
    stats: "Statistics",
    profile: "Profile",
    people: "People",
    users: "Users",
    privacy: "How we protect you",
    save: "Save",
    retry: "Try again",
    menu: "Menu",
    loading: "Loading",
    offline: "No internet. You see what was saved last.",
    unreachable: "Kolla cannot be reached right now. You see what was saved last.",
    failedTitle: "This page could not open",
    failedText: "Check your internet and try again.",
  },
});
