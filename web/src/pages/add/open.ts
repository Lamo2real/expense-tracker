import { effect, signal } from "@preact/signals";
import { forgetShared } from "../../lib/share";
import { session } from "../../lib/store";
import type { Purchase, Waiting } from "../../lib/types";
import type { AddKind, Editable } from "./logic";

/** A purchase from the phone or from shared text, already filled in as far as it could be read. */
export interface Draft extends Pick<Purchase, "name" | "service" | "date"> {
  waiting?: Waiting; // the server removes it when a purchase with its id is added
  shared?: true; // from text that another app shared
  category: Purchase["category"] | null;
  amount: number | null;
  note?: string; // what the person must do
}
export interface AddRequest { kind?: AddKind; edit?: Editable; draft?: Draft } // a draft is of kind "purchase"

/** Set to open the sheet, null to close it. */
export const addOpen = signal<null | AddRequest>(null);

// A cost left open in this tab must not come back for the next person who signs in.
effect(() => { if (session.value !== "in") addOpen.value = null; });

// Shared text is needed until its form is closed or saved. When the sign-in ended instead, the form opens again after the next one.
let last = addOpen.peek();
effect(() => {
  if (last?.draft?.shared && addOpen.value !== last && session.peek() === "in") void forgetShared();
  last = addOpen.value;
});
