import { readPayment } from "../../lib/payment";
import type { Purchase, Waiting } from "../../lib/types";

const SOON = 10 * 60; // seconds

/** Whether this can be a payment that came twice: the phone and the bank may both tell, or the person has already added it. */
export function alreadyThere(item: Waiting, amount: number, purchases: Purchase[], others: Waiting[]): boolean {
  return purchases.some((p) => p.amount === amount && p.date === item.date)
    || others.some((other) => Math.abs(other.at - item.at) <= SOON && readPayment(other).amount === amount);
}
