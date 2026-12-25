import { signal } from "@preact/signals";

/** Click sounds, made with the Web Audio API, so there are no files to load. */
interface Layer {
  w: OscillatorType | "noise"; // the wave
  f: number; // Hz
  to?: number; // Hz it slides to
  d: number; // seconds
  g: number; // loudness, 0 to 1
  at?: number; // seconds after the start
  filter?: BiquadFilterType; // noise only
  q?: number;
}

const VOLUME = 0.35;

const clicks: Record<string, Layer[]> = {
  "Screen Tap": [{ w: "sine", f: 1200, d: 0.035, g: 0.5 }, { w: "noise", filter: "bandpass", f: 3000, q: 2, d: 0.012, g: 0.3 }],
};
const fails: Record<string, Layer[]> = {
  "Double Buzz": [{ w: "square", f: 150, d: 0.08, g: 0.3 }, { w: "square", f: 150, d: 0.1, g: 0.3, at: 0.11 }],
};

const KEY = "sounds";
function savedOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true; // storage can be blocked
  }
}

export const soundsOn = signal(savedOn());

export function setSounds(on: boolean) {
  soundsOn.value = on;
  wake(); // so that switching it on is heard
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    // Not remembered on this device, but still used now.
  }
}

let ctx: AudioContext | undefined;

/** Browsers allow sound only from a click or a key press, so this must run inside one. */
function wake() {
  if (!soundsOn.value || typeof AudioContext === "undefined") return;
  if (!ctx) {
    // On iPhone: mix with the person's music instead of stopping it, and follow the silent switch.
    const { audioSession } = navigator as { audioSession?: { type: string } };
    if (audioSession) audioSession.type = "ambient";
    ctx = new AudioContext({ latencyHint: "interactive" });
  }
  if (ctx.state !== "running") ctx.resume().catch(() => {});
}

function source(ctx: AudioContext, layer: Layer, start: number, end: number, out: AudioNode): AudioScheduledSourceNode {
  if (layer.w !== "noise") {
    const tone = ctx.createOscillator();
    tone.type = layer.w;
    tone.frequency.setValueAtTime(layer.f, start);
    if (layer.to) tone.frequency.exponentialRampToValueAtTime(layer.to, end);
    tone.connect(out);
    return tone;
  }
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * layer.d), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const noise = ctx.createBufferSource();
  noise.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = layer.filter ?? "bandpass";
  filter.frequency.value = layer.f;
  filter.Q.value = layer.q ?? 1;
  noise.connect(filter).connect(out);
  return noise;
}

function play(layers: Layer[] | undefined, volume: number) {
  if (!ctx || !layers || !soundsOn.value) return;
  for (const layer of layers) {
    const start = ctx.currentTime + 0.01 + (layer.at ?? 0);
    const end = start + layer.d;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(Math.max(layer.g * volume, 0.0002), start + 0.002);
    amp.gain.exponentialRampToValueAtTime(0.0001, end);
    amp.connect(ctx.destination);
    const sound = source(ctx, layer, start, end, amp);
    sound.start(start);
    sound.stop(end);
  }
}

export const ClickSounds = {
  click: (name = "Screen Tap", volume = VOLUME) => play(clicks[name], volume),
  fail: (name = "Double Buzz", volume = VOLUME) => play(fails[name], volume),
  clickNames: Object.keys(clicks),
  failNames: Object.keys(fails),
};

/* One sound per action: a click waits this long, too short to hear, to see whether it fails straight away. */
const WAIT_MS = 40;
const SAME_FAIL_MS = 400; // a message and a marked field can come from the same failure
let waiting: number | undefined;
let failedAt = -Infinity;
let typedAt = -Infinity;

/** Something the person did went wrong. */
export function failed() {
  clearTimeout(waiting);
  const now = performance.now();
  if (now - failedAt < SAME_FAIL_MS) return;
  failedAt = now;
  ClickSounds.fail();
}

function clicked(control: Element) {
  clearTimeout(waiting);
  waiting = window.setTimeout(() => {
    // Pressing again with the same mistake left changes nothing on the page, so the form itself is asked.
    const form = control.matches("button[type=submit]") && control.closest("form");
    if (form && form.querySelector("[aria-invalid=true], .choice-missing")) failed();
    else ClickSounds.click();
  }, WAIT_MS);
}

const CONTROL = "a[href], button, summary, select, input[type=radio], input[type=checkbox]";
const ERROR = "[role=alert], [aria-invalid=true]";

/** Called once, when the app starts. Listens to the whole page, so no button needs to know about sounds. */
export function startSounds() {
  const early = { capture: true, passive: true } as const;

  // Clicking a label also clicks its own field, and only that second click counts.
  document.addEventListener("click", ({ target }) => {
    const control = (target as Element).closest(CONTROL);
    // Busy, or a send button that already says "sent": nothing happens, so nothing is heard.
    if (!control || control.matches("[aria-busy=true], [data-state=sent]")) return;
    wake();
    if (control.matches("[aria-disabled=true]")) failed();
    else clicked(control);
  }, early);

  document.addEventListener("change", ({ target }) => {
    if ((target as Element).matches("select")) clicked(target as Element);
  }, early);

  // A disabled control gets no click event.
  document.addEventListener("pointerup", ({ target }) => {
    if (!(target as Element).closest(":is(button, select, input):disabled, label:has(:disabled)")) return;
    wake();
    failed();
  }, early);

  document.addEventListener("keydown", wake, early);
  document.addEventListener("input", () => { typedAt = performance.now(); }, early);

  // Errors that come later, such as a wrong code. Not the hints that show while someone types.
  new MutationObserver((changes) => {
    if (performance.now() - typedAt < WAIT_MS) return;
    const isError = changes.some(({ type, target, addedNodes }) =>
      type === "attributes"
        ? (target as Element).matches(ERROR)
        : [...addedNodes].some((node) => node instanceof Element && (node.matches(ERROR) || node.querySelector(ERROR))));
    if (isError) failed();
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-invalid"] });
}
