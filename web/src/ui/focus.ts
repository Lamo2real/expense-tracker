let opener: HTMLElement | null = null;

/** Call before a sheet opens. A sheet that opens from another keeps what opened the first one. */
export function keepOpener() {
  const active = document.activeElement as HTMLElement | null;
  if (!active?.closest("dialog")) opener = active === document.body ? null : active;
}

/**
 * Call after a sheet has closed. The browser gives the focus back to the button that opened it, but that button can be
 * gone, or be inside a sheet that has closed too.
 */
export function returnFocus() {
  if (document.querySelector("dialog[open]")) return;
  const active = document.activeElement;
  if (active !== document.body && !active?.closest("dialog")) return;
  const target = opener?.isConnected ? opener : document.querySelector("main");
  target?.focus({ preventScroll: true });
}
