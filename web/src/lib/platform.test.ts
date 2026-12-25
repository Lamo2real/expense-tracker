import { expect, test } from "vitest";
import { appleUnlock, platformOf, type Platform } from "./platform";

const CHROME = "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const SAFARI = "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15";

const devices: [name: string, ua: string, touchPoints: number, finePointer: boolean, platform: Platform][] = [
  ["iPhone", `Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) ${SAFARI}`, 5, false, "ios"],
  ["iPad that says so", `Mozilla/5.0 (iPad; CPU OS 18_6 like Mac OS X) ${SAFARI}`, 5, false, "ios"],
  ["iPad as Mac", `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${SAFARI}`, 5, false, "ios"],
  ["iPad as Mac with a trackpad", `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${SAFARI}`, 5, true, "ios"],
  ["Android phone", `Mozilla/5.0 (Linux; Android 10; K) ${CHROME}`, 5, false, "android"],
  ["Android tablet as Linux", `Mozilla/5.0 (X11; Linux x86_64) ${CHROME}`, 10, false, "android"],
  ["Android tablet as Linux on ARM", `Mozilla/5.0 (X11; Linux aarch64) ${CHROME}`, 5, false, "android"],
  ["Mac", `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${CHROME}`, 0, true, "mac"],
  ["Windows", `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${CHROME}`, 0, true, "windows"],
  ["Windows with a touch screen", `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${CHROME}`, 10, false, "windows"],
  ["Linux", `Mozilla/5.0 (X11; Linux x86_64) ${CHROME}`, 0, true, "linux"],
  ["Linux in Firefox", "Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:142.0) Gecko/20100101 Firefox/142.0", 0, true, "linux"],
  ["Linux laptop with a touch screen", `Mozilla/5.0 (X11; Linux x86_64) ${CHROME}`, 10, true, "linux"],
  ["Linux on ARM", `Mozilla/5.0 (X11; Linux aarch64) ${CHROME}`, 0, true, "other"],
  ["Linux on older ARM", `Mozilla/5.0 (X11; Linux armv7l) ${CHROME}`, 0, true, "other"],
  ["Chromebook", `Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) ${CHROME}`, 0, true, "other"],
  ["Chromebook with a touch screen", `Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) ${CHROME}`, 10, true, "other"],
  ["something unknown", "", 0, false, "other"],
];

test.each(devices)("%s", (_name, ua, touchPoints, finePointer, platform) => {
  expect(platformOf({ ua, touchPoints, finePointer })).toBe(platform);
});

test.each([
  ["iPhone SE", 375, 667, "touch"],
  ["iPhone 8 Plus", 414, 736, "touch"],
  ["iPhone SE with larger text", 320, 568, "touch"],
  ["iPhone 13 mini", 375, 812, "face"],
  ["iPhone 17 Pro Max", 440, 956, "face"],
  ["iPhone Pro with larger text", 320, 693, "face"],
  ["iPhone on its side", 852, 393, "face"],
  ["iPad mini", 744, 1133, "either"],
  ["iPad Pro", 1024, 1366, "either"],
] as const)("%s unlocks with %s x %s", (_name, width, height, unlock) => {
  expect(appleUnlock({ width, height })).toBe(unlock);
});
