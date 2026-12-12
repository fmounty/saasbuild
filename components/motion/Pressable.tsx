"use client";

import { motion, useReducedMotion, type HTMLMotionProps } from "motion/react";
import { forwardRef } from "react";
import { spring, fade } from "./tokens";

/**
 * Interaction #1 (button press): shrinks to 0.97 on press, springs back on release or cancel.
 * Works for pointer AND keyboard (Space/Enter trigger whileTap on focusable elements).
 * Reduced motion: no scale, only a short opacity dip (DS-06).
 */
export const Pressable = forwardRef<HTMLButtonElement, HTMLMotionProps<"button">>(function Pressable(
  { type = "button", ...props },
  ref,
) {
  const reduce = useReducedMotion();
  return (
    <motion.button
      ref={ref}
      type={type}
      whileTap={reduce ? { opacity: 0.85 } : { scale: 0.97 }}
      transition={reduce ? fade : spring.press}
      {...props}
    />
  );
});
