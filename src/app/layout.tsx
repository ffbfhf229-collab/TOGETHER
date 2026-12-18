import type { Metadata, Viewport } from "next";
import "./globals.css";
import { APP_NAME } from "@/lib/constants";
import { PwaSetup } from "@/components/install";
import { env } from "@/server/env";
import { MotionPolicy } from "@/components/motion-policy";
import { PointerEffects } from "@/components/effects";

const DESCRIPTION = "Find friends, teammates, verified clubs, communities and events near you.";

export const metadata: Metadata = {
  metadataBase: new URL(env.appUrl),
  title: { default: `${APP_NAME} — find your people`, template: `%s · ${APP_NAME}` },
  description: DESCRIPTION,
  applicationName: APP_NAME,
  robots: { index: true, follow: true },
  manifest: "/api/manifest",
  openGraph: {
    type: "website",
    siteName: APP_NAME,
    title: `${APP_NAME} — find your people`,
    description: DESCRIPTION,
  },
  twitter: { card: "summary_large_image", title: `${APP_NAME} — find your people`, description: DESCRIPTION },
  appleWebApp: { capable: true, title: APP_NAME, statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
  // Google Search Console "HTML tag" verification: set GOOGLE_SITE_VERIFICATION to the token only.
  ...(env.googleSiteVerification ? { verification: { google: env.googleSiteVerification } } : {}),
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0c0b12" },
    { media: "(prefers-color-scheme: light)", color: "#f7f6fa" },
  ],
};

// Applies the saved theme (the device's own unless chosen otherwise), accent colour, motion,
// transparency and density before the first paint (no flash, no layout jump).
const themeScript = `(function(){try{var t=localStorage.getItem('tg-theme')||'dark';var d=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);var e=document.documentElement;e.classList.toggle('dark',d);e.style.colorScheme=d?'dark':'light';var a=localStorage.getItem('tg-accent');if(a&&a!=='blue')e.dataset.accent=a;var m=localStorage.getItem('tg-motion');if(m&&m!=='system')e.dataset.motion=m;var g=localStorage.getItem('tg-glass');if(g&&g!=='system')e.dataset.glass=g;if(localStorage.getItem('tg-density')==='compact')e.dataset.density='compact';var p=localStorage.getItem('tg-palette');if(p&&p!=='midnight')e.dataset.palette=p;}catch(_){}})();`;

// Keeps the browser's install prompt for the "Install app" button (it can fire before React loads).
const installScript = `window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__tgInstall=e;window.dispatchEvent(new Event('tg-install-change'))});window.addEventListener('appinstalled',function(){window.__tgInstall=null;window.dispatchEvent(new Event('tg-install-change'))});`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <script dangerouslySetInnerHTML={{ __html: installScript }} />
        <link rel="preload" href="/fonts/inter-latin-wght-normal.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/inter-tight-latin-wght-normal.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
      </head>
      <body className="min-h-dvh">
        <MotionPolicy>{children}</MotionPolicy>
        <PwaSetup />
        <PointerEffects />
      </body>
    </html>
  );
}
