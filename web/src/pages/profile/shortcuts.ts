import { onAppleHomeScreen } from "../../lib/device";
import type { State } from "../../lib/types";

/** The two iPhone shortcuts that scripts/make-shortcuts.sh makes: Apple Pay, and the bank's notifications for the plastic card. */
export const shortcuts = { tap: "/Kolla.shortcut", bank: "/Kolla-bank.shortcut" };

/** False while only the owner tries them. Then nobody else sees them, and the privacy page leaves them out. */
export const forEveryone = false;

export const canTurnOn = (role: State["me"]["role"], agent: string) => (forEveryone || role === "owner") && /iPhone/.test(agent);

/** On the home screen a link to a file opens an empty page in iOS 27, so there the link opens Safari, which can download it. */
export const linkTo = (path: string, atHome = onAppleHomeScreen) => (atHome ? `x-safari-${location.origin}${path}` : path);
