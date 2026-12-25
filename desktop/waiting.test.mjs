import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const SITE = "https://kolla.example/";
const code = readFileSync(new URL("ui/waiting.js", import.meta.url), "utf8");

/** Runs the waiting page with the given answers to its requests, one per try. */
async function start(answers) {
  const asked = [];
  const opened = [];
  const timers = [];
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  runInNewContext(code, {
    window: { __KOLLA_URL__: SITE },
    navigator: { language: "en" },
    location: { replace: (url) => opened.push(url) },
    AbortController,
    fetch: (url) => {
      asked.push(url);
      return answers.shift()();
    },
    setTimeout: (run, ms) => timers.push({ run, ms }),
    clearTimeout: (id) => (timers[id - 1].cleared = true),
  });
  await settle();
  const next = async () => {
    const timer = timers.findLast(({ cleared }) => !cleared);
    timer.run();
    await settle();
    return timer.ms;
  };
  return { asked, opened, next };
}

const fails = () => Promise.reject(new TypeError("Failed to fetch"));
const answers = () => Promise.resolve();

test("opens the site as soon as it answers", async () => {
  const page = await start([answers]);
  assert.deepEqual(page.asked, [SITE]);
  assert.deepEqual(page.opened, [SITE]);
});

test("stays on the waiting page and asks again until the site answers", async () => {
  const page = await start([fails, fails, answers]);
  assert.deepEqual(page.opened, []);
  assert.equal(await page.next(), 2_000);
  assert.deepEqual(page.opened, []);
  assert.equal(await page.next(), 2_000);
  assert.deepEqual(page.opened, [SITE]);
});

test("tries again when a started load never arrives", async () => {
  const page = await start([answers, answers]);
  assert.equal(await page.next(), 20_000);
  assert.deepEqual(page.opened, [SITE, SITE]);
});
