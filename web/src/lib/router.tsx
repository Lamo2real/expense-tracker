import { signal } from "@preact/signals";
import type { AnchorHTMLAttributes } from "preact";

export const path = signal(location.pathname);

// An open sheet has one history entry of its own, always the last one, so that Back closes the sheet and not the page.
// It stays when the sheet is closed in another way: the next sheet or page takes it over, and Back passes it. Removing
// it at once would need a second history step, which can collide with a quick next tap.
const SHEET = "sheet";
let onSheet = history.state === SHEET; // also after a reload
let ahead = false; // Back is being answered right now, and the entry it left is still there to go forward to
const sheets: { back: () => void; scroll: number }[] = [];

function takeEntry() {
  if (onSheet || sheets.length === 0) return;
  // Back closed only one of several. Not a new entry: Chrome's Back button skips those made without a tap.
  if (ahead) history.forward();
  else history.pushState(SHEET, "");
  onSheet = true;
}

/** For ui/Sheet: `back` runs when the person goes back. Call the answer when the sheet closes. */
export function sheetOpened(back: () => void): () => void {
  const sheet = { back, scroll: scrollY };
  sheets.push(sheet);
  takeEntry();
  return () => {
    sheets.splice(sheets.indexOf(sheet), 1);
    takeEntry(); // the sheet under a question that was closed with Back
  };
}

addEventListener("popstate", () => {
  const left = onSheet && history.state !== SHEET;
  const samePage = location.pathname === path.value;
  onSheet = history.state === SHEET;
  ahead = left && samePage;
  // A field in Profile saves when it is left, and Safari does not say so for a field that is taken away.
  if (!samePage) (document.activeElement as HTMLElement | null)?.blur();
  path.value = location.pathname;
  if (!left) return;
  const top = sheets.at(-1);
  if (!top) {
    ahead = false;
    if (samePage) history.back();
    return;
  }
  // The browser scrolls to where the page was when the entry was made, perhaps several sheets ago.
  if (samePage) requestAnimationFrame(() => scrollTo(0, top.scroll));
  top.back();
  queueMicrotask(() => { ahead = false; }); // after the render that this has led to
});

export function go(to: string, { replace = false } = {}) {
  // The page they are on already: only to the top, or Back would seem dead.
  if (replace || to !== location.pathname) {
    history[replace || history.state === SHEET ? "replaceState" : "pushState"](null, "", to);
    onSheet = ahead = false;
    path.value = location.pathname;
  }
  scrollTo(0, 0);
}

/** A normal link that changes page without a reload. New-tab clicks work as usual. */
export function Link(props: AnchorHTMLAttributes & { href: string }) {
  return (
    <a
      {...props}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        go(props.href);
      }}
    />
  );
}
