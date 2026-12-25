/** Knows whether Kolla is installed and can show the browser's own install question. Import it at start: the event comes early. */
import { signal } from "@preact/signals";
import { onAppleHomeScreen, remember, remembered } from "./device";
import { platformOf, type Platform } from "./platform";

export interface InstallState { installed: boolean; canPrompt: boolean; platform: Platform }

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const KEY = "kolla-installed";
const DOWNLOADED = "kolla-downloaded";
const standalone = matchMedia("(display-mode: standalone)");
let pending: InstallPromptEvent | null = null;

/** Kolla's own Mac, Windows or Linux app, which sets this before the page starts. */
export const inDesktopApp = (window as { __DESKTOP__?: boolean }).__DESKTOP__ === true;

export function runsAsApp(): boolean {
  return (
    inDesktopApp ||
    onAppleHomeScreen ||
    standalone.matches
  );
}

/** Also when the person says so: Safari cannot see what is on the home screen. */
export function markInstalled(): void {
  pending = null;
  remember(KEY, true);
  installState.value = { ...installState.value, installed: true, canPrompt: false };
}

export const installState = signal<InstallState>({
  installed: runsAsApp() || remembered(KEY),
  canPrompt: false,
  platform: platformOf({
    ua: navigator.userAgent,
    touchPoints: navigator.maxTouchPoints,
    finePointer: matchMedia("(any-pointer: fine)").matches,
  }),
});

// Chrome says x86_64 on every Linux computer, and only tells the real one when asked. Kolla.deb cannot be installed on ARM.
interface ClientHints { getHighEntropyValues(hints: string[]): Promise<{ architecture?: string }> }
const hints = (navigator as { userAgentData?: ClientHints }).userAgentData;
if (installState.value.platform === "linux") {
  hints?.getHighEntropyValues(["architecture"]).then(
    ({ architecture }) => {
      if (architecture === "arm") installState.value = { ...installState.value, platform: "other" };
    },
    () => {}, // Not told, so it stays Linux.
  );
}

/** A browser cannot see Kolla's own computer app, so the download itself is what we remember. */
export const wasDownloaded = () => remembered(DOWNLOADED);
export const markDownloaded = () => remember(DOWNLOADED, true);

if (runsAsApp()) remember(KEY, true);
standalone.addEventListener("change", () => standalone.matches && markInstalled());
window.addEventListener("appinstalled", markInstalled);

// Chrome on Android can tell that Kolla is already there. No other browser can.
interface Related { getInstalledRelatedApps?(): Promise<unknown[]> }
if (installState.value.platform === "android" && !installState.value.installed) {
  (navigator as Related).getInstalledRelatedApps?.().then((apps) => apps.length > 0 && markInstalled(), () => {});
}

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
