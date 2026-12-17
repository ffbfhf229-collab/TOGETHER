"use client";
import type { ReactNode } from "react";
// The member app's own drawing code, so the preview here is exactly what members will see.
import { AvatarArt, BackgroundArt, BannerArt, EffectArt, Nameplate } from "../../../../src/components/cosmetics/art";
import type { Cosmetic } from "../../../../src/lib/shop";

/** One cosmetic as members see it: avatar pieces on an avatar, nameplates on a name, the rest filling the frame. */
export function ArtPreview({ item, size = "md", label = "Alex Rivera" }: { item: Cosmetic; size?: "sm" | "md"; label?: ReactNode }) {
  const avatar = size === "sm" ? 30 : 76;
  let art: ReactNode;
  switch (item.kind) {
    case "banner":
    case "animated_banner":
      art = <BannerArt item={item} />;
      break;
    case "profile_background":
      art = <BackgroundArt item={item} />;
      break;
    case "profile_effect":
      art = <div className="art-night"><EffectArt item={item} /></div>;
      break;
    case "nameplate":
      art = <div className="art-center"><span className="art-name"><Nameplate item={item}>{label}</Nameplate></span></div>;
      break;
    default:
      art = (
        <div className="art-center">
          <span className="art-avatar" style={{ width: avatar, height: avatar }}>
            {item.kind === "avatar_frame" && <AvatarArt item={item} />}
            <span className="art-face" aria-hidden>AR</span>
            {item.kind === "avatar_decoration" && <AvatarArt item={item} />}
          </span>
        </div>
      );
  }
  return <div className={`art-stage ${size}${item.kind === "banner" || item.kind === "animated_banner" ? " wide" : ""}`} aria-hidden>{art}</div>;
}
