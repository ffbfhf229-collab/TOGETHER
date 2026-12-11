"use client";

import { Fragment, useRef, type ReactNode } from "react";
import { motion, useScroll, useTransform } from "motion/react";
import { cn } from "@/lib/cn";

// Reduced motion is handled app-wide by <MotionConfig reducedMotion="user"> (providers):
// transforms are skipped and fades stay. Components here never branch on it themselves,
// so the server and the browser render the same first frame (no hydration mismatch).

const EASE = [0.16, 1, 0.3, 1] as const;

/** Words rise in one after another. */
export function RevealText({ text, className, delay = 0, as: Tag = "span" }: { text: string; className?: string; delay?: number; as?: "span" | "h1" | "h2" | "p" }) {
  const words = text.split(" ");
  return (
    <Tag className={className} aria-label={text}>
      {words.map((w, i) => (
        <Fragment key={i}>
          <span aria-hidden className="inline-block overflow-hidden pb-[0.08em] align-bottom">
            <motion.span
              className="inline-block"
              initial={{ y: "105%", opacity: 0 }}
              animate={{ y: "0%", opacity: 1 }}
              transition={{ duration: 0.7, ease: EASE, delay: delay + i * 0.045 }}
            >
              {w}
            </motion.span>
          </span>
          {/* The space sits between the boxes: inside an inline-block it would collapse. */}
          {i < words.length - 1 && " "}
        </Fragment>
      ))}
    </Tag>
  );
}

/** Fades and lifts its children in when they scroll into view (once). */
export function Reveal({ children, className, delay = 0, y = 14 }: { children: ReactNode; className?: string; delay?: number; y?: number }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "0px 0px -8% 0px" }}
      transition={{ duration: 0.6, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  );
}

/**
 * A photographic band at the top of a section page: the image drifts a little
 * slower than the page (parallax), the headline rises in word by word. The
 * text sits on a dark scrim so it stays readable on any photo.
 */
export function HeroBand({
  image, alt, eyebrow, title, accent, text, actions, className, compact = false, focus = "center",
}: {
  image: string; alt: string; eyebrow?: string; title: string; accent?: string; text?: ReactNode; actions?: ReactNode; className?: string;
  /** A shorter band for list pages, where the content below matters most. */
  compact?: boolean;
  /** Which part of the photo stays in frame (CSS object-position). */
  focus?: string;
}) {
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end start"] });
  const y = useTransform(scrollYProgress, [0, 1], ["0%", "18%"]);
  const scale = useTransform(scrollYProgress, [0, 1], [1.06, 1.12]);
  return (
    <section ref={ref} className={cn("relative isolate overflow-hidden rounded-[28px] border border-line bg-black text-white", className)}>
      {/* The parallax is a scroll-linked transform: the stylesheet switches it off for reduced motion. */}
      <motion.div className="absolute inset-0 -z-10 motion-reduce:!transform-none" style={{ y, scale }}>
        <motion.img
          src={image}
          alt={alt}
          decoding="async"
          fetchPriority="high"
          initial={{ opacity: 0 }}
          animate={{ opacity: 0.85 }}
          transition={{ duration: 1.1, ease: EASE }}
          className="size-full object-cover"
          style={{ objectPosition: focus }}
        />
      </motion.div>
      <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(100deg,rgba(6,7,11,0.92)_0%,rgba(6,7,11,0.72)_42%,rgba(6,7,11,0.18)_100%)]" />
      <div aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(80%_120%_at_0%_100%,color-mix(in_srgb,var(--violet)_32%,transparent),transparent_60%)]" />
      <div className={cn("max-w-2xl", compact ? "px-5 py-6 sm:px-8 sm:py-8" : "px-6 py-9 sm:px-10 sm:py-12")}>
        {eyebrow && (
          <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.5 }} className="text-overline-label !text-white/60">
            {eyebrow}
          </motion.p>
        )}
        <h2 className={cn("mt-2 font-display leading-[1.04] font-semibold tracking-[-0.035em]", compact ? "text-[24px] sm:text-[32px]" : "text-[30px] sm:text-[42px]")}>
          <RevealText text={title} className="block" />
          {accent && <RevealText text={accent} delay={0.18} className="block text-white/55" />}
        </h2>
        {text && (
          <motion.p initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: EASE, delay: 0.35 }} className={cn("max-w-xl leading-relaxed text-white/75", compact ? "mt-2.5 text-callout" : "mt-4 text-body")}>
            {text}
          </motion.p>
        )}
        {actions && (
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: EASE, delay: 0.45 }} className={cn("flex flex-wrap gap-2.5", compact ? "mt-4" : "mt-6")}>
            {actions}
          </motion.div>
        )}
      </div>
    </section>
  );
}
