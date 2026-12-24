import type { Budgets, Category } from "../../lib/types";

/** The ones most people want to limit come first. */
export const LIMIT_ORDER: Category[] = [
  "fun", "food", "electricity", "water", "home", "transport",
  "subscriptions", "heating", "phone", "health", "family", "insurance", "loans", "savings", "other",
];

/** Categories with a budget, the most used up first, so that the ones that need care lead. */
export function byUse(budgets: Budgets, spent: Budgets): Category[] {
  const used = (category: Category) => (spent[category] ?? 0) / budgets[category]!;
  return LIMIT_ORDER.filter((category) => budgets[category]).sort((a, b) => used(b) - used(a));
}
