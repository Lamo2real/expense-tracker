import { categoryName } from "../../lib/format";
import { readPayment } from "../../lib/payment";
import type { Category, Purchase, Recurring, Waiting } from "../../lib/types";
import { alreadyCounted, alreadyThere, otherSum } from "./logic";
import type { Match } from "./match";

export type Ready = { item: Waiting; purchase: Match & { category: Category; amount: number } };

/**
 * Sorts what came from the bank. `ready` can be added with one tap. `counted` is in the totals already, as a subscription
 * or bill. What is left needs the person: no category, another currency, or perhaps there already.
 */
export async function sortAll(items: Waiting[], purchases: Purchase[], recurring: Recurring[]) {
  const { matchItem } = await import("./match");
  const ready: Ready[] = [];
  const counted: Waiting[] = [];
  for (const item of items) {
    if (item.from !== "account") continue;
    const { amount, skip } = readPayment(item);
    if (amount === null || skip) continue;
    const { name, service, category } = await matchItem(item, purchases);
    if (alreadyCounted({ name, service }, amount, item.date, recurring)) counted.push(item);
    else if (category && !otherSum({ name, service }, item.date, recurring) && !alreadyThere(item, amount, purchases, items)) {
      ready.push({ item, purchase: { name: name || categoryName(category), service, category, amount } });
    }
  }
  return { ready, counted };
}
