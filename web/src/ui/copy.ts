import { defineCopy } from "../lib/i18n";

export const t = defineCopy({
  sv: { close: "Stäng", cancel: "Avbryt", undo: "Ångra", failed: "Det gick inte. Försök igen.",
    discardTitle: "Kasta det du skrivit?", discardText: "Det är inte sparat än.", discard: "Kasta", keep: "Fortsätt skriva",
    month: "Månad", year: "År", hits: "{count} träffar", hit: "1 träff", noHits: "Inga träffar" },
  en: { close: "Close", cancel: "Cancel", undo: "Undo", failed: "That did not work. Try again.",
    discardTitle: "Throw away what you typed?", discardText: "It is not saved yet.", discard: "Throw away", keep: "Keep typing",
    month: "Month", year: "Year", hits: "{count} results", hit: "1 result", noHits: "No results" },
});
