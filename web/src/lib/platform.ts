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

/** How an iPhone or iPad unlocks. The browser does not say, but every iPhone with a home button has a 16:9 screen. */
export function appleUnlock({ width, height }: { width: number; height: number }): "face" | "touch" | "either" {
  const [short, long] = width < height ? [width, height] : [height, width];
  if (short >= 700) return "either"; // iPads come with both
  return long / short < 1.9 ? "touch" : "face";
}
