import { afterEach, beforeEach, expect, test, vi } from "vitest";

const played: string[] = [];
const node = () => ({ connect: (next: unknown) => next });
const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} });

class FakeAudio {
  state = "running";
  currentTime = 0;
  sampleRate = 1000;
  destination = node();
  createGain = () => ({ ...node(), gain: param() });
  createBiquadFilter = () => ({ ...node(), type: "", frequency: param(), Q: param() });
  createBuffer = (_: number, length: number) => ({ getChannelData: () => new Float32Array(length) });
  createBufferSource = () => ({ ...node(), buffer: null, start() {}, stop() {} });
  createOscillator = () => {
    const tone = { ...node(), type: "", frequency: param(), start: () => void played.push(tone.type), stop() {} };
    return tone;
  };
}

type Listener = (event: { target: unknown }) => void;
let listeners: Record<string, Listener>;
let saved: Map<string, string>;

/** A control that matches the given selectors. */
const control = (...matching: string[]) => {
  const el = { matches: (selector: string) => matching.some((one) => selector.includes(one)), closest: (selector: string) => (selector.startsWith("a[href]") ? el : null) };
  return el;
};
const press = (el: unknown) => listeners.click!({ target: el });

async function load() {
  vi.resetModules();
  const sound = await import("./sound");
  sound.startSounds();
  return sound;
}

beforeEach(() => {
  vi.useFakeTimers();
  played.length = 0;
  listeners = {};
  saved = new Map();
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("AudioContext", FakeAudio);
  vi.stubGlobal("MutationObserver", class { observe() {} });
  vi.stubGlobal("document", { body: {}, addEventListener: (type: string, listener: Listener) => { listeners[type] = listener; } });
  vi.stubGlobal("localStorage", { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("a click plays the tap once", async () => {
  await load();
  press(control());
  vi.runAllTimers();
  expect(played).toEqual(["sine"]);
});

test("a click that fails straight away plays only the fail sound", async () => {
  const { failed } = await load();
  press(control());
  failed();
  failed(); // the message and the marked field come from the same failure
  vi.runAllTimers();
  expect(played).toEqual(["square", "square"]);
});

test("a control that is off plays the fail sound, a busy or sent one nothing", async () => {
  await load();
  press(control("aria-busy=true", "aria-disabled=true"));
  press(control("data-state=sent", "aria-disabled=true"));
  vi.runAllTimers();
  expect(played).toEqual([]);
  press(control("aria-disabled=true"));
  vi.runAllTimers();
  expect(played).toEqual(["square", "square"]);
});

test("mute is remembered, and switching sounds on is heard", async () => {
  let sound = await load();
  sound.setSounds(false);
  sound = await load();
  expect(sound.soundsOn.value).toBe(false);
  press(control());
  sound.failed();
  vi.runAllTimers();
  expect(played).toEqual([]);

  press(control());
  sound.setSounds(true);
  vi.runAllTimers();
  expect(played).toEqual(["sine"]);
  expect((await load()).soundsOn.value).toBe(true);
});
