import { computed, signal } from "@preact/signals";
import { api, ApiFail, newSignIn, onSignedOut } from "./api";
import { onAppleHomeScreen, remember, remembered } from "./device";
import { setLang } from "./i18n";
import { forgetShared } from "./share";
import type { State } from "./types";

export const state = signal<State | null>(null);
/** The id of someone who has finished the welcome, until the server knows it. */
const welcomed = signal<string | undefined>(undefined);
export const me = computed(() => {
  const user = state.value?.me ?? null;
  return user && user.id === welcomed.value ? { ...user, onboarded: true } : user;
});
/** "failed": nothing saved on this device and the server could not be reached. */
export const session = signal<"loading" | "in" | "out" | "failed">("loading");

/** The newest load failed, so what is on screen can be old. */
export const stale = signal(false);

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

/** The last step of the welcome. If it cannot be saved, it is saved after the next load, and the person carries on. */
export async function finishWelcome(): Promise<void> {
  const id = me.value?.id;
  await mutate(() => api.put("/api/me", { onboarded: true })).catch(() => {});
  if (id === me.value?.id) welcomed.value = id;
}

function show(next: State) {
  state.value = next;
  if (next.me.id === welcomed.value) {
    if (next.me.onboarded) welcomed.value = undefined;
    else api.put("/api/me", { onboarded: true }).catch(() => {});
  }
  session.value = "in";
  setLang(next.me.lang);
}

// Raised by every load and by signing out, so that a slow, older answer never replaces a newer one.
let latest = 0;

function forget(next: "loading" | "out") {
  latest++;
  welcomed.value = undefined;
  state.value = null;
  stale.value = false;
  session.value = next;
  return cache("readwrite", (store) => store.delete(KEY));
}

// Every tab and window shares one sign-in. They tell each other who it is, null for nobody, so that none keeps showing someone else.
const tabs = new BroadcastChannel("kolla");
const NEW = "new"; // someone has just signed in, and their id is not known yet
let shared: string | null | undefined; // the last id or null said or heard, so that nobody repeats it
tabs.onmessage = ({ data: user }: MessageEvent<string | null>) => {
  if (user === NEW) return void renew();
  shared = user;
  // A 401 for the sign-in before can reach another tab just after a new one. While this tab is loading, it asks the server itself.
  if (user === null && session.value !== "loading") void forget("out");
  else if (user !== me.value?.id) void renew();
};

function tell(user: string | null) {
  if (user !== shared) tabs.postMessage(user);
  shared = user;
}

function wipe() {
  tell(null);
  return forget("out");
}
onSignedOut(wipe);

export async function loadState(): Promise<void> {
  const load = ++latest;
  const next = await api.get<State>("/api/state");
  if (load !== latest) return;
  if (next.me.id !== me.value?.id) tell(next.me.id);
  stale.value = false;
  show(next);
  await cache("readwrite", (store) => store.put(next, KEY));
}

/** Refreshes in the background. What is on screen stays when it fails, and `stale` says so. */
export async function refresh(): Promise<void> {
  const loading = loadState();
  const load = latest;
  try {
    await loading;
  } catch {
    if (load === latest) stale.value = true; // a 401 has raised `latest`
  }
}

/** Waits for the newest load. One that was overtaken says nothing about the next. */
async function settle(work: Promise<void>, load: number) {
  await work;
  if (load === latest && session.value === "loading") session.value = "failed";
}

const OWN = "kolla-own-sign-in";
let separating: Promise<void> | undefined;

/**
 * An iPhone copies the sign-in in Safari to the app on the home screen, once. Two copies of one sign-in would end each
 * other when they are renewed, so the app asks for its own the first time.
 */
async function separate() {
  if (!onAppleHomeScreen || remembered(OWN)) return;
  try {
    await api.signIn("/api/auth/separate", {});
    remember(OWN, true);
  } catch {
    // The next start tries again.
  }
}

/** Shows the saved copy at once, then the fresh one. */
export async function start(): Promise<void> {
  session.value = "loading";
  const fresh = refresh();
  const load = latest;
  const copy = await cache<State>("readonly", (store) => store.get(KEY));
  // Skip the copy if the server has already answered, or someone else has signed in.
  if (copy && load === latest && session.value === "loading") show(copy);
  await settle(fresh, load);
  if (me.value) await (separating = separate());
}

/** Whoever was here before is forgotten first, also when the new person's data cannot be loaded. */
function renew(): Promise<void> {
  newSignIn();
  void forget("loading");
  return settle(refresh(), latest);
}

/** Someone has just signed in. The other tabs hear it at once, so that their late 401s do not count either. */
export function signedIn(): Promise<void> {
  if (onAppleHomeScreen) remember(OWN, true); // made here, so it is no copy
  tabs.postMessage(NEW);
  return renew();
}

/** Runs a change, then refreshes. A failed refresh is not a failed change, so it must not invite a second try. */
export async function mutate<T>(change: () => Promise<T>): Promise<T> {
  let result: T;
  try {
    result = await change();
  } catch (error) {
    // Changed or removed on another device, so what is on screen is old.
    if (error instanceof ApiFail && (error.status === 404 || error.status === 409)) await refresh();
    throw error;
  }
  await refresh();
  return result;
}

/** `everywhere` also ends every other session and removes the saved passkeys. */
export async function logout(everywhere = false): Promise<void> {
  await separating; // its answer would sign the person in again
  try {
    await api.post(everywhere ? "/api/auth/logout-all" : "/api/auth/logout");
  } catch (error) {
    // Only the server can end the session. If it was not reached, the user is still signed in.
    if (!(error instanceof ApiFail && error.status === 401)) throw error;
  }
  await forgetShared(); // not at a 401: whoever shares while signed out signs in and goes on
  await wipe();
}
