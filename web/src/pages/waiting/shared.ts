import { dayString } from "../../lib/date";
import { readPayment } from "../../lib/payment";
import { state } from "../../lib/store";
import type { AddRequest } from "../add/open";
import { t } from "./copy";

/** Opens the add form with what could be read from text shared by another app. The text itself stays on the phone. */
export async function sharedRequest(shared: { title: string; text: string }): Promise<AddRequest> {
  const { amount, foreign, ...payment } = readPayment({ from: "bank", ...shared });
  const date = dayString();
  if (payment.skip || (amount === null && !foreign)) {
    return { kind: "purchase", draft: { name: "", service: null, category: null, amount: null, date, note: t("unread"), shared: true } };
  }
  // Without the companies, on a bad connection, the person chooses.
  const match = await import("./match").then(({ matchPayment }) => matchPayment(payment, state.value?.purchases ?? []))
    .catch(() => ({ name: payment.name, service: null, category: null }));
  return { kind: "purchase", draft: { ...match, amount, date, note: foreign ? t("foreign", { amount: foreign }) : undefined, shared: true } };
}
