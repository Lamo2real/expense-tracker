import { afterEach, expect, test, vi } from "vitest";

afterEach(() => vi.unstubAllGlobals());

/** What current Chrome says on every Linux computer, also on ARM. */
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

async function platformWith(userAgentData: unknown) {
  vi.resetModules();
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("matchMedia", (query: string) => Object.assign(new EventTarget(), { matches: query.includes("pointer") }));
  vi.stubGlobal("navigator", { userAgent: UA, maxTouchPoints: 0, userAgentData });
  const { installState } = await import("./install");
  await new Promise((resolve) => setTimeout(resolve));
  return installState.value.platform;
}

test.each([["arm", "other"], ["x86", "linux"], ["", "linux"]])("Chrome on Linux with a %s processor is %s", async (architecture, platform) => {
  expect(await platformWith({ getHighEntropyValues: async () => ({ architecture }) })).toBe(platform);
});

test("Linux stays Linux when the browser does not tell the processor", async () => {
  expect(await platformWith(undefined)).toBe("linux");
  expect(await platformWith({ getHighEntropyValues: () => Promise.reject(new Error()) })).toBe("linux");
});
