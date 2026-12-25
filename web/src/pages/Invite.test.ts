import { h, render } from "preact";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Node, stubPage } from "./testPage";

/** Opens /invite in a browser where nobody is signed in. The server refuses every link, or answers with this. */
async function open(hash: string, invitation?: object) {
  const place = { pathname: "/invite", hash };
  const move = (_: unknown, __: string, to: string) => void Object.assign(place, { pathname: to, hash: "" });
  vi.stubGlobal("location", place);
  vi.stubGlobal("history", { replaceState: move, pushState: move });
  vi.stubGlobal("fetch", async (path: string) =>
    path === "/api/state"
      ? new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 })
      : invitation
        ? new Response(JSON.stringify(invitation))
        : new Response(JSON.stringify({ error: "invite_invalid" }), { status: 400 }),
  );
  const { start } = await import("../lib/store");
  const { default: Invite } = await import("./Invite");
  const page = new Node("body");
  render(h(Invite, null), page as never);
  await start();
  return { place, page };
}

afterEach(() => vi.unstubAllGlobals());

beforeEach(() => {
  vi.resetModules();
  stubPage();
});

test("someone without a link whose sign-in has ended goes to sign in", async () => {
  const { place, page } = await open("");
  await vi.waitFor(() => expect(place.pathname).toBe("/login"));
  expect(page.text).not.toContain("no longer works");
});

test("a link that the server refuses is said to be too old or used", async () => {
  const { place, page } = await open("#old");
  await vi.waitFor(() => expect(page.text).toMatch("no longer works"));
  expect(place.pathname).toBe("/invite");
});

test("accepting an invite removes the address that waited for a code", async () => {
  const removeItem = vi.fn();
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {}, removeItem });
  const { page } = await open("#good", { name: "Inga", email: "inga@example.com", lang: "en" });
  await vi.waitFor(() => expect(page.find("button")).toBeDefined());
  expect(removeItem).not.toHaveBeenCalled();
  page.find("button")!.click();
  await vi.waitFor(() => expect(removeItem).toHaveBeenCalledWith("code-sent"));
});
