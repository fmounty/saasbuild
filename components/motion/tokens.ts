import type { Transition } from "motion/react";

/** DESIGN_SPEC §2. Springs retarget from current position + velocity, so every animation is interruptible (DS-02/03). */
export const spring = {
  press: { type: "spring", stiffness: 700, damping: 35, mass: 0.6 },
  ui: { type: "spring", stiffness: 420, damping: 38 },
  layout: { type: "spring", stiffness: 320, damping: 34 },
  sheet: { type: "spring", stiffness: 260, damping: 30 },
} as const satisfies Record<string, Transition>;

/** DS-06: what movement becomes when the user prefers reduced motion. */
export const fade: Transition = { duration: 0.15, ease: [0.2, 0, 0, 1] };

/** DS-04: project a release so fast flicks travel further than slow drags. */
export function projectRelease(position: number, velocity: number, decay = 0.2): number {
  return position + velocity * decay;
}

/** Pick the snap point nearest to where the gesture *would* end, not where the finger let go. */
export function snapTo(points: readonly number[], position: number, velocity: number): number {
  const target = projectRelease(position, velocity);
  return points.reduce((best, p) => (Math.abs(p - target) < Math.abs(best - target) ? p : best), points[0] ?? 0);
}
