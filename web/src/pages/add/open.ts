import { effect, signal } from "@preact/signals";
import { session } from "../../lib/store";
import type { AddKind, Editable } from "./logic";

/** Set to open the sheet, null to close it. */
export const addOpen = signal<null | { kind?: AddKind; edit?: Editable }>(null);

// A cost left open in this tab must not come back for the next person who signs in.
effect(() => { if (session.value !== "in") addOpen.value = null; });
