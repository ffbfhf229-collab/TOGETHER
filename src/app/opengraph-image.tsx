import { ImageResponse } from "next/og";

/** The link preview shown when someone shares TOGETHER (Open Graph and X/Twitter). */
export const alt = "TOGETHER — find friends, teammates, clubs and communities near you";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const MARK =
  "data:image/svg+xml;base64," +
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="-4 -4 128 128"><defs><linearGradient id="d" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7DB8FF"/><stop offset="1" stop-color="#2F7BFF"/></linearGradient></defs><path d="M 97.855 56.688 A 38 38 0 1 1 63.312 22.145" fill="none" stroke="#FFFFFF" stroke-width="15" stroke-linecap="round"/><circle cx="86.87" cy="33.13" r="12.5" fill="url(#d)"/></svg>`,
  ).toString("base64");

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 80px",
          color: "#ffffff",
          backgroundColor: "#05060a",
          backgroundImage:
            "radial-gradient(60% 70% at 85% 10%, rgba(47,123,255,0.55), transparent 70%), radial-gradient(50% 60% at 0% 100%, rgba(124,92,255,0.45), transparent 70%)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={MARK} width={96} height={96} alt="" />
          <span style={{ fontSize: 44, letterSpacing: 6, fontWeight: 700 }}>TOGETHER</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <span style={{ fontSize: 84, fontWeight: 800, lineHeight: 1.05, letterSpacing: -2 }}>Find your people.</span>
          <span style={{ fontSize: 34, color: "rgba(255,255,255,0.72)", lineHeight: 1.35, maxWidth: 900 }}>
            Friends, teammates, verified clubs, communities and events near you.
          </span>
        </div>
        <div style={{ display: "flex", gap: 14 }}>
          {["Feed", "Planet", "Messages", "Clubs", "Events"].map((t) => (
            <span
              key={t}
              style={{
                display: "flex",
                fontSize: 24,
                padding: "10px 22px",
                borderRadius: 999,
                border: "1px solid rgba(255,255,255,0.22)",
                backgroundColor: "rgba(255,255,255,0.08)",
              }}
            >
              {t}
            </span>
          ))}
        </div>
      </div>
    ),
    size,
  );
}
