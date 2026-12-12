/**
 * Concentric border radius (DESIGN_SPEC §5):
 *   inner = max(outer − (padding + border), outer ÷ 2)
 * The border counts as part of the gap. Big gaps are clamped so the inner shape never drops
 * below half the outer radius.
 */
export function innerRadius(outer: number, padding: number, border = 0): number {
  if (![outer, padding, border].every((n) => Number.isFinite(n) && n >= 0)) {
    throw new RangeError("radius, padding and border must be finite, non-negative numbers");
  }
  return Math.max(outer - (padding + border), outer / 2);
}

/** Same rule as a CSS expression, for use with custom properties. */
export const innerRadiusCss = (outer = "var(--r-outer)", pad = "var(--pad)", bw = "var(--bw, 0px)") =>
  `max(calc(${outer} - ${pad} - ${bw}), calc(${outer} / 2))`;

/** Outer radius scale. Inner radii are always derived, never picked. */
export const RADIUS = { xs: 6, sm: 10, md: 14, lg: 20, xl: 28 } as const;
