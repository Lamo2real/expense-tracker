import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ApiFail } from "./api";
import { finishWelcome, loadState, logout, me, mutate, refresh, session, signedIn, stale, start, state } from "./store";

const userState = (name: string) => ({ me: { id: name, name, lang: "sv" } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  state.value = null;
  session.value = "loading";
});
afterEach(() => vi.unstubAllGlobals());

test("an answer that arrives after signing out does not bring the data back", async () => {
  let reply!: (response: Response) => void;
  vi.stubGlobal("fetch", (path: string) =>
    path === "/api/state" ? new Promise<Response>((resolve) => (reply = resolve)) : Promise.resolve(new Response(null, { status: 204 })),
  );
  const loading = loadState();
  await logout();
  reply(json(userState("Sam")));
  await loading;
  expect(state.value).toBeNull();
  expect(session.value).toBe("out");
});

test("signing out without internet fails and keeps the user signed in", async () => {
  vi.stubGlobal("fetch", async () => json(userState("Sam")));
  await loadState();
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError()));
  await expect(logout()).rejects.toMatchObject({ code: "offline" });
  expect(session.value).toBe("in");
});

test("a saved change succeeds even when the refresh after it fails", async () => {
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError()));
  await expect(mutate(async () => "saved")).resolves.toBe("saved");
  expect(stale.value).toBe(true); // and the person is told that the list is old
});

test("a change to something that another device removed or changed fails, and loads what is there now", async () => {
  vi.stubGlobal("fetch", async () => json(userState("Sam")));
  await loadState();
  const load = vi.fn(async () => json(userState("Sam")));
  vi.stubGlobal("fetch", load);
  for (const status of [404, 409]) {
    await expect(mutate(() => Promise.reject(new ApiFail("x", status)))).rejects.toMatchObject({ status });
  }
  expect(load).toHaveBeenCalledTimes(2);
  await expect(mutate(() => Promise.reject(new ApiFail("offline", 0)))).rejects.toMatchObject({ code: "offline" });
  expect(load).toHaveBeenCalledTimes(2);
});

test("what is shown counts as old from the newest failed load until one works", async () => {
  vi.stubGlobal("fetch", async () => json(userState("Sam")));
  await loadState();
  expect(stale.value).toBe(false);

  let fail!: (error: Error) => void;
  vi.stubGlobal("fetch", () => new Promise<Response>((_, reject) => (fail = reject)));
  const overtaken = refresh();
  vi.stubGlobal("fetch", async () => json(userState("Sam")));
  await refresh();
  fail(new TypeError());
  await overtaken;
  expect(stale.value).toBe(false);

  vi.stubGlobal("fetch", async () => json({ error: "server_error" }, 500));
  await refresh();
  expect(stale.value).toBe(true);
  expect(me.value?.name).toBe("Sam");
  vi.stubGlobal("fetch", async () => json(userState("Sam")));
  await refresh();
  expect(stale.value).toBe(false);

  vi.stubGlobal("fetch", async () => json({ error: "unauthorized" }, 401));
  await refresh();
  expect([session.value, stale.value]).toEqual(["out", false]);
});

test("a welcome that could not be saved as finished stays away, and is saved after the next load", async () => {
  let onboarded = false;
  let online = false;
  const fetch = vi.fn(async (_: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      if (!online) throw new TypeError();
      onboarded = true;
    }
    return json({ me: { id: "Sam", name: "Sam", lang: "sv", onboarded } });
  });
  vi.stubGlobal("fetch", fetch);
  const saves = () => fetch.mock.calls.filter(([, init]) => init?.method === "PUT").length;
  await loadState();
  await finishWelcome();
  expect(me.value?.onboarded).toBe(true);

  // The profile puts the server's answer in place when something there is saved.
  state.value = { ...state.value!, me: { ...state.value!.me, onboarded: false } };
  expect(me.value?.onboarded).toBe(true);

  await refresh(); // fails to save again
  expect(me.value?.onboarded).toBe(true);
  await vi.waitFor(() => expect(saves()).toBe(2));
  online = true;
  await refresh();
  expect(me.value?.onboarded).toBe(true);
  await vi.waitFor(() => expect(onboarded).toBe(true));
  await refresh();
  await refresh();
  expect(saves()).toBe(3);
});

test("a welcome that was not saved is not finished for the next person, or after signing out", async () => {
  const answer = (id: string) => json({ me: { id, name: id, lang: "sv", onboarded: false } });
  vi.stubGlobal("fetch", async (_: string, init?: RequestInit) => {
    if (init?.method === "PUT") throw new TypeError();
    return answer("Sam");
  });
  await loadState();
  await finishWelcome();
  vi.stubGlobal("fetch", async () => answer("Robin"));
  await signedIn();
  expect(me.value?.onboarded).toBe(false);
  vi.stubGlobal("fetch", async () => answer("Sam"));
  await signedIn();
  expect(me.value?.onboarded).toBe(false);
});

test("start ends signed out on 401 and failed without internet", async () => {
  vi.stubGlobal("fetch", async () => json({ error: "signed_out" }, 401));
  await start();
  expect(session.value).toBe("out");
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError()));
  await start();
  expect(session.value).toBe("failed");
});

test("signing in as someone else forgets the person before, also when the new data does not come", async () => {
  vi.stubGlobal("fetch", async () => json(userState("Sam")));
  await loadState();
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError()));
  await signedIn();
  expect(state.value).toBeNull();
  expect(session.value).toBe("failed");
});

test("a 401 from before the sign-in does not wipe the new one", async () => {
  let reply!: (response: Response) => void;
  vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => (reply = resolve)));
  const old = loadState();
  vi.stubGlobal("fetch", async () => json(userState("Robin")));
  await signedIn();

  reply(json({ error: "unauthorized" }, 401));
  await expect(old).rejects.toMatchObject({ status: 401 });
  expect(me.value?.name).toBe("Robin");
  expect(session.value).toBe("in");

  vi.stubGlobal("fetch", async () => json({ error: "unauthorized" }, 401));
  await expect(loadState()).rejects.toMatchObject({ status: 401 });
  expect(session.value).toBe("out");
});

test("tabs follow each other when someone signs out or in", async () => {
  const other = new BroadcastChannel("kolla");
  const heard: unknown[] = [];
  other.onmessage = ({ data }) => heard.push(data);

  vi.stubGlobal("fetch", async () => json(userState("Alex")));
  await loadState();
  await loadState();
  await vi.waitFor(() => expect(heard).toEqual(["Alex"])); // told once, not at every refresh

  vi.stubGlobal("fetch", vi.fn(async () => json(userState("Kim"))));
  other.postMessage("Alex");
  other.postMessage(null);
  await vi.waitFor(() => expect(session.value).toBe("out"));
  expect(state.value).toBeNull();
  expect(fetch).not.toHaveBeenCalled();

  other.postMessage("Kim");
  await vi.waitFor(() => expect(me.value?.name).toBe("Kim"));

  await logout().catch(() => {});
  await vi.waitFor(() => expect(heard.at(-1)).toBeNull());
  other.close();
});

test("a tab that is loading asks the server when another one says that nobody is signed in", async () => {
  const other = new BroadcastChannel("kolla");
  let first!: (response: Response) => void;
  const fetch = vi.fn(() => new Promise<Response>((resolve) => (first = resolve)));
  vi.stubGlobal("fetch", fetch);
  void signedIn();

  const again = vi.fn(async () => json(userState("Robin")));
  vi.stubGlobal("fetch", again);
  other.postMessage(null);
  await vi.waitFor(() => expect(me.value?.name).toBe("Robin"));
  expect(again).toHaveBeenCalledOnce();
  first(json(userState("Sam"))); // overtaken

  vi.stubGlobal("fetch", async () => json({ error: "unauthorized" }, 401));
  session.value = "loading";
  other.postMessage(null);
  await vi.waitFor(() => expect(session.value).toBe("out"));
  expect(state.value).toBeNull();
  other.close();
});

/** The same store again, as another tab of the browser has it. */
async function otherTab(): Promise<typeof import("./store")> {
  vi.resetModules();
  return import("./store");
}

test("a late 401 in one tab does not sign out the tab that has just signed in", async () => {
  const other = await otherTab();
  let late!: (response: Response) => void;
  vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => (late = resolve)));
  const opening = other.start();

  // This tab signs in, and its own answer takes longer than the 401.
  const answers: ((response: Response) => void)[] = [];
  vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => answers.push(resolve)));
  const entering = signedIn();
  await vi.waitFor(() => expect(answers).toHaveLength(2)); // the other tab has heard it, and asks again too
  late(json({ error: "unauthorized" }, 401));
  await opening;
  vi.stubGlobal("fetch", async () => json(userState("Robin")));
  answers.forEach((answer) => answer(json(userState("Robin"))));
  await entering;

  await vi.waitFor(() => expect([me.value?.name, other.me.value?.name]).toEqual(["Robin", "Robin"]));
  expect([session.value, other.session.value]).toEqual(["in", "in"]);

  vi.stubGlobal("fetch", async () => new Response(null, { status: 204 }));
  await other.logout();
  await vi.waitFor(() => expect(session.value).toBe("out"));
});

test("the app on an iPhone's home screen asks once for a sign-in of its own", async () => {
  const saved = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => saved.set(k, v) });
  vi.stubGlobal("navigator", { standalone: true, language: "sv" });
  vi.resetModules();
  const calls: string[] = [];
  let works = false;
  vi.stubGlobal("fetch", async (path: string) => {
    calls.push(path);
    if (path === "/api/state") return json(userState("Sam"));
    return works ? new Response(null, { status: 204 }) : json({ error: "server_error" }, 500);
  });
  const app = await import("./store");
  await app.start();
  expect(app.session.value).toBe("in");
  works = true;
  await app.start();
  await app.start();
  expect(calls.filter((path) => path === "/api/auth/separate")).toHaveLength(2); // the failed one, and the one that worked
});
