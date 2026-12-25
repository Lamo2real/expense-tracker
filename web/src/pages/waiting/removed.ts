import { signal } from "@preact/signals";
import { api } from "../../lib/api";
import type { Waiting } from "../../lib/types";

/** Added or refused here, so their cards are gone also when the refresh after it fails. */
export const removed = signal<ReadonlySet<string>>(new Set());

export function setRemoved(id: string, yes: boolean) {
  const next = new Set(removed.value);
  if (yes) next.add(id);
  else next.delete(id);
  removed.value = next;
}

/** For undo: the payment waits on the server again. */
export const putBack = ({ id, ...item }: Waiting) => api.put(`/api/waiting/${id}`, item);
