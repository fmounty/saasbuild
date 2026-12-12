import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** A11Y-02: verify the colour tokens in globals.css actually meet WCAG contrast, in both themes. */
const css = readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8");
const [light, dark] = [css.split("@media (prefers-color-scheme: dark)")[0]!, css.split("@media (prefers-color-scheme: dark)")[1]!];

function token(block: string, name: string): string {
  const m = block.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (!m) throw new Error(`token --${name} not found`);
  return m[1]!;
}
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255).map((c) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function ratio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

const PAIRS: [fg: string, bg: string, min: number][] = [
  ["fg", "bg", 4.5],
  ["fg-muted", "bg", 4.5],
  ["fg-muted", "surface", 4.5],
  ["accent", "bg", 4.5],
  ["accent-fg", "accent", 4.5],
  ["danger", "bg", 4.5],
  ["success", "bg", 4.5],
  ["focus", "bg", 3],
];

describe.each([["light", light], ["dark", dark]])("%s theme contrast", (_name, block) => {
  it.each(PAIRS)("--%s on --%s ≥ %s:1", (fg, bg, min) => {
    expect(ratio(token(block, fg), token(block, bg))).toBeGreaterThanOrEqual(min);
  });
});
