"use client";

import { useEffect } from "react";

/**
 * Last-resort error page, used when the root layout itself fails. It renders
 * its own document, so it can't rely on the app's stylesheet.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = typeof error === "object" && error !== null && "digest" in error ? String((error as { digest: unknown }).digest) : null;
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <html lang="en">
      <body>
        <title>Something went wrong · TOGETHER</title>
        <style>{`
          :root { color-scheme: light dark; }
          body { margin: 0; min-height: 100dvh; display: flex; align-items: center; justify-content: center;
                 font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; background: #f7f6fa; color: #15131c; }
          main { max-width: 420px; padding: 40px 28px; }
          h1 { font-size: 34px; line-height: 1.08; margin: 0 0 12px; letter-spacing: -0.035em; }
          p { margin: 0; line-height: 1.55; color: #4a505a; }
          .ref { margin-top: 12px; font: 12px ui-monospace, monospace; color: #7a8091; }
          .row { margin-top: 28px; display: flex; gap: 12px; flex-wrap: wrap; }
          button, a { font: 600 15px system-ui, sans-serif; height: 44px; padding: 0 20px; border-radius: 10px; border: 0; cursor: pointer;
                      display: inline-flex; align-items: center; text-decoration: none; }
          button { background: #14161a; color: #fff; }
          a { background: rgba(0,0,0,0.06); color: inherit; }
          button:focus-visible, a:focus-visible { outline: 3px solid #5a14fb; outline-offset: 2px; }
          @media (prefers-color-scheme: dark) {
            body { background: #0c0b12; color: #f3f2f8; } button { background: #f3f2f8; color: #0c0b12; }
            p { color: #b5bbc6; }
            a { background: rgba(255,255,255,0.1); }
          }
        `}</style>
        <main role="alert">
          <h1>Something went wrong</h1>
          <p>TOGETHER couldn&apos;t load. Please try again in a moment.</p>
          {digest && <p className="ref">Reference: {digest}</p>}
          <div className="row">
            <button type="button" onClick={() => retry()}>Try again</button>
            {/* A full reload is intended here: the app's own navigation failed. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/">Go home</a>
          </div>
        </main>
      </body>
    </html>
  );
}
