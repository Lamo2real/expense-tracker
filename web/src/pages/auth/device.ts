import { signal } from "@preact/signals";
import { defineCopy } from "../../lib/i18n";
import { inDesktopApp, installState } from "../../lib/install";
import { appleUnlock } from "../../lib/platform";
import type { IconName } from "../../ui";

/** Whether this device can sign in with a face, finger or PIN. null until the browser has answered. */
export const canUsePasskey = signal<boolean | null>(null);

async function check(): Promise<boolean> {
  // Apple only lets signed apps use passkeys, and the Linux app's web view has none. The code by email works in both.
  if (inDesktopApp && installState.value.platform !== "windows") return false;
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false; // An old browser, or one that blocks it.
  }
}
void check().then((able) => (canUsePasskey.value = able));

const names = defineCopy({
  sv: { face: "Face ID", touch: "Touch ID", either: "Face ID eller Touch ID", windows: "Windows Hello", android: "skärmlåset", linux: "skärmlåset", other: "skärmlåset" },
  en: { face: "Face ID", touch: "Touch ID", either: "Face ID or Touch ID", windows: "Windows Hello", android: "screen lock", linux: "screen lock", other: "screen lock" },
});

function unlock() {
  const { platform } = installState.value;
  if (platform === "ios") return appleUnlock(screen);
  return platform === "mac" ? "touch" : platform;
}

/** What people call it on this device. Nobody needs to know the word passkey. */
export const passkeyName = () => names(unlock());

/** A face or a finger only where that is what unlocks the device. */
const pictures: Partial<Record<string, IconName>> = { face: "faceid", either: "faceid", touch: "touchid" };
export const passkeyIcon = (): IconName => pictures[unlock()] ?? "lock";

/** Someone just signed in with a code on a device that could use its face or finger instead. */
export const offerPasskey = signal(false);
