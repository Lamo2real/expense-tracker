import { signal } from "@preact/signals";
import type { AddKind, Editable } from "./logic";

/** Set to open the sheet, null to close it. */
export const addOpen = signal<null | { kind?: AddKind; edit?: Editable }>(null);
