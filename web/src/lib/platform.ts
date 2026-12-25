/** Which system this is. Only used on the device, to offer the right way to install. Takes what the browser says, so it can be tested. */
export type Platform = "ios" | "android" | "mac" | "windows" | "linux" | "other";

export function platformOf({ ua, touchPoints, finePointer }: { ua: string; touchPoints: number; finePointer: boolean }): Platform {
  if (/iPhone|iPad|iPod/.test(ua)) return "ios";
  if (/Android/.test(ua)) return "android";
  if (/Macintosh/.test(ua)) return touchPoints > 1 ? "ios" : "mac"; // iPads say they are Macs
  if (/Windows/.test(ua)) return "windows";
  if (/Linux/.test(ua)) {
    if (touchPoints > 0 && !finePointer) return "android"; // large Android tablets say they are Linux computers
    return /aarch64|armv/.test(ua) ? "other" : "linux"; // Kolla.deb is only built for x86_64
  }
  return "other"; // Chromebooks too: they say CrOS
}

const SMALLEST_IPAD = 700; // the short side

/** How an iPhone or iPad unlocks. The browser does not say, but every iPhone with a home button has a 16:9 screen. */
export function appleUnlock({ width, height }: { width: number; height: number }): "face" | "touch" | "either" {
  const [short, long] = width < height ? [width, height] : [height, width];
  if (short >= SMALLEST_IPAD) return "either"; // iPads come with both
  return long / short < 1.9 ? "touch" : "face";
}

/** The browsers on phones where adding to the home screen is done in different ways. "inside": a page opened inside another app. */
export type PhoneBrowser =
  | "safari-menu" | "safari-dots" | "safari" | "ipad" | "ios-chrome" | "ios-other" | "ios-inside"
  | "android" | "samsung" | "android-firefox" | "android-inside";

const INSIDE = /FBAN|FBAV|FB_IAB|Instagram|\bLine\/|MicroMessenger|Snapchat|musical_ly|trill_|BytedanceWebview|LinkedInApp|Pinterest|\bGSA\/|; wv\)/;

export function phoneBrowser(platform: "ios" | "android", ua: string, { width, height }: { width: number; height: number }): PhoneBrowser {
  if (platform === "android") {
    if (INSIDE.test(ua)) return "android-inside";
    if (/SamsungBrowser/.test(ua)) return "samsung";
    return /Firefox/.test(ua) ? "android-firefox" : "android";
  }
  if (INSIDE.test(ua) || !/Safari\//.test(ua)) return "ios-inside";
  if (/CriOS/.test(ua)) return "ios-chrome";
  if (/FxiOS|EdgiOS|OPT\/|OPiOS|DuckDuckGo|Brave/.test(ua)) return "ios-other";
  // An iPhone that asks for desktop pages says it is a Mac, as every iPad does. Only the size tells them apart.
  if (!/iPhone|iPod/.test(ua) && Math.min(width, height) >= SMALLEST_IPAD) return "ipad";
  // Safari no longer tells the version of iOS, but its own version has the same number.
  const version = Number(/Version\/(\d+)/.exec(ua)?.[1] ?? 0);
  if (version >= 27) return "safari-menu";
  return version === 26 ? "safari-dots" : "safari";
}
