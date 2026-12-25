import { expect, test } from "vitest";
import { cleanShop, readPayment, type Payment } from "./payment";

const bank = (title: string, text: string) => readPayment({ from: "bank", title, text });
const tap = (title: string, text: string) => readPayment({ from: "tap", title, text });

// The first 15 are real, from a public collection of Revolut and Klarna messages. The others follow known layouts with invented words.
const SENTENCES: [title: string, text: string, amount: number | null, name: string][] = [
  ["ICA", "🛒 You spent 325,69 kr SEK balance: 574,19 kr", 32569, "ICA"],
  ["MyWay", "🍽️ Paid 99 kr at MyWay SEK Balance: 7 737,42 kr", 9900, "MyWay"],
  ["Normal", "🫶 You spent 115 kr SEK balance: 18 885 kr", 11500, "Normal"],
  ["Hemköp", "🛒 You paid SEK364.79 at Hemköp. Tap to split this bill with someone", 36479, "Hemköp"],
  ["Clas Ohlson", "😉 Paid SEK 123.00 at Clas Ohlson 😉 Spent today: SEK 100.00", 12300, "Clas Ohlson"],
  ["AliExpress", "🛍 Paid $14.76 (SEK160.11) at AliExpress SEK Balance: SEK5,559.43", 16011, "AliExpress"],
  ["Prames", "🌍️ Paid 20 € (212,51 kr) at Prames SEK Balance: 5 525,74 kr", 21251, "Prames"],
  ["Maxi Ica Stormarknad", "You made a 131,35 kr purchase with your Klarna Credit Card and earned cashback", 13135, "Maxi Ica Stormarknad"],
  ["Systembolaget", "You made a 1 055,10 kr purchase with your Klarna Credit Card and earned cashback", 105510, "Systembolaget"],
  ["Booking.com", "You made a 5 740,82 kr (EUR 507.03) purchase with your Klarna Credit Card and earned cashback", 574082, "Booking.com"],
  ["FlixBus", "You made a 167 kr purchase with Monthly invoice.", 16700, "FlixBus"],
  ["Espresso House", "25,00 kr med Visa •••• 1234", 2500, "Espresso House"],
  ["PRESSBYRAN 5123", "SEK 25.00 with Mastercard •• 4321", 2500, "PRESSBYRAN"],
  ["25,00 kr med Visa •••• 1234", "ESPRESSO HOUSE 412", 2500, "ESPRESSO HOUSE"],
  ["ZETTLE_*KVARTERETS KAF", "45,00 kr med Mastercard •• 4321", 4500, "KVARTERETS KAF"],
  ["SumUp *Baren i Hornet", "-89 kr", 8900, "Baren i Hornet"],
  ["Swedbank", "Kortköp 25 kr hos Pressbyrån", 2500, "Pressbyrån"],
  ["Swedbank", "Köp 1 250,00 kr ICA MAXI", 125000, "ICA MAXI"],
  ["SEB", "Kortköp på ESPRESSO HOUSE STOCKHOLM, 52,00 SEK", 5200, "ESPRESSO HOUSE"],
  ["Nordea", "Du har betalat 1 234,50 kr till ELGIGANTEN 2045 SOLNA", 123450, "ELGIGANTEN"],
  ["Handelsbanken", "Köp hos WILLYS OREBRO -312,40 kr. Saldo: 4 210,00 kr", 31240, "WILLYS"],
  ["Danske Bank", "Reserverat belopp 500 kr på OKQ8", 50000, "OKQ8"],
  ["ICA Banken", "Kortköp 1.234,50 kr hos IKEA", 123450, "IKEA"],
  ["Lunar", "Du betalade 65:- hos Olles Bar", 6500, "Olles Bar"],
  ["Amex", "Köp på 349,00 SEK hos PAYPAL *SPOTIFY", 34900, "SPOTIFY"],
  ["Northmill", "Köp 12,50 EUR (143,20 SEK) hos CAFE CENTRAL", 14320, "CAFE CENTRAL"],
  ["Swish", "Du har swishat 250 kr till Anna", 25000, "Anna"],
  ["Klarna", "Köp hos K*Klarna 199 kr", 19900, "Klarna"],
  ["CAFE CENTRAL", "12.50 EUR with Visa •••• 1234", null, "CAFE CENTRAL"],
  // An early version read these wrong.
  ["Swedbank", "Köp COOP 412 125 kr", null, "COOP"],
  ["Swedbank", "Kortköp 45 kr hos Retur Café", 4500, "Retur Café"],
  ["Retur Café", "45 kr med Visa", 4500, "Retur Café"],
  ["Nordea", "89,00 kr dragits från ditt konto. ICA NÄRA KORSEN", 8900, "ICA NÄRA KORSEN"],
  ["SEB", "Kortköp 25 kr hos Espresso House kl 08:12", 2500, "Espresso House"],
  ["Revolut", "Payment updated from 1 kr to 4 kr", 400, ""],
  // A bank that is not known here, dates and times, other ways to write a sum, and shops named like other words.
  ["Skandia", "Kortköp 25 kr hos Pressbyrån", 2500, "Pressbyrån"],
  ["Swedbank", "Kortköp 25,00 SEK 2026-12-25 12:30 ICA Supermarket", 2500, "ICA Supermarket"],
  ["Pressbyrån", "25 kr with Visa at 12:30 PM", 2500, "Pressbyrån"],
  ["Nordea", "Kortköp: 129,00 SEK, MAX BURGERS AB", 12900, "MAX BURGERS AB"],
  ["SEB", "Ditt kort som slutar på 1234 användes för 349 kr på Åhléns", 34900, "Åhléns"],
  ["Klarna", "Ditt köp hos Kul Butik på 599 kr är bekräftat", 59900, "Kul Butik"],
  ["Swedbank", "Köp 25 kronor hos ICA", 2500, "ICA"],
  ["Swedbank", "Köp 12'500 kr hos IKEA", 1250000, "IKEA"],
  ["Swedbank", "Köp 25:50 kr hos ICA", null, "ICA"],
  ["Swedbank", "Saldo efter köp: 900 kr. Köp 100 kr hos ICA", 10000, "ICA"],
  ["Swedbank", "Ditt senaste köp: 45 kr hos ICA", 4500, "ICA"],
  ["Swedbank", "Kortköp 100 kr hos New Balance", 10000, "New Balance"],
  ["Swedbank", "Kortköp 400 kr hos Kortedala Pizzeria", 40000, "Kortedala Pizzeria"],
  ["Sebastians Livs", "25 kr med Visa", 2500, "Sebastians Livs"],
  ["Köpmans Bar", "25 kr med Visa", 2500, "Köpmans Bar"],
  ["Swedbank", "Köp på kontot 129 kr ICA Maxi", 12900, "ICA Maxi"],
  ["Swedbank", "Köp 129 kr på Kontorsgiganten", 12900, "Kontorsgiganten"],
  // A digit that ends a shop's name, a date, a code or a card number is no part of the sum.
  ["Swedbank", "Köp OKQ8 512,30 kr", 51230, "OKQ8"],
  ["Swedbank", "Köp OKQ8 1 512,30 kr", 151230, "OKQ8"],
  ["Swedbank", "Köp OKQ8 SEK 512,30", 51230, "OKQ8"],
  ["Swedbank", "Köp på TELE2 399,00 SEK", 39900, "TELE2"],
  ["Swedbank", "Köp ST1 512,30 kr", 51230, "ST1"],
  ["Swedbank", "Köp BREDBAND2 399 kr", 39900, "BREDBAND2"],
  ["Swedbank", "Köp BREDBAND2 1 399 kr", 139900, "BREDBAND2"],
  ["Swedbank", "Köp ICA NARA 25/12 312,00 SEK", 31200, "ICA NARA 25/12"],
  ["Swedbank", "Köp ICA NARA 25-12 312,00 SEK", 31200, "ICA NARA 25-12"],
  ["ICA", "ICA 412-1 512,30 kr", 151230, "ICA"], // a minus sign without a space
  ["SPOTIFY", "SPOTIFY P1A2B3 129,00 SEK", 12900, "SPOTIFY"],
  ["Swedbank", "Kort **12 312,00 SEK ICA", 31200, "ICA"],
  ["ICA", "SEK1 234,50", 123450, "ICA"],
  ["Swedbank", "Köp ICA NARA 5/1 312 kr", 31200, "ICA NARA 5/1"],
  // A sum that is written together with what is before it is still a sum.
  ["Swedbank", "SEK512kr ICA", 51200, "ICA"],
  ["ICA", "ICA*25 kr", 2500, "ICA"],
  ["ICA", "2x125 kr", 12500, "ICA"],
  // More banks and cards, which are not where it was bought.
  ...["Skandia", "Sparbanken Syd", "Eurocard", "Avanza", "re:member", "Wise", "bunq", "N26"].flatMap((bank): typeof SENTENCES => [
    [bank, "Köp 200 kr på ICA MAXI", 20000, "ICA MAXI"],
    [bank, "Köp 200 kr ICA MAXI", 20000, "ICA MAXI"],
  ]),
  ["Swedbank", "Köp 200 kr hos Skandia", 20000, "Skandia"],
  // The shop before the sum.
  ["Swedbank", "Köp ICA MAXI 200 kr", 20000, "ICA MAXI"],
  ["Swedbank", "Kortköp ICA MAXI 200 kr", 20000, "ICA MAXI"],
  ["Swedbank", "Kortköp LIDL SVERIGE 312,45 kr", 31245, "LIDL"],
  ["Swedbank", "Kortköp: ICA MAXI, 200 kr", 20000, "ICA MAXI"],
  ["Swedbank", "Köp: ICA MAXI, 200 kr", 20000, "ICA MAXI"],
  ["Swedbank", "Du har betalat Telia 349 kr", 34900, "Telia"],
  ["Swedbank", "Du har betalat 349 kr", 34900, ""],
  ["Swedbank", "Kortköp genomfört 349 kr", 34900, ""],
  // Apple Wallet, as one guide describes it: the card, then the shop, then the sum.
  ["Swedbank Mastercard", "Espresso House\n25,00 kr", 2500, "Espresso House"],
];

test("what happened is no part of the shop's name", () => {
  expect(bank("Klarna", "Ditt köp på 599 kr hos Zalando är klart")).toMatchObject({ amount: 59900, name: "Zalando", skip: null });
  expect(bank("Swedbank", "Köp 45 kr hos What Is Coffee")).toMatchObject({ amount: 4500, name: "What Is Coffee", skip: null });
});

test.each(SENTENCES)("%s | %s", (title, text, amount, name) => {
  for (const written of [text, text.replace(/(?<=\d) (?=\d{3}|kr)/g, "\u00a0")]) {
    expect(bank(title, written)).toMatchObject({ amount, name, skip: null });
  }
});

const NOT_BOUGHT: [title: string, text: string, skip: Payment["skip"]][] = [
  // What happened comes after the shop.
  ["SEB", "Ditt köp på 512 kr hos ICA nekades", "declined"],
  ["SEB", "Köp 512 kr hos ICA nekat", "declined"],
  ["Revolut", "Your payment of 89 kr at ICA was declined", "declined"],
  ["Swedbank", "Betalning på 599 kr till Zalando misslyckades", "declined"],
  ["Swedbank", "Köp på 89 kr hos ICA kunde inte genomföras", "declined"],
  ["Swedbank", "Köp på 89 kr hos ICA avbröts", "declined"],
  ["Nordea", "Köp på 299 kr hos H&M har återbetalats", "refund"],
  ["Klarna", "Din betalning på 599 kr till Zalando förfaller 28 december", "later"],
  ["Klarna", "Your payment of 599 kr to Zalando is due tomorrow", "later"],
  ["Refund arrived 🎉", "You've received a payment refund of SEK248.20 from ICA", "refund"],
  ["Klarna", "You got a 4 766 kr refund from Outnorth!", "refund"],
  ["AliExpress", "Your payment of 630,92 kr will be charged on 28 December 2026. Tap to view details.", "later"],
  ["Betalingen blev afvist ❌", "Din betaling på 19 kr. til Apple mislykkedes pga. manglende dækning på kontoen. Indsæt penge, og prøv igen.", "declined"],
  ["Swish", "Du har fått 100 kr från Anna", "incoming"],
  ["Swedbank", "Köp nekat: 89,00 kr hos H&M", "declined"],
  ["Swedbank", "Köp avbrutet 99 kr hos Lidl", "declined"],
  ["Swedbank", "Otillräckligt saldo. Köp 99 kr hos Lidl", "declined"],
  ["Klarna", "Betala 599 kr till Zalando senast 28 december", "later"],
  ["Swish", "Anna vill att du swishar 100 kr", "later"],
  ["SEB", "Din engångskod är 482913. Gäller köp på 499 kr hos Webhallen", "code"],
  ["Nordea", "Insättning 24 500,00 kr. Lön", "incoming"],
  ["Nordea", "+500 kr", "incoming"],
  ["Handelsbanken", "Saldo: 1 234,50 kr", "balance"],
  ["Handelsbanken", "Saldo:", "balance"], // the server has already removed the sum
  ["Zalando", "Återbetalning 299 kr", "refund"],
  ["Återbetalning", "299 kr", "refund"],
  ["Länsförsäkringar", "Faktura från Telia på 349 kr förfaller 28 december", "later"],
];

test.each(NOT_BOUGHT)("%s | %s is not a purchase", (title, text, skip) => {
  expect(bank(title, text).skip).toBe(skip);
});

test("an account is not a shop", () => {
  expect(bank("Swedbank", "Din lön 25 000 kr har kommit in på kontot")).toMatchObject({ amount: 2500000, name: "", skip: "incoming" });
});

test.each(["på kontot ", "på A ", "till ", "1 ", ":-", " "])("a long text of %j is read at once", (filler) => {
  const start = performance.now();
  bank("Bank", `Köp på A${filler.repeat(6000 / filler.length)}x`);
  expect(performance.now() - start).toBeLessThan(1000);
});

test("a refund still knows its sum, for someone who says that it is a payment", () => {
  expect(bank("Zalando", "Återbetalning 299 kr")).toMatchObject({ amount: 29900, name: "Zalando" });
});

test.each([
  ["25,00 kr", 2500, null],
  ["25 kr", 2500, null],
  ["SEK 25.00", 2500, null],
  ["1\u00a0234,50\u00a0kr", 123450, null],
  ["SEK 1'234.50", 123450, null],
  ["kr 25.00", 2500, null],
  ["12,50 €", null, "12,50 €"],
  ["45,00 Nkr", null, "45,00 Nkr"],
  ["Nkr 45,00", null, "Nkr 45,00"],
  ["CA$45.00", null, "CA$45.00"],
  ["25", null, null], // no currency, so it may be anything
  ["", null, null],
])("a tapped card with %j", (text, amount, foreign) => {
  expect(tap("ESPRESSO HOUSE 412", text)).toEqual({ amount, foreign, name: "ESPRESSO HOUSE", written: "ESPRESSO HOUSE 412", person: false, skip: null });
});

test("only Swish says that the name can be a friend's", () => {
  expect(bank("Swish", "Du har swishat 250 kr till Anna Lund")).toMatchObject({ name: "Anna Lund", person: true });
  expect(bank("Swedbank", "Kortköp 25 kr hos Pressbyrån").person).toBe(false);
});

test.each([
  ["SUMUP  *OLLES BAR", "OLLES BAR"],
  ["ZETTLE_*", ""],
  ["PRESSBYRAN 5123 GOTEBORG SE", "PRESSBYRAN"],
  ["Pressbyrån, Göteborg", "Pressbyrån"],
  ["7-Eleven", "7-Eleven"],
  ["Stockholm", "Stockholm"],
  ["1177", "1177"],
])("the shop in %j is %j", (written, shop) => {
  expect(cleanShop(written)).toBe(shop);
});
