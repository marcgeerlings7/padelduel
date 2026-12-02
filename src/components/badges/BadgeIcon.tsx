import {
  Award,
  BadgeCheck,
  CircleDot,
  Crown,
  Flame,
  Flag,
  Footprints,
  Handshake,
  Megaphone,
  Medal,
  Mountain,
  RotateCcw,
  ShieldCheck,
  Star,
  Swords,
  Trophy,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { BadgeId } from "@/lib/badges/definitions";
import { cn } from "@/lib/utils";

const ICONS: Record<BadgeId, LucideIcon> = {
  matches_10: Footprints,
  matches_25: Medal,
  matches_50: Award,
  matches_100: Trophy,
  veteran: Star,
  on_fire: Flame,
  giant_killer: Zap,
  comeback: RotateCcw,
  bagel: CircleDot,
  climber: Mountain,
  king: Crown,
  word_is_word: Handshake,
  verified_10: ShieldCheck,
  rivals: Swords,
  founding: BadgeCheck,
  pioneer: Flag,
  ambassador: Megaphone,
};

/** Rond badge-embleem; grijs zolang de badge nog niet verdiend is. */
export function BadgeIcon({ id, earned, size = "md" }: { id: BadgeId; earned: boolean; size?: "xs" | "sm" | "md" }) {
  const Icon = ICONS[id];
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full",
        size === "md" ? "size-11" : size === "sm" ? "size-8" : "size-5",
        earned ? "bg-ball text-ball-foreground shadow-card" : "border border-dashed border-input bg-muted text-muted-foreground",
      )}
    >
      <Icon className={size === "md" ? "size-5" : size === "sm" ? "size-4" : "size-3"} />
    </span>
  );
}
