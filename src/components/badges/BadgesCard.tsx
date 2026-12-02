"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { BADGE_CATEGORY_LABELS, BADGE_TARGETS, BADGES, type BadgeCategory, type BadgeId } from "@/lib/badges/definitions";
import { apiFetch } from "@/lib/client/api";
import { cn } from "@/lib/utils";
import { BadgeIcon } from "./BadgeIcon";

type PlayerBadges = {
  players: number;
  badges: { id: BadgeId; earned: boolean; rarity: number | null }[];
  stats: { matches: number; verified: number; referrals: number };
};

const BY_ID = new Map(BADGES.map((b) => [b.id as BadgeId, b]));

function rarityText(rarity: number | null): string | null {
  if (rarity === null) return null;
  const pct = Math.round(rarity * 100);
  if (pct === 0) return "Nog niemand heeft deze";
  return `${pct}% van de spelers heeft deze`;
}

/** Voortgang voor badges die op een teller lopen. */
function progressOf(id: BadgeId, stats: PlayerBadges["stats"]): { current: number; target: number } | null {
  if (id.startsWith("matches_")) return { current: stats.matches, target: BADGE_TARGETS[id as "matches_10"] };
  if (id === "verified_10") return { current: stats.verified, target: BADGE_TARGETS.verified };
  if (id === "ambassador") return { current: stats.referrals, target: BADGE_TARGETS.ambassador };
  return null;
}

function useBadges() {
  const [data, setData] = useState<PlayerBadges | null | "error">(null);
  useEffect(() => {
    let cancelled = false;
    apiFetch<PlayerBadges>("/api/me/badges")
      .then((d) => !cancelled && setData(d))
      .catch(() => !cancelled && setData("error"));
    return () => {
      cancelled = true;
    };
  }, []);
  return data;
}

/**
 * Alle badges op het profiel (akkoord PO 2026-12-02): verdiend in kleur, nog
 * te halen in grijs met uitleg en voortgang, plus hoe zeldzaam elke badge is.
 */
export function BadgesCard() {
  const data = useBadges();
  if (data === "error") return null;

  const earnedCount = data ? data.badges.filter((b) => b.earned).length : 0;
  const categories = Object.keys(BADGE_CATEGORY_LABELS) as BadgeCategory[];

  return (
    <section id="badges" aria-labelledby="badges-title" className="flex scroll-mt-20 flex-col gap-4 rounded-xl border bg-card p-4 shadow-card sm:p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="badges-title" className="font-display text-xl leading-tight font-bold">
          Badges
        </h2>
        {data ? (
          <span className="text-sm text-muted-foreground tabular">
            {earnedCount} van {data.badges.length}
          </span>
        ) : null}
      </div>
      <p className="text-sm text-muted-foreground">
        Badges horen bij jou, niet bij één duo: je houdt ze ook als een duo stopt. Ze worden berekend uit je
        wedstrijden en kunnen een paar minuten later verschijnen.
      </p>
      {!data ? (
        <div role="status" aria-busy="true" className="grid gap-2 sm:grid-cols-2">
          <span className="sr-only">Badges laden…</span>
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
      ) : (
        categories.map((category) => {
          const items = data.badges.filter((b) => BY_ID.get(b.id)?.category === category);
          return (
            <div key={category} className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {BADGE_CATEGORY_LABELS[category]}
              </h3>
              <ul className="grid gap-2 sm:grid-cols-2">
                {items.map((badge) => {
                  const def = BY_ID.get(badge.id)!;
                  const progress = badge.earned ? null : progressOf(badge.id, data.stats);
                  return (
                    <li
                      key={badge.id}
                      data-earned={badge.earned || undefined}
                      className={cn(
                        "flex items-start gap-3 rounded-lg border p-3",
                        badge.earned ? "bg-background" : "bg-background/40",
                      )}
                    >
                      <BadgeIcon id={badge.id} earned={badge.earned} />
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <p className={cn("font-semibold leading-tight", !badge.earned && "text-muted-foreground")}>
                          {def.name}
                          <span className="sr-only">{badge.earned ? " (behaald)" : " (nog niet behaald)"}</span>
                        </p>
                        <p className="text-xs text-muted-foreground">{def.description}</p>
                        {progress ? (
                          <p className="text-xs text-muted-foreground tabular">
                            {Math.min(progress.current, progress.target)} / {progress.target}
                          </p>
                        ) : null}
                        {rarityText(badge.rarity) ? (
                          <p className="text-[0.6875rem] text-muted-foreground">{rarityText(badge.rarity)}</p>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })
      )}
    </section>
  );
}

/** Compacte strook op het dashboard: verdiende badges, met link naar het profiel. */
export function BadgeStrip() {
  const data = useBadges();
  if (!data || data === "error") return null;
  const earned = data.badges.filter((b) => b.earned);
  return (
    <Link
      href="/profile#badges"
      className="flex items-center gap-3 rounded-xl border bg-card p-4 no-underline shadow-card hover:bg-accent sm:p-5"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className="font-display text-lg leading-tight font-bold text-foreground">
          Jouw badges <span className="text-sm font-normal text-muted-foreground tabular">{earned.length} van {data.badges.length}</span>
        </p>
        {earned.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5" aria-label="Behaalde badges">
            {earned.map((b) => (
              <li key={b.id} title={BY_ID.get(b.id)?.name}>
                <BadgeIcon id={b.id} earned size="sm" />
                <span className="sr-only">{BY_ID.get(b.id)?.name}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Speel je eerste wedstrijden om badges te verdienen.</p>
        )}
      </div>
      <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
    </Link>
  );
}
