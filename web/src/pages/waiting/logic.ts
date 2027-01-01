import { readPayment } from "../../lib/payment";
import type { Purchase, Recurring, Waiting } from "../../lib/types";
import { isDue, priceAt } from "../costs/logic";

const SOON = 10 * 60; // seconds
const DOUBLE_TAP_MS = 600;

let changedAt = 0;
/** The card has new buttons in the same places. */
export const cardChanged = () => { changedAt = Date.now(); };
/** The second tap would press a button that the person has not seen, on this card or the next. */
export const isDoubleTap = () => Date.now() - changedAt < DOUBLE_TAP_MS;

/** The subscriptions and bills from this company that are paid this month. */
function dueFrom({ name, service }: Pick<Purchase, "name" | "service">, month: string, recurring: Recurring[]): Recurring[] {
  return recurring.filter((r) => (service ? r.service === service : r.name.toLowerCase() === name.toLowerCase()) && isDue(r, month));
}

/** Whether it is this month's payment of a subscription or bill, which the totals have already. Another sum is something else. */
export function alreadyCounted(shop: Pick<Purchase, "name" | "service">, amount: number, date: string, recurring: Recurring[]): boolean {
  const month = date.slice(0, 7);
  return dueFrom(shop, month, recurring).some((r) => priceAt(r, month) === amount);
}

/** Another sum from a company with a bill this month: the electricity costs more this time, or it is something else. Only the person knows. */
export const otherSum = (shop: Pick<Purchase, "name" | "service">, date: string, recurring: Recurring[]) =>
  dueFrom(shop, date.slice(0, 7), recurring).length > 0;

const DAY_MS = 86_400_000;
const LATE_DAYS = 5; // from a purchase until the bank writes it down, over a weekend

/** Came from the bank itself, also after it was added: backend/app/bank.py gives those this start. */
const fromAccount = (id: string) => id.startsWith("ba4c");

/** Whether this can be a payment that came twice: the phone and the bank may both tell, or the person has already added it. */
export function alreadyThere(item: Waiting, amount: number, purchases: Purchase[], others: Waiting[]): boolean {
  if (item.from === "account") {
    // The bank never tells the same purchase twice, but the phone or the person may have been first.
    const near = (date: string) => {
      const days = (Date.parse(item.date) - Date.parse(date)) / DAY_MS;
      return days >= 0 && days <= LATE_DAYS;
    };
    return purchases.some((p) => p.amount === amount && !fromAccount(p.id) && near(p.date))
      || others.some((other) => other.from !== "account" && near(other.date) && readPayment(other).amount === amount);
  }
  return purchases.some((p) => p.amount === amount && p.date === item.date)
    || others.some((other) => Math.abs(other.at - item.at) <= SOON && readPayment(other).amount === amount);
}
