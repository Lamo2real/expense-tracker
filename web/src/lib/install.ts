/** Knows whether Kolla is installed and can show the browser's own install question. Import it at start: the event comes early. */
import { signal } from "@preact/signals";

type Platform = "ios" | "android" | "mac" | "windows" | "other";
export interface InstallState { installed: boolean; canPrompt: boolean; platform: Platform }

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const KEY = "kolla-installed";
const DOWNLOADED = "kolla-downloaded";
const standalone = matchMedia("(display-mode: standalone)");
let pending: InstallPromptEvent | null = null;

function detectPlatform(): Platform {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua)) return "ios";
  if (/Android/.test(ua)) return "android";
  if (/Macintosh/.test(ua)) return navigator.maxTouchPoints > 1 ? "ios" : "mac"; // iPads say they are Macs
  if (/Windows/.test(ua)) return "windows";
  return "other";
}

/** Kolla's own Mac or Windows app, which sets this before the page starts. */
export const inDesktopApp = (window as { __DESKTOP__?: boolean }).__DESKTOP__ === true;

function runsAsApp(): boolean {
  return (
    inDesktopApp ||
    (navigator as { standalone?: boolean }).standalone === true ||
    standalone.matches
  );
}

// Storage can be blocked by the browser; then we simply do not remember.
function remembered(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function remember(key: string, yes: boolean): void {
  try {
    if (yes) localStorage.setItem(key, "1");
    else localStorage.removeItem(key);
  } catch {
    // Not remembered.
  }
}

function markInstalled(): void {
  pending = null;
  remember(KEY, true);
  installState.value = { ...installState.value, installed: true, canPrompt: false };
}

export const installState = signal<InstallState>({
  installed: runsAsApp() || remembered(KEY),
  canPrompt: false,
  platform: detectPlatform(),
});

/** A browser cannot see the Mac or Windows app, so the download itself is what we remember. */
export const wasDownloaded = () => remembered(DOWNLOADED);
export const markDownloaded = () => remember(DOWNLOADED, true);

if (runsAsApp()) remember(KEY, true);
standalone.addEventListener("change", () => standalone.matches && markInstalled());
window.addEventListener("appinstalled", markInstalled);

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  if (runsAsApp()) return;
  // The browser only offers this when the app is not installed, so it also tells us about an uninstall.
  pending = event as InstallPromptEvent;
  remember(KEY, false);
  installState.value = { ...installState.value, installed: false, canPrompt: true };
});

/** Shows the browser's install question. True if the person said yes. Each offer works once. */
export async function promptInstall(): Promise<boolean> {
  const offer = pending;
  if (!offer) return false;
  pending = null;
  installState.value = { ...installState.value, canPrompt: false };
  await offer.prompt();
  return (await offer.userChoice).outcome === "accepted";
}
