import { afterEach, expect, test, vi } from "vitest";
import { api, newSignIn, onSignedOut } from "./api";

afterEach(() => vi.unstubAllGlobals());

function answer(status: number, body?: unknown) {
  const fetch = vi.fn(async (_path: string, _init: RequestInit) => new Response(body === undefined ? null : JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
const hashOf = (fetch: ReturnType<typeof answer>) =>
  new Headers(fetch.mock.calls[0]![1].headers).get("x-amz-content-sha256");

test("sends the SHA-256 of the exact body, also when it is empty", async () => {
  const withBody = answer(200, {});
  await api.post("/api/x", { a: 1 });
  expect(withBody.mock.calls[0]![1].body).toBe('{"a":1}');
  expect(hashOf(withBody)).toBe("015abd7f5cc57a2dd94b7590f04ad8084273905ee33ec5cebeae62276a97f862");

  const empty = answer(204);
  await expect(api.del("/api/x")).resolves.toBeUndefined();
  expect(hashOf(empty)).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
});

test("turns failures into stable codes, and reports a 401", async () => {
  const signedOut = vi.fn();
  onSignedOut(signedOut);

  answer(400, { error: "payment_too_low" });
  await expect(api.post("/api/loans", {})).rejects.toMatchObject({ code: "payment_too_low", status: 400 });
  expect(signedOut).not.toHaveBeenCalled();

  answer(401, { error: "signed_out" });
  await expect(api.get("/api/state")).rejects.toMatchObject({ status: 401 });
  expect(signedOut).toHaveBeenCalledOnce();

  vi.stubGlobal("fetch", async () => new Response("<html>", { status: 502 }));
  await expect(api.get("/api/state")).rejects.toMatchObject({ code: "server_error", status: 502 });

  vi.stubGlobal("fetch", () => Promise.reject(new TypeError()));
  await expect(api.get("/api/state")).rejects.toMatchObject({ code: "offline", status: 0 });
});

test("a 401 from before the latest sign-in fails, but does not sign the new one out", async () => {
  const signedOut = vi.fn();
  onSignedOut(signedOut);
  answer(401, { error: "unauthorized" });

  // Also for a change, which first has to work out its hash.
  const late = [api.get("/api/state"), api.post("/api/loans", {})];
  newSignIn();
  for (const call of late) await expect(call).rejects.toMatchObject({ code: "unauthorized", status: 401 });
  expect(signedOut).not.toHaveBeenCalled();

  await expect(api.get("/api/state")).rejects.toMatchObject({ status: 401 });
  expect(signedOut).toHaveBeenCalledOnce();
});

test("signing in waits for the calls under way, so that their cookies cannot replace the new ones", async () => {
  const sent: string[] = [];
  let slow!: (response: Response) => void;
  vi.stubGlobal("fetch", (path: string) => {
    sent.push(path);
    return path === "/api/state" ? new Promise<Response>((resolve) => (slow = resolve)) : Promise.resolve(new Response("{}"));
  });
  const state = api.get("/api/state");
  const entering = api.signIn("/api/auth/verify", {});
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(sent).toEqual(["/api/state"]);

  slow(new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 })); // a failed one is over too
  await expect(state).rejects.toMatchObject({ status: 401 });
  await entering;
  expect(sent).toEqual(["/api/state", "/api/auth/verify"]);
});
