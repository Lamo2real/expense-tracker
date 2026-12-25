import { vi } from "vitest";

/** Just enough of a page for Preact to draw on, because the tests run without a browser. */
export class Node {
  childNodes: Node[] = [];
  parentNode: Node | null = null;
  style = { setProperty() {} };
  attributes: Record<string, string> = {};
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
  setAttribute(name: string, value: string) { this.attributes[name] = String(value); }
  removeAttribute() {}
  addEventListener(type: string, listener: (event: object) => void) { this.click = () => listener.call(this, { type, preventDefault() {} }); }
  removeEventListener() {}
  focus() {}
  click() {}
  close() {} // a dialog
  find(name: string, attribute = "", value = ""): Node | undefined {
    if (this.localName === name && (!attribute || this.attributes[attribute] === value)) return this;
    return this.childNodes.map((child) => child.find(name, attribute, value)).find(Boolean);
  }
}

export function stubPage() {
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("addEventListener", () => {});
  vi.stubGlobal("removeEventListener", () => {});
  vi.stubGlobal("scrollTo", () => {});
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {} }));
  vi.stubGlobal("HTMLElement", Node);
  vi.stubGlobal("document", {
    querySelector: () => null,
    createElementNS: (_: string, name: string) => new Node(name),
    createElement: (name: string) => new Node(name),
    createTextNode: (text: string) => new Node("#text", text, 3),
  });
}
