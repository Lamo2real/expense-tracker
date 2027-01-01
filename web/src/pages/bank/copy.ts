import { defineCopy } from "../../lib/i18n";

export const t = defineCopy({
  sv: {
    title: "Din bank",
    text: "Kolla hämtar dina köp och sorterar dem. Du godkänner med BankID. Kolla kan bara läsa, aldrig flytta pengar.",
    connect: "Koppla en bank", another: "Koppla en bank till",
    until: "Gäller till {day}", ended: "Behöver godkännas igen", renew: "Godkänn igen",
    disconnect: "Koppla bort", disconnectBank: "Koppla bort {bank}", disconnected: "{bank} är bortkopplad. Köpen du lagt till finns kvar.",
    which: "Vilken bank har du?", search: "Sök bank", none: "Vi hittar ingen bank som heter så.",
    opening: "Öppnar {bank}", failed: "Det gick inte. Försök igen om en stund.",
    fetching: "Hämtar dina köp från {bank}", done: "{bank} är kopplad. Nya köp kommer av sig själva.",
    doneMany: "{bank} är kopplad. {count} köp väntar på dig.", slow: "{bank} är kopplad. Köpen kommer lite senare.",
    cancelled: "Banken kopplades inte.", old: "Det tog för lång tid. Koppla banken igen.",
    noAccounts: "Kontot är inte länkat hos Enable Banking än. Gör det först och koppla sedan banken igen.",
    homeEnded: "Godkänn {bank} igen", homeEndedText: "Annars kommer inga nya köp.",
  },
  en: {
    title: "Your bank",
    text: "Kolla fetches your purchases and sorts them. You approve with BankID. Kolla can only read, never move money.",
    connect: "Connect a bank", another: "Connect another bank",
    until: "Works until {day}", ended: "Needs your approval again", renew: "Approve again",
    disconnect: "Disconnect", disconnectBank: "Disconnect {bank}", disconnected: "{bank} is disconnected. What you added stays.",
    which: "Which bank do you have?", search: "Search bank", none: "We can't find a bank with that name.",
    opening: "Opening {bank}", failed: "That did not work. Try again in a while.",
    fetching: "Fetching your purchases from {bank}", done: "{bank} is connected. New purchases come by themselves.",
    doneMany: "{bank} is connected. {count} purchases are waiting for you.", slow: "{bank} is connected. Your purchases come a little later.",
    cancelled: "The bank was not connected.", old: "That took too long. Connect the bank again.",
    noAccounts: "The account is not linked at Enable Banking yet. Do that first, then connect the bank again.",
    homeEnded: "Approve {bank} again", homeEndedText: "Or no new purchases will come.",
  },
});
