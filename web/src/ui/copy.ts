import { defineCopy } from "../lib/i18n";

export const t = defineCopy({
  sv: { close: "Stäng", cancel: "Avbryt", undo: "Ångra", failed: "Det gick inte. Försök igen.",
    discardTitle: "Kasta det du skrivit?", discardText: "Det är inte sparat än.", discard: "Kasta", keep: "Fortsätt skriva" },
  en: { close: "Close", cancel: "Cancel", undo: "Undo", failed: "That did not work. Try again.",
    discardTitle: "Throw away what you typed?", discardText: "It is not saved yet.", discard: "Throw away", keep: "Keep typing" },
});
