import { expect, test } from "vitest";
import { readPayment } from "../../lib/payment";
import type { Purchase } from "../../lib/types";
import { matchPayment } from "./match";

const bought = (name: string, more: Partial<Purchase> = {}): Purchase =>
  ({ id: name, name, category: "food", service: null, date: "2026-12-01", amount: 2500, ...more });
const match = (title: string, purchases: Purchase[] = []) =>
  matchPayment(readPayment({ from: "tap", title, text: "25 kr" }), purchases);

test.each([
  ["ESPRESSO HOUSE 412", "Espresso House", "espressohouse", "food"],
  ["WILLYS OREBRO VASTHA", "Willys", "willys", "food"],
  ["PRESSBYRAN 5123 GOTEBORG", "Pressbyrån", "pressbyran", "food"],
  ["ICA NÄRA KORSEN", "ICA", "ica", "food"],
  ["MAXI ICA STORMARKNAD", "ICA", "ica", "food"],
  ["LAGER 157 BORAS", "Lager 157", "lager157", "fun"], // so does this number
  ["TAXI STOCKHOLM", "Taxi Stockholm", "taxistockholm", "transport"], // a town that belongs to the name
  ["SAS", "SAS", "sas", "transport"],
  ["XXL", "XXL", "xxl", "fun"],
  ["TUI", "TUI", "tui", "fun"],
  ["COS", "COS", "cos", "fun"],
  ["VOI", "Voi", "voi", "transport"],
  ["MIO 412", "Mio", "mio", "home"],
  ["NK STOCKHOLM", "NK", "nk", "other"],
  ["UL", "UL", "ul", "transport"],
  ["ÖoB", "ÖoB", "oob", "home"],
  ["E.ON", "E.ON", "eon", "electricity"],
  ["APOTEKET", "Apoteket", "apoteket", "health"],
  ["APOTEKET 412", "Apoteket", "apoteket", "health"],
  ["APOTEKET AB", "Apoteket", "apoteket", "health"],
  ["NETFLIX.COM", "Netflix", "netflix", null],
  ["APPLE.COM/BILL", "Apple", "apple", "other"],
  ["HBOMAX.COM", "HBO Max", "hbomax", null],
  ["VIAPLAY.SE", "Viaplay", "viaplay", null],
  ["FLIXBUS.SE", "FlixBus", "flixbus", "transport"],
  ["AMAZON.SE", "Amazon", "amazon", "other"],
  ["SJ.SE", "SJ", "sj", "transport"],
  ["SPOTIFY", "Spotify", "spotify", null], // a subscription is not a kind of purchase
])("%s is known, with its logo", async (written, name, service, category) => {
  expect(await match(written)).toEqual({ name, service, category });
});

test.each([
  ["CAFE", "Cafe", "food"],
  ["CAFE 412", "Cafe", "food"],
  ["CAFE.SE", "Cafe.SE", null],
  ["MIO RAMEN", "Mio Ramen", null],
  ["XXL KEBAB", "Xxl Kebab", "food"],
  ["TAXI", "Taxi", "transport"],
  ["KIOSK", "Kiosk", "food"],
  ["Kvarterets Kafé", "Kvarterets Kafé", "food"],
  ["ZETTLE_*KVARTERETS KAF", "Kvarterets Kaf", "food"],
  ["Next Door Cafe", "Next Door Cafe", "food"],
  ["Olles Bar", "Olles Bar", "food"],
  ["Swedish House", "Swedish House", null], // "Swedish" alone finds a podcast
  ["Kvarterskrogen", "Kvarterskrogen", "food"],
  ["SALONG SAX", "Salong Sax", "health"],
  ["Barbro Nilsson AB", "Barbro Nilsson AB", null],
  ["", "", null],
])("%j gets no logo", async (written, name, category) => {
  expect(await match(written)).toEqual({ name, service: null, category });
});

test("what the person chose last for a shop wins", async () => {
  const earlier = [
    bought("Olles bar", { category: "fun", date: "2026-12-05" }),
    bought("Olles Bar", { date: "2026-11-05" }),
    bought("Willys", { service: "willys", category: "home" }),
  ];
  expect(await match("OLLES BAR 12", earlier)).toEqual({ name: "Olles bar", service: null, category: "fun" });
  expect(await match("WILLYS OREBRO VASTHA", earlier)).toMatchObject({ name: "Willys", category: "home" });
});

test("names in other letters are not all the same shop", async () => {
  expect(await match("寿司", [bought("中文")])).toEqual({ name: "寿司", service: null, category: null });
  expect(await match("寿司", [bought("寿司")])).toMatchObject({ category: "food" });
});

test("the category of a Swish is always the person's own choice", async () => {
  const swish = readPayment({ from: "bank", title: "Swish", text: "Du har swishat 250 kr till Anna" });
  expect(await matchPayment(swish, [bought("Anna")])).toEqual({ name: "Anna", service: null, category: null });
});
