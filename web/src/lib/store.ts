import { computed, signal } from "@preact/signals";
import { api, ApiFail, onSignedOut } from "./api";
import { setLang } from "./i18n";
import type { State } from "./types";

export const state = signal<State | null>(null);
export const me = computed(() => state.value?.me ?? null);
/** "failed": nothing saved on this device and the server could not be reached. */
export const session = signal<"loading" | "in" | "out" | "failed">("loading");

const KEY = "state";
let database: Promise<IDBDatabase> | undefined;

function openDatabase(): Promise<IDBDatabase> {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("kolla", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("cache");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database;
}

/** The saved copy only makes the start faster, so the app carries on when the browser has no storage. */
async function cache<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest): Promise<T | undefined> {
  try {
    const store = (await openDatabase()).transaction("cache", mode).objectStore("cache");
    return await new Promise<T>((resolve, reject) => {
      const request = run(store);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } catch {
    return undefined;
  }
}

function show(next: State) {
  state.value = next;
  session.value = "in";
  setLang(next.me.lang);
}

// Raised by every load and by signing out, so that a slow, older answer never replaces a newer one.
let latest = 0;

function wipe() {
  latest++;
  state.value = null;
  session.value = "out";
  return cache("readwrite", (store) => store.delete(KEY));
}
onSignedOut(wipe);

export async function loadState(): Promise<void> {
  const load = ++latest;
  const next = await api.get<State>("/api/state");
  if (load !== latest) return;
  show(next);
  await cache("readwrite", (store) => store.put(next, KEY));
}

/** Refreshes in the background. What is on screen stays when it fails. */
export function refresh(): Promise<void> {
  return loadState().catch(() => {});
}

/** Shows the saved copy at once, then the fresh one. */
export async function start(): Promise<void> {
  session.value = "loading";
  const saved = cache<State>("readonly", (store) => store.get(KEY)).then((copy) => {
    // Skip the copy if the server has already answered.
    if (copy && session.value === "loading") show(copy);
  });
  const fresh = refresh();
  await saved;
  await fresh;
  if (session.value === "loading") session.value = "failed";
}

/** Runs a change, then refreshes. A failed refresh is not a failed change, so it must not invite a second try. */
export async function mutate<T>(change: () => Promise<T>): Promise<T> {
  const result = await change();
  await refresh();
  return result;
}

/** `everywhere` also ends every other session and removes the saved passkeys. */
export async function logout(everywhere = false): Promise<void> {
  try {
    await api.post(everywhere ? "/api/auth/logout-all" : "/api/auth/logout");
  } catch (error) {
    // Only the server can end the session. If it was not reached, the user is still signed in.
    if (!(error instanceof ApiFail && error.status === 401)) throw error;
  }
  await wipe();
}
