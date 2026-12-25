import { month as monthName } from "../../lib/format";
import { defineCopy, lang } from "../../lib/i18n";

export const t = defineCopy({
  sv: {
    title: "Användare",
    privacy: "I appen ser du aldrig någons kostnader, eller när någon använder Kolla.",

    people: "Personer",
    waiting: "{n}\u00a0väntar",
    pausedOne: "{n}\u00a0avstängd",
    paused: "{n}\u00a0avstängda",
    notCounted: "Du räknas inte med",
    newNow: "Nya den här månaden",
    monthCount: "{month}: {n}",
    since: "Vi började räkna {date}",

    show: "Välj vad du vill se",
    new: "Nya",
    using: "Använder",
    time: "Välj hur långt tillbaka",
    months: "{n} månader",
    all: "Allt",

    newChart: "Hur många är nya?",
    usingChart: "Hur många använder Kolla?",
    chartHelp: "Välj en månad. Piltangenterna flyttar mellan månaderna.",
    soFar: "hittills",
    between: "mellan {low}\u00a0och\u00a0{high}",
    back: "Kom tillbaka",
    total: "Tillsammans",
    month: "Månad",
    table: "Visa som tabell",
    oneMonth: "Här kommer en stapel för varje månad.",

    few: "För få personer för att visas.",
    waitingGroup: "Inte klart än. Det behövs minst 20 nya personer.",
    later: "Klar när månaden är slut.",
    partial: "Vi började räkna mitt i månaden.",

    backTitle: "Kommer de tillbaka?",
    backText: "{month}: mellan {low} och {high} av {of} öppnade Kolla igen.",
    startedTitle: "Kommer de igång?",
    startedText: "Mellan {low} och {high} av {of} la in något första veckan.",
    healthTitle: "Fungerar Kolla?",
    healthNone: "Vi har inte sett några fel den här månaden.",
    healthSome: "Något har krånglat den här månaden.",
    healthMany: "Mycket har krånglat den här månaden.",
    healthMail: "Några mejl kom inte fram.",
    healthAlarm: "Stora avbrott syns i larmmejlen.",

    more: "Mer",
    closed: "Stängda konton",
    thisMonth: "Den här månaden",
    downloads: "Tryck på Ladda ner",
    orMore: "{n} eller fler",
    fewDownloads: "färre än 10",
    noPhones: "Mobiler räknas inte.",
    how: "Så räknar vi",
    howText: "Vi började räkna {date}. Du ser två tal i stället för ett, för att det ska vara svårare att se vad en enda person gör. Några kan ha valt att inte räknas.",

    emptyTitle: "Bara du än så länge",
    emptyText: "Bjud in någon, så börjar siffrorna här.",
    invite: "Bjud in någon",
    errorTitle: "Siffrorna gick inte att hämta",
    errorText: "Kolla internet och försök igen.",
  },
  en: {
    title: "Users",
    privacy: "In the app you never see anyone's costs, or when someone uses Kolla.",

    people: "People",
    waiting: "{n}\u00a0waiting",
    pausedOne: "{n}\u00a0turned\u00a0off",
    paused: "{n}\u00a0turned\u00a0off",
    notCounted: "You are not counted",
    newNow: "New this month",
    monthCount: "{month}: {n}",
    since: "We started counting on {date}",

    show: "Choose what to see",
    new: "New",
    using: "Using",
    time: "Choose how far back",
    months: "{n} months",
    all: "All",

    newChart: "How many are new?",
    usingChart: "How many use Kolla?",
    chartHelp: "Choose a month. The arrow keys move between the months.",
    soFar: "so far",
    between: "between {low}\u00a0and\u00a0{high}",
    back: "Came back",
    total: "Together",
    month: "Month",
    table: "Show as a table",
    oneMonth: "A bar for each month will show up here.",

    few: "Too few people to show.",
    waitingGroup: "Not ready yet. It takes at least 20 new people.",
    later: "Ready when the month is over.",
    partial: "We started counting during this month.",

    backTitle: "Do they come back?",
    backText: "{month}: between {low} and {high} of {of} opened Kolla again.",
    startedTitle: "Do they get started?",
    startedText: "Between {low} and {high} of {of} added something in the first week.",
    healthTitle: "Is Kolla working?",
    healthNone: "We have not seen any errors this month.",
    healthSome: "Something went wrong this month.",
    healthMany: "A lot went wrong this month.",
    healthMail: "Some mails did not get through.",
    healthAlarm: "Big outages show in the alarm mails.",

    more: "More",
    closed: "Closed accounts",
    thisMonth: "This month",
    downloads: "Taps on Download",
    orMore: "{n} or more",
    fewDownloads: "fewer than 10",
    noPhones: "Phones are not counted.",
    how: "How we count",
    howText: "We started counting on {date}. You see two numbers instead of one, to make it harder to see what one person does. Some may have chosen not to be counted.",

    emptyTitle: "Just you so far",
    emptyText: "Invite someone and the numbers start here.",
    invite: "Invite someone",
    errorTitle: "Could not load the numbers",
    errorText: "Check your internet and try again.",
  },
});

export const number = (n: number) => n.toLocaleString(lang.value === "sv" ? "sv-SE" : "en-GB");

/** A month at the start of a sentence. Swedish months have a small letter. */
export function startMonth(ym: string, style: "name" | "long"): string {
  const name = monthName(ym, style);
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export const between = ({ low, high }: { low: number; high: number }) => t("between", { low: number(low), high: number(high) });
