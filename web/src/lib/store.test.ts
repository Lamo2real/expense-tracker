import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { loadState, logout, me, mutate, session, signedIn, start, state } from "./store";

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
