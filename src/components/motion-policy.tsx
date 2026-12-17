"use client";

import { MotionConfig, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
import { useAppearance } from "./theme";

/** One policy for public, auth and member screens. The OS preference always wins. */
export function MotionPolicy({ children }: { children: ReactNode }) {
  const { motion } = useAppearance();
  const reduced = useReducedMotion();
  return <MotionConfig reducedMotion={motion === "reduced" || reduced ? "always" : "user"} transition={{ duration: .28, ease: [.16, 1, .3, 1] }}>{children}</MotionConfig>;
}
