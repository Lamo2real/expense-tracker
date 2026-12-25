import { h, render } from "preact";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

/** Just enough of a page for Preact to draw on, because the tests run without a browser. */
class Node {
  childNodes: Node[] = [];
  parentNode: Node | null = null;
  style = { setProperty() {} };
  constructor(readonly localName: string, public data = "", readonly nodeType = 1) {}
  get text(): string { return this.data + this.childNodes.map((child) => child.text).join(" "); }
  get firstChild() { return this.childNodes[0] ?? null; }
  get nextSibling(): Node | null { return this.parentNode?.childNodes[this.parentNode.childNodes.indexOf(this) + 1] ?? null; }
  insertBefore(child: Node, next: Node | null) {
    child.remove();
    child.parentNode = this;
    this.childNodes.splice(next ? this.childNodes.indexOf(next) : this.childNodes.length, 0, child);
    return child;
  }
  appendChild(child: Node) { return this.insertBefore(child, null); }
  removeChild(child: Node) {
    this.childNodes.splice(this.childNodes.indexOf(child), 1);
    child.parentNode = null;
    return child;
  }
  remove() { this.parentNode?.removeChild(this); }
  contains(other: Node | null): boolean { return !!other && (other === this || this.contains(other.parentNode)); }
  setAttribute() {}
  removeAttribute() {}
  addEventListener(type: string, listener: (event: object) => void) { this.click = () => listener.call(this, { type }); }
  removeEventListener() {}
  focus() {}
  click() {}
  find(name: string): Node | undefined {
    return this.localName === name ? this : this.childNodes.map((child) => child.find(name)).find(Boolean);
  }
}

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
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("addEventListener", () => {});
  vi.stubGlobal("removeEventListener", () => {});
  vi.stubGlobal("scrollTo", () => {});
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {} }));
  vi.stubGlobal("document", {
    createElementNS: (_: string, name: string) => new Node(name),
    createElement: (name: string) => new Node(name),
    createTextNode: (text: string) => new Node("#text", text, 3),
  });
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
