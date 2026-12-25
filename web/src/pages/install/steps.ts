import type { PhoneBrowser } from "../../lib/platform";
import type { t } from "./copy";

type Key = Parameters<typeof t>[0];

/** What the small picture beside a step shows. */
export type Picture = "lines" | "dots" | "dots-up" | "share" | "add" | "more" | "confirm" | "install" | "app" | "copy" | "browser" | "paste";

export interface Step { picture: Picture; title: Key; text: Key }

const step = (picture: Picture, title: Key, text: Key): Step => ({ picture, title, text });

const toHome = step("add", "toHome", "toHomeText");
const confirm = step("confirm", "confirm", "confirmText");
const confirmAndroid = step("confirm", "confirm", "confirmBox");
// From iOS 26 the list opens half folded. Apple's own guide for the iPhone does not say so.
const unfold = [step("more", "more", "moreText"), step("add", "toHome", "toHomeOpen"), step("confirm", "confirm", "confirmBlue")];
const open = step("app", "open", "openText");
const openIos = step("app", "open", "openIosText"); // the sign-in in Safari does not always come along
const menu = step("dots-up", "menu", "menuTop");
const elsewhere = [step("copy", "copy", "copyText"), step("browser", "openBrowser", "openBrowserText")];

export const STEPS: Record<PhoneBrowser, Step[]> = {
  "safari-menu": [step("lines", "sideMenu", "sideMenuText"), step("share", "share", "shareMenu"), ...unfold, openIos],
  "safari-dots": [step("dots", "dots", "dotsText"), step("share", "share", "shareMenu"), ...unfold, openIos],
  safari: [step("share", "share", "shareBottom"), toHome, confirm, openIos],
  ipad: [step("share", "share", "shareTop"), ...unfold, openIos],
  "ios-chrome": [step("share", "share", "shareTop"), ...unfold, openIos],
  "ios-other": [step("share", "share", "shareAny"), ...unfold, openIos],
  "ios-inside": [...elsewhere, step("paste", "paste", "pasteIos")],
  android: [menu, step("add", "install", "installText"), step("install", "installConfirm", "installConfirmText"), open],
  samsung: [step("lines", "menu", "menuSamsung"), step("add", "samsung", "samsungText"), confirmAndroid, open],
  "android-firefox": [menu, step("add", "firefox", "firefoxText"), confirmAndroid, open],
  "android-inside": [...elsewhere, step("paste", "paste", "pasteAndroid")],
};
