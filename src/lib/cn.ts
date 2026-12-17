import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Custom typography tokens are sizes, not colors. Otherwise text-callout can
// silently remove text-white from a primary button (and other semantic colors).
const twMerge = extendTailwindMerge({ extend: { theme: { text: ["display", "title-1", "title-2", "title-3", "body", "callout", "caption", "micro", "overline"] } } });

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));
