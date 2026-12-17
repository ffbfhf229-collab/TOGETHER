import { ImageResponse } from "next/og";
import { BRAND_COLORS, brandSvg } from "@/lib/brand-mark.mjs";

/** The link preview shown when someone shares TOGETHER (Open Graph and X/Twitter). */
export const alt = "TOGETHER — find friends, teammates, clubs and communities near you";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const MARK = "data:image/svg+xml;base64," + Buffer.from(brandSvg({ background: "", tight: true })).toString("base64");

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 72px 0 80px",
          color: BRAND_COLORS.white,
          backgroundColor: BRAND_COLORS.violet,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", width: 620 }}>
          <span style={{ fontSize: 34, fontWeight: 700, letterSpacing: -0.5 }}>TOGETHER</span>
          <span style={{ marginTop: 28, fontSize: 104, fontWeight: 800, lineHeight: 0.98, letterSpacing: -4 }}>Find your people.</span>
          <span style={{ marginTop: 32, fontSize: 32, lineHeight: 1.35 }}>
            Friends, teammates, verified clubs, communities and events near you.
          </span>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={MARK} width={430} height={430} alt="" />
      </div>
    ),
    size,
  );
}
