import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import "@/styles/globals.css";
import "../../../shared/icons.css";
import "../../../src/app/cosmetics.css";

export const metadata: Metadata = {
  title: { default: "TOGETHER ADMIN", template: "%s · TOGETHER ADMIN" },
  description: "Private owner console.",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = { themeColor: "#0e0f12", colorScheme: "dark light" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading the request makes every page dynamic, so Next.js applies the CSP nonce from the proxy.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  // Appearance only (not a security setting): the owner's light/dark choice, set from the top bar.
  const saved = (await cookies()).get("tga_theme")?.value;
  const preference = saved === "light" || saved === "system" ? saved : "dark";
  const theme = preference === "light" ? "light" : "dark";
  return (
    <html lang="en" className={theme} data-theme={theme} data-theme-preference={preference} suppressHydrationWarning>
      <head><script nonce={nonce} dangerouslySetInnerHTML={{ __html: `(function(){var r=document.documentElement;function a(){var p=r.dataset.themePreference;var t=p==='system'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):p;r.dataset.theme=t;r.classList.remove('dark','light');r.classList.add(t);r.style.colorScheme=t}a();matchMedia('(prefers-color-scheme: dark)').addEventListener('change',a)})();` }} /></head>
      <body>{children}</body>
    </html>
  );
}
