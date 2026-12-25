import { effect, signal } from "@preact/signals";
import { session } from "../../lib/store";
import type { Purchase } from "../../lib/types";
import type { AddKind, Editable } from "./logic";

/** A purchase from the phone, already filled in as far as it could be read. */
export interface Draft extends Pick<Purchase, "name" | "service" | "date"> {
  id?: string; // of the waiting payment, which the server removes when a purchase with its id is added
  category: Purchase["category"] | null;
  amount: number | null;
  note?: string; // what the person must do
}
export interface AddRequest { kind?: AddKind; edit?: Editable; draft?: Draft } // a draft is of kind "purchase"

/** Set to open the sheet, null to close it. */
export const addOpen = signal<null | AddRequest>(null);

// A cost left open in this tab must not come back for the next person who signs in.
effect(() => { if (session.value !== "in") addOpen.value = null; });
