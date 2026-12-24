import { signal } from "@preact/signals";
import type { AnchorHTMLAttributes } from "preact";

export const path = signal(location.pathname);

addEventListener("popstate", () => {
  path.value = location.pathname;
});

export function go(to: string, { replace = false } = {}) {
  history[replace ? "replaceState" : "pushState"](null, "", to);
  path.value = location.pathname;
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
