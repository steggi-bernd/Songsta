import { Heart } from "lucide-react";
import { useSettings } from "../stores/settings";

/**
 * Liked Songs' own cover: a heart on a gradient of the accent colour — the
 * same wherever the list shows up (the library panel and its icon rail, the
 * library page), never one song's artwork standing in for the whole list.
 */
export function LikedCover({ className = "", heartClassName = "w-5 h-5" }: { className?: string; heartClassName?: string }) {
  return (
    <span aria-hidden className={`relative grid place-items-center overflow-hidden bg-[#141418] ${className}`}>
      <span className="absolute inset-0 bg-gradient-to-br from-accent to-accent/25" />
      <Heart className={`relative fill-white text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.35)] ${heartClassName}`} />
    </span>
  );
}

/**
 * The cover of the list itself: the picture chosen for it on its page ("Edit", the user's wish of
 * 2026-12-05), else the heart. An artist's liked songs keep the heart (LikedCover).
 */
export function LikedListCover({ className = "", heartClassName = "w-5 h-5" }: { className?: string; heartClassName?: string }) {
  const picture = useSettings((s) => s.likedCover);
  if (!picture) return <LikedCover className={className} heartClassName={heartClassName} />;
  return (
    <span aria-hidden className={`relative block overflow-hidden bg-[#141418] ${className}`}>
      <img src={picture} alt="" className="absolute inset-0 w-full h-full object-cover" draggable={false} />
    </span>
  );
}
