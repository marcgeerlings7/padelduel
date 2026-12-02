import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import { computeBadges, type BadgeMatch, type BadgeDuo, type PlayerBadgeStats } from "@/lib/badges/compute";
import { BADGE_IDS, type BadgeId } from "@/lib/badges/definitions";
import { parseScore } from "@/lib/match/score";
import { getConfigNumber, getConfigNumberOrDefault } from "@/server/repositories/platformConfigRepository";
import { DEFAULT_FOUNDING_DUO_COUNT, FOUNDING_DUO_COUNT_KEY } from "@/server/services/ladderService";

/**
 * Badges (akkoord PO 2026-12-02). Berekent in één keer de badges van alle
 * spelers (nodig voor de zeldzaamheid) uit de historie. Het resultaat wordt
 * kort gecachet; een nieuwe badge kan dus een paar minuten later verschijnen.
 */

export type BadgeOverview = {
  players: number;
  counts: Record<string, number>;
  byUser: Record<string, { earned: BadgeId[]; stats: PlayerBadgeStats }>;
};

const BADGE_CACHE_SECONDS = 300;

type Membership = { userId: string; duoId: string; joinedAt: Date; leftAt: Date | null };
const memberAt = (ms: Membership, at: Date) => ms.joinedAt <= at && (ms.leftAt === null || ms.leftAt > at);

export async function computeBadgeOverview(now: Date = new Date()): Promise<BadgeOverview> {
  const [tierSize, foundingCount] = await Promise.all([
    getConfigNumber("rating_tier_size"),
    getConfigNumberOrDefault(FOUNDING_DUO_COUNT_KEY, DEFAULT_FOUNDING_DUO_COUNT),
  ]);

  const [memberships, duos, regions, matches, history, referrals, users] = await Promise.all([
    prisma.duoMembership.findMany({ select: { userId: true, duoId: true, joinedAt: true, leftAt: true } }),
    prisma.duo.findMany({
      select: { id: true, regionId: true, createdAt: true, currentRating: true, isActive: true },
    }),
    prisma.region.findMany({ select: { id: true, launchedAt: true } }),
    prisma.match.findMany({
      where: { status: "COMPLETED" },
      select: {
        id: true,
        scoreRaw: true,
        resultType: true,
        confirmedAt: true,
        submittedAt: true,
        challenge: { select: { challengerDuoId: true, challengedDuoId: true, checkedInAt: true } },
      },
    }),
    prisma.ratingHistory.findMany({
      select: { duoId: true, matchId: true, challengeId: true, ratingBefore: true, ratingAfter: true, isForfeit: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.user.groupBy({
      by: ["referredByUserId"],
      where: { referredByUserId: { not: null }, isActive: true },
      _count: { _all: true },
    }),
    prisma.user.findMany({ where: { memberships: { some: {} } }, select: { id: true, createdAt: true } }),
  ]);

  // Duo-afgeleiden: founding (volgorde van inschrijving), pionier, start/max-rating, koning.
  const regionLaunch = new Map(regions.map((r) => [r.id, r.launchedAt]));
  const duosByRegion = new Map<string, typeof duos>();
  for (const d of duos) duosByRegion.set(d.regionId, [...(duosByRegion.get(d.regionId) ?? []), d]);
  const founding = new Set<string>();
  const kingDuos = new Set<string>();
  for (const regionDuos of duosByRegion.values()) {
    [...regionDuos]
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
      .slice(0, foundingCount)
      .forEach((d) => founding.add(d.id));
    const active = regionDuos
      .filter((d) => d.isActive)
      .sort((a, b) => b.currentRating - a.currentRating || a.createdAt.getTime() - b.createdAt.getTime());
    if (active.length >= 5) kingDuos.add(active[0].id);
  }

  const historyByDuo = new Map<string, typeof history>();
  for (const h of history) historyByDuo.set(h.duoId, [...(historyByDuo.get(h.duoId) ?? []), h]);
  const ratingBeforeByDuoMatch = new Map<string, number>();
  for (const h of history) if (h.matchId) ratingBeforeByDuoMatch.set(`${h.duoId}:${h.matchId}`, h.ratingBefore);

  const badgeDuoById = new Map<string, BadgeDuo>();
  for (const d of duos) {
    const entries = historyByDuo.get(d.id) ?? [];
    const startRating = entries[0]?.ratingBefore ?? d.currentRating;
    const maxRating = Math.max(startRating, d.currentRating, ...entries.map((e) => e.ratingAfter));
    const launchedAt = regionLaunch.get(d.regionId) ?? null;
    badgeDuoById.set(d.id, {
      id: d.id,
      startRating,
      maxRating,
      isFounding: founding.has(d.id),
      isPioneer: launchedAt === null || d.createdAt < launchedAt,
    });
  }

  // Netto forfeit-straffen per (duo, challenge): een teruggedraaide straf telt niet.
  const forfeitNet = new Map<string, { duoId: string; at: Date; delta: number }>();
  for (const h of history) {
    if (!h.isForfeit || !h.challengeId) continue;
    const key = `${h.duoId}:${h.challengeId}`;
    const current = forfeitNet.get(key) ?? { duoId: h.duoId, at: h.createdAt, delta: 0 };
    current.delta += h.ratingAfter - h.ratingBefore;
    forfeitNet.set(key, current);
  }

  const membershipsByUser = new Map<string, Membership[]>();
  for (const ms of memberships) membershipsByUser.set(ms.userId, [...(membershipsByUser.get(ms.userId) ?? []), ms]);
  const referralCount = new Map(referrals.map((r) => [r.referredByUserId as string, r._count._all]));

  // Wedstrijden per duo, met sets vanuit het uitdagende duo.
  type ParsedMatch = (typeof matches)[number] & { at: Date; sets: { challenger: number; challenged: number }[] };
  const matchesByDuo = new Map<string, ParsedMatch[]>();
  for (const m of matches) {
    let sets: { challenger: number; challenged: number }[];
    try {
      sets = parseScore(m.scoreRaw).map((s) => ({ challenger: s.challengerGames, challenged: s.challengedGames }));
    } catch {
      continue;
    }
    const parsed = { ...m, at: m.confirmedAt ?? m.submittedAt, sets };
    for (const d of [m.challenge.challengerDuoId, m.challenge.challengedDuoId]) {
      matchesByDuo.set(d, [...(matchesByDuo.get(d) ?? []), parsed]);
    }
  }

  const byUser: BadgeOverview["byUser"] = {};
  const counts: Record<string, number> = Object.fromEntries(BADGE_IDS.map((id) => [id, 0]));

  for (const user of users) {
    const own = membershipsByUser.get(user.id) ?? [];
    const playerMatches: BadgeMatch[] = [];
    for (const ms of own) {
      for (const m of matchesByDuo.get(ms.duoId) ?? []) {
        if (!memberAt(ms, m.at)) continue;
        const isChallenger = m.challenge.challengerDuoId === ms.duoId;
        const opponentDuoId = isChallenger ? m.challenge.challengedDuoId : m.challenge.challengerDuoId;
        const sets = m.sets.map((s) =>
          isChallenger ? { own: s.challenger, opponent: s.challenged } : { own: s.challenged, opponent: s.challenger },
        );
        const ownSets = sets.filter((s) => s.own > s.opponent).length;
        playerMatches.push({
          duoId: ms.duoId,
          opponentDuoId,
          won: ownSets * 2 > sets.length,
          sets,
          resultType: m.resultType,
          ownRatingBefore: ratingBeforeByDuoMatch.get(`${ms.duoId}:${m.id}`) ?? null,
          opponentRatingBefore: ratingBeforeByDuoMatch.get(`${opponentDuoId}:${m.id}`) ?? null,
          at: m.at,
          verified: m.challenge.checkedInAt !== null,
        });
      }
    }
    const forfeitPenalties = Array.from(forfeitNet.values()).filter(
      (f) => f.delta < 0 && own.some((ms) => ms.duoId === f.duoId && memberAt(ms, f.at)),
    ).length;
    const result = computeBadges(
      {
        accountCreatedAt: user.createdAt,
        matches: playerMatches,
        forfeitPenalties,
        duos: own.map((ms) => badgeDuoById.get(ms.duoId)).filter((d): d is BadgeDuo => Boolean(d)),
        isRegionNumberOne: own.some((ms) => ms.leftAt === null && kingDuos.has(ms.duoId)),
        activatedReferrals: referralCount.get(user.id) ?? 0,
      },
      { tierSize, now },
    );
    byUser[user.id] = result;
    for (const id of result.earned) counts[id] += 1;
  }

  return { players: users.length, counts, byUser };
}

const cachedOverview = unstable_cache(() => computeBadgeOverview(), ["badge-overview"], {
  revalidate: BADGE_CACHE_SECONDS,
  tags: ["badges"],
});

export type PlayerBadges = {
  players: number;
  badges: { id: BadgeId; earned: boolean; rarity: number | null }[];
  stats: PlayerBadgeStats;
};

/** Badges van één speler, met zeldzaamheid (aandeel spelers met die badge). */
export async function getPlayerBadges(userId: string): Promise<PlayerBadges> {
  const overview = await cachedOverview();
  const own = overview.byUser[userId] ?? { earned: [], stats: { matches: 0, verified: 0, referrals: 0 } };
  return {
    players: overview.players,
    badges: BADGE_IDS.map((id) => ({
      id,
      earned: own.earned.includes(id),
      rarity: overview.players > 0 ? overview.counts[id] / overview.players : null,
    })),
    stats: own.stats,
  };
}

/** Hoeveel badges per duo op de ladder (de zeldzaamste eerst). */
export const LADDER_BADGE_LIMIT = 3;

/**
 * Badges zichtbaar voor anderen (verzoek PO 2026-12-02): per duo de
 * zeldzaamste badges van de actieve spelers samen. Founding Duo staat al als
 * eigen label op de ladder en wordt hier overgeslagen.
 */
export async function getDuoBadgeHighlights(duoIds: string[]): Promise<Map<string, BadgeId[]>> {
  const result = new Map<string, BadgeId[]>();
  if (duoIds.length === 0) return result;
  const [overview, memberships] = await Promise.all([
    cachedOverview(),
    prisma.duoMembership.findMany({ where: { duoId: { in: duoIds }, leftAt: null }, select: { duoId: true, userId: true } }),
  ]);
  const rarity = (id: BadgeId) => (overview.players > 0 ? overview.counts[id] / overview.players : 1);
  for (const duoId of duoIds) {
    const earned = new Set<BadgeId>();
    for (const m of memberships) {
      if (m.duoId !== duoId) continue;
      for (const id of overview.byUser[m.userId]?.earned ?? []) if (id !== "founding") earned.add(id);
    }
    result.set(
      duoId,
      Array.from(earned)
        .sort((a, b) => rarity(a) - rarity(b) || BADGE_IDS.indexOf(a) - BADGE_IDS.indexOf(b))
        .slice(0, LADDER_BADGE_LIMIT),
    );
  }
  return result;
}
