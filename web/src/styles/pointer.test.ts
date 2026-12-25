import { expect, test } from "vitest";

test("the pointer is the normal arrow everywhere, and only pointer.css says so", async () => {
  const { readFileSync, readdirSync } = (await import("node:fs" as string)) as {
    readFileSync(path: URL, encoding: string): string;
    readdirSync(path: URL, options: { recursive: true }): string[];
  };
  const src = new URL("../", import.meta.url);
  const read = (file: string) => readFileSync(new URL(file, src), "utf8");
  const files = readdirSync(src, { recursive: true }).filter((file) => /\.(css|tsx)$/.test(file));
  expect(files.length).toBeGreaterThan(20);
  expect(files.filter((file) => /cursor\s*:/.test(read(file)))).toEqual(["styles/pointer.css"]);

  const css = read("styles/pointer.css");
  const values = [...css.matchAll(/cursor\s*:\s*([^;]+);/g)].map(([, value]) => value);
  expect(new Set(values)).toEqual(new Set(["default !important"]));
  expect(css).toContain("*, *::before, *::after, *::backdrop {");
  expect(read("styles/base.css")).toContain('@import "./pointer.css";');
});
