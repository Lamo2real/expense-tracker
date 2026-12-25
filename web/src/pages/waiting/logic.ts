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

/** Whether it is this month's payment of a subscription or bill, which the totals have already. Another sum is something else. */
export function alreadyCounted({ name, service }: Pick<Purchase, "name" | "service">, amount: number, date: string, recurring: Recurring[]): boolean {
  const month = date.slice(0, 7);
  return recurring.some((r) => (service ? r.service === service : r.name.toLowerCase() === name.toLowerCase())
    && isDue(r, month) && priceAt(r, month) === amount);
}

/** Whether this can be a payment that came twice: the phone and the bank may both tell, or the person has already added it. */
export function alreadyThere(item: Waiting, amount: number, purchases: Purchase[], others: Waiting[]): boolean {
  return purchases.some((p) => p.amount === amount && p.date === item.date)
    || others.some((other) => Math.abs(other.at - item.at) <= SOON && readPayment(other).amount === amount);
}
