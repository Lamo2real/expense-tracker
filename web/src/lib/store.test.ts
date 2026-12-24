import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { loadState, logout, mutate, session, start, state } from "./store";

const userState = (name: string) => ({ me: { name, lang: "sv" } });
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
