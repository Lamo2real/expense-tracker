import { signal } from "@preact/signals";
import { defineCopy } from "../../lib/i18n";
import { inDesktopApp, installState } from "../../lib/install";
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
  sv: { ios: "Face ID", mac: "Touch ID", windows: "Windows Hello", android: "skärmlåset", linux: "skärmlåset", other: "skärmlåset" },
  en: { ios: "Face ID", mac: "Touch ID", windows: "Windows Hello", android: "screen lock", linux: "screen lock", other: "screen lock" },
});

/** What people call it on this device. Nobody needs to know the word passkey. */
export const passkeyName = () => names(installState.value.platform);

/** A face only where a face is what unlocks the device. */
export const passkeyIcon = (): IconName => (installState.value.platform === "ios" ? "faceid" : "lock");
