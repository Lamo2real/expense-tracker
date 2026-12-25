import { ApiFail } from "../../lib/api";
import { defineCopy } from "../../lib/i18n";

const t = defineCopy({
  sv: {
    offline: "Inget internet. Försök igen när du är uppkopplad.",
    too_many: "Det blev för många försök. Vänta en stund och försök igen.",
    wrong_code: "Koden är fel eller för gammal. Kolla mejlet eller skicka en ny kod.",
    bad_email: "Kolla att e-postadressen är rätt skriven.",
    bad_name: "Skriv ett namn med minst en bokstav.",
    cancelled: "Det avbröts. Försök igen eller välj det andra sättet.",
    passkey_failed: "Det gick inte den här gången. Försök igen eller välj det andra sättet.",
    passkey_unknown: "Snabb inloggning är avstängd här. Fortsätt med e-post.",
    mail_failed: "Kolla kan inte skicka mejl just nu. Ingen kod är på väg. Försök igen senare.",
    unknown: "Något gick fel hos oss. Försök igen om en stund.",
  },
  en: {
    offline: "No internet. Try again when you are connected.",
    too_many: "Too many tries. Wait a little and try again.",
    wrong_code: "The code is wrong or too old. Check the email or send a new code.",
    bad_email: "Check that the email address is spelled right.",
    bad_name: "Write a name with at least one letter.",
    cancelled: "It was cancelled. Try again or choose the other way.",
    passkey_failed: "It did not work this time. Try again or choose the other way.",
    passkey_unknown: "Fast sign-in is turned off here. Continue with email.",
    mail_failed: "Kolla cannot send email right now. No code is on its way. Try again later.",
    unknown: "Something went wrong on our side. Try again in a while.",
  },
});

const known = ["offline", "too_many", "wrong_code", "bad_email", "bad_name", "cancelled", "passkey_failed", "passkey_unknown", "mail_failed"] as const;

/** A failure in plain words. */
export function problem(error: unknown): string {
  const code = error instanceof ApiFail ? error.code : "";
  return t(known.find((item) => item === code) ?? "unknown");
}
