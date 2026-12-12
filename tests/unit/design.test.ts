import { describe, expect, it } from "vitest";
import { innerRadius } from "@/lib/design/radius";
import { projectRelease, snapTo } from "@/components/motion/tokens";

describe("concentric radius (DESIGN_SPEC §5)", () => {
  it.each([
    // outer, padding, border, expected
    [20, 8, 1, 11],
    [24, 8, 1, 15],
    [24, 16, 1, 12], // big gap → clamped to half
    [16, 4, 0, 12],
    [12, 12, 0, 6], // would be square → clamped
  ])("outer %i, padding %i, border %i → %i", (o, p, b, want) => {
    expect(innerRadius(o, p, b)).toBe(want);
  });

  it("counts the border in the subtraction", () => {
    expect(innerRadius(24, 4, 2)).toBe(18);
    expect(innerRadius(24, 4, 0)).toBe(20);
  });

  it("never goes below half the outer radius", () => {
    for (let pad = 0; pad < 40; pad++) expect(innerRadius(20, pad, 1)).toBeGreaterThanOrEqual(10);
  });

  it("rejects nonsense input", () => {
    expect(() => innerRadius(-1, 2)).toThrow(RangeError);
    expect(() => innerRadius(Number.NaN, 2)).toThrow(RangeError);
  });
});

describe("momentum (DS-04)", () => {
  it("a fast flick travels further than a slow drag released at the same spot", () => {
    expect(projectRelease(100, 2000)).toBeGreaterThan(projectRelease(100, 200));
  });
  it("snaps to the point nearest the projected position, not the release position", () => {
    const points = [0, 300, 600];
    expect(snapTo(points, 120, 0)).toBe(0); // slow: stays
    expect(snapTo(points, 120, 1500)).toBe(300); // fast flick: goes on to the next
  });
});
