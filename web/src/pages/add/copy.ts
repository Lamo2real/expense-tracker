import { defineCopy } from "../../lib/i18n";

export const t = defineCopy({
  sv: {
    pickTitle: "Vad vill du lägga till?",
    subscription: "Abonnemang", subscriptionText: "Netflix, Spotify, gym",
    bill: "Räkning", billText: "Hyra, avgift, el, mobil",
    loan: "Lån", loanText: "Bolån, billån, studielån",
    purchase: "Något jag köpt", purchaseText: "Mat, bio, en biljett",
    everyMonth: "Varje månad", everyMonthText: "Kommer igen och igen.", once: "En gång", onceText: "Har du betalat och är klar?",
    shareTip: "Du kan dela text från andra appar till Kolla. Tryck på Dela och välj Kolla.",
    editTitle: "Ändra {name}",
    back: "Tillbaka", save: "Spara", add: "Lägg till",
    added: "{name} har lagts till", saved: "{name} har sparats", notSaved: "{name} har inte sparats. {reason}", removed: "{name} har tagits bort",

    search: "Sök", searchHint: "Till exempel Netflix",
    popular: "Vanliga", results: "Träffar", looking: "Vi letar efter ”{name}”. Du kan lägga till det själv.", none: "Vi hittar inte ”{name}”. Du kan lägga till det själv.",
    own: "Lägg till eget", ownNamed: "Lägg till ”{name}”", have: "Har du redan",

    rent: "Hyra", avgift: "Avgift", electricity: "El", water: "Vatten", heating: "Värme", insurance: "Försäkring",
    phone: "Mobil", internet: "Internet", transport: "Resor", childcare: "Förskola", savings: "Sparande", otherBill: "Annat",

    price: "Vad kostar det?", perMonth: "Det blir {amount} i månaden",
    every: "Hur ofta betalar du?",
    every1: "Varje månad", every2: "Varannan månad", every3: "Var tredje månad", every6: "Varje halvår", every12: "En gång om året",
    firstDay: "Första betalningen", firstDayHint: "Välj ett äldre datum för att räkna med det du redan betalat.",
    name: "Namn", nameOptional: "Namn (valfritt)", company: "Företag eller namn (valfritt)", category: "Kategori",
    priceFrom: "Ändringen gäller från", priceBefore: "Månaderna innan kostar {amount}.", priceAfter: "Från {month} är priset {amount}. Välj den månaden för att ändra det.",

    owed: "Hur mycket är kvar att betala?", owedAt: "Lånet när det började", owedAtHint: "Hela summan före den första betalningen. Vi räknar bort det du redan betalat.",
    interest: "Ränta", interestHint: "Procent per år, till exempel 3,5",
    interestAt: "Räntan när lånet började", interestAtHint: "Procent per år. Har räntan ändrats? Lägg till den nya här under.",
    how: "Hur betalar du?",
    straight: "Lika stor avbetalning", straightText: "Du betalar av lika mycket varje månad. Räntan sjunker, så det blir billigare med tiden. Kallas rak amortering.",
    annuity: "Samma summa varje gång", annuityText: "Du betalar lika mycket varje månad tills lånet är slut. Kallas annuitet.",
    fixed: "Jag väljer summan", fixedText: "Du bestämmer hur mycket du betalar varje månad. Räntan ingår.",
    term: "Hur länge ska du betala?", years: "År", months: "Månader",
    payment: "Vad betalar du varje månad?", paymentHint: "Gäller från första betalningen. Betalar du mer nu? Lägg till en extra betalning för varje månad under Fler val.",
    loanName: "Bank eller namn (valfritt)", loanNameHint: "Till exempel Swedbank eller Billån",
    more: "Fler val", moreText: "Startdatum, extra betalningar, ny ränta", moreTextEdit: "Startdatum, extra betalningar",
    extras: "Extra betalningar", extraAdd: "Lägg till extra betalning", extraAmount: "Hur mycket extra?",
    rates: "Räntan ändras", rateAdd: "Lägg till ny ränta", rateNew: "Ny ränta",
    remove: "Ta bort",

    previewTitle: "Så blir lånet", previewEmpty: "Fyll i lånet så visar vi vad det kostar.",
    firstPayment: "Första betalningen", thisMonth: "Den här månaden",
    partLoan: "betalar av lånet", partInterest: "är ränta",
    shrinks: "Sedan blir det ungefär {amount} mindre för varje månad.",
    shrinksLittle: "Sedan blir det lite mindre för varje månad.",
    stays: "Summan är densamma, men mer och mer går till lånet.",
    noInterest: "Hela summan går till lånet.",
    changes: "Summan ändras när räntan ändras.", staysMixed: "Summan är densamma. När räntan ändras går en annan del till lånet.",
    withExtra: "Plus {amount} extra den här månaden.",
    done: "Klart", totalInterest: "Ränta totalt", retry: "Försök igen",

    amount: "Hur mycket?", again: "Köp igen", bought: "Vad köpte du?", boughtOptional: "Var eller vad? (valfritt)",
    when: "När?", today: "I dag", yesterday: "I går", otherDay: "Annan dag", date: "Datum",

    needAmount: "Skriv ett belopp.", needKind: "Välj vad du köpte.", needName: "Skriv ett namn.", needDate: "Välj ett datum.", needYear: "Skriv hela året, till exempel 2026.", needEarlier: "Välj en dag före {month}. Då ändrades kostnaden.", needPastDate: "Välj i dag eller en dag som har varit.",
    needPercent: "Skriv räntan med siffror, till exempel 3,5.", needTerm: "Skriv hur många år eller månader. Högst 100 år.",
    needRates: "Skriv räntan med siffror. Varje ändring behöver en egen månad efter starten.",
    needExtras: "Skriv ett belopp. Månaden får inte vara före starten.",
    tooLow: "Summan räcker inte till räntan. Betala mer varje månad, annars tar lånet aldrig slut.",
    full: "Det finns redan för många. Ta bort någon först.", conflict: "Den ändrades på en annan enhet. Kolla och spara igen.", gone: "Den togs bort på en annan enhet.",
    offline: "Inget internet. Försök igen om en stund.", failed: "Det gick inte. Försök igen.",
  },
  en: {
    pickTitle: "What do you want to add?",
    subscription: "Subscription", subscriptionText: "Netflix, Spotify, gym",
    bill: "Bill", billText: "Rent, electricity, phone",
    loan: "Loan", loanText: "Home, car, student loan",
    purchase: "Something I bought", purchaseText: "Food, a film, a ticket",
    everyMonth: "Every month", everyMonthText: "Comes back again and again.", once: "Just once", onceText: "Paid it, and that is it?",
    shareTip: "You can share text from other apps to Kolla. Tap Share and choose Kolla.",
    editTitle: "Change {name}",
    back: "Back", save: "Save", add: "Add",
    added: "{name} added", saved: "{name} saved", notSaved: "{name} was not saved. {reason}", removed: "{name} removed",

    search: "Search", searchHint: "For example Netflix",
    popular: "Popular", results: "Results", looking: "We are looking for “{name}”. You can add it yourself.", none: "We cannot find “{name}”. You can add it yourself.",
    own: "Add your own", ownNamed: "Add “{name}”", have: "You have this",

    rent: "Rent", avgift: "Housing fee", electricity: "Electricity", water: "Water", heating: "Heating", insurance: "Insurance",
    phone: "Phone", internet: "Internet", transport: "Travel", childcare: "Childcare", savings: "Savings", otherBill: "Other",

    price: "What does it cost?", perMonth: "That is {amount} a month",
    every: "How often do you pay?",
    every1: "Every month", every2: "Every 2 months", every3: "Every 3 months", every6: "Every 6 months", every12: "Once a year",
    firstDay: "First payment", firstDayHint: "Pick an older date to count what you have already paid.",
    name: "Name", nameOptional: "Name (optional)", company: "Company or name (optional)", category: "Category",
    priceFrom: "The change counts from", priceBefore: "Months before that cost {amount}.", priceAfter: "From {month} the price is {amount}. Choose that month to change it.",

    owed: "How much is left to pay?", owedAt: "The loan when it started", owedAtHint: "The whole sum before the first payment. We take off what you have already paid.",
    interest: "Interest", interestHint: "Percent per year, for example 3.5",
    interestAt: "Interest when the loan started", interestAtHint: "Percent per year. Has the interest changed? Add the new one below.",
    how: "How do you pay?",
    straight: "Same payoff each month", straightText: "You pay back the same part of the loan each month. Interest falls, so it gets cheaper over time.",
    annuity: "Same total each month", annuityText: "You pay the same amount every month until the loan is gone.",
    fixed: "I pick the amount", fixedText: "You decide how much to pay each month. Interest is included.",
    term: "How long will you pay?", years: "Years", months: "Months",
    payment: "What do you pay each month?", paymentHint: "Counts from the first payment. Do you pay more now? Add an extra payment for each month under More choices.",
    loanName: "Bank or name (optional)", loanNameHint: "For example Swedbank or Car loan",
    more: "More choices", moreText: "Start date, extra payments, new interest", moreTextEdit: "Start date, extra payments",
    extras: "Extra payments", extraAdd: "Add extra payment", extraAmount: "How much extra?",
    rates: "Interest changes", rateAdd: "Add new interest", rateNew: "New interest",
    remove: "Remove",

    previewTitle: "Your loan", previewEmpty: "Fill in the loan and we show what it costs.",
    firstPayment: "First payment", thisMonth: "This month",
    partLoan: "pays off the loan", partInterest: "is interest",
    shrinks: "Then about {amount} less each month.",
    shrinksLittle: "Then a little less each month.",
    stays: "The amount stays the same, but more and more goes to the loan.",
    noInterest: "All of it goes to the loan.",
    changes: "The amount changes when the interest changes.", staysMixed: "The amount stays the same. When the interest changes, a different part goes to the loan.",
    withExtra: "Plus {amount} extra this month.",
    done: "Paid off", totalInterest: "Total interest", retry: "Try again",

    amount: "How much?", again: "Buy again", bought: "What did you buy?", boughtOptional: "Where or what? (optional)",
    when: "When?", today: "Today", yesterday: "Yesterday", otherDay: "Another day", date: "Date",

    needAmount: "Type an amount.", needKind: "Choose what you bought.", needName: "Type a name.", needDate: "Pick a date.", needYear: "Write the whole year, for example 2026.", needEarlier: "Pick a day before {month}. That is when the cost changed.", needPastDate: "Pick today or a day before.",
    needPercent: "Type the interest as a number, for example 3.5.", needTerm: "Type how many years or months. At most 100 years.",
    needRates: "Type the interest as a number. Each change needs its own month after the start.",
    needExtras: "Type an amount. The month cannot be before the start.",
    tooLow: "This does not cover the interest. Pay more each month, or the loan never ends.",
    full: "There are too many already. Remove one first.", conflict: "It was changed on another device. Check it and save again.", gone: "It was deleted on another device.",
    offline: "No internet. Try again in a moment.", failed: "That did not work. Try again.",
  },
});

export function errorText(code: string): string {
  if (code === "payment_too_low") return t("tooLow");
  if (code === "too_many_items") return t("full");
  if (code === "conflict") return t("conflict");
  if (code === "not_found") return t("gone");
  return t(code === "offline" ? "offline" : "failed");
}
