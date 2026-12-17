"use client";

import type { ReactNode } from "react";
import { motion } from "motion/react";
import { cn } from "@/lib/cn";

// Reduced motion is handled app-wide by MotionPolicy in the root layout:
// transforms are skipped and fades stay, so nothing here branches on it and the
// server and the browser render the same first frame.

const EASE = [0.16, 1, 0.3, 1] as const;

/** Fades and lifts its children in when they scroll into view (once). */
export function Reveal({ children, className, delay = 0, y = 14 }: { children: ReactNode; className?: string; delay?: number; y?: number }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "0px 0px -8% 0px" }}
      transition={{ duration: 0.55, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  );
}

/**
 * Opens a section page: what it is for on the left, a photograph on the right.
 * The text never sits on the picture, so neither has to be dimmed.
 */
export function PageLead({ image, alt, title, text, actions, className, focus = "center" }: {
  image: string; alt: string; title: ReactNode; text?: ReactNode; actions?: ReactNode; className?: string;
  /** Which part of the photo stays in frame (CSS object-position). */
  focus?: string;
}) {
  return (
    <section className={cn("frame frame-hero grid items-center gap-x-10 gap-y-5 overflow-hidden p-4 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] sm:p-6 lg:p-8", className)}>
      <div>
        <h2 className="text-title-2 sm:text-title-1">{title}</h2>
        {text && <p className="mt-2.5 max-w-[46ch] text-body text-fg-2">{text}</p>}
        {actions && <div className="mt-5 flex flex-wrap gap-2.5">{actions}</div>}
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={image} alt={alt} decoding="async" className="order-first h-36 w-full rounded-[18px] object-cover shadow-[var(--shadow-card)] sm:order-none sm:h-52 lg:h-64" style={{ objectPosition: focus }} />
    </section>
  );
}
