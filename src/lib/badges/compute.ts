import { BADGE_TARGETS as T, type BadgeId } from "./definitions";

/**
 * Pure badgeberekening per speler (akkoord PO 2026-12-02). De service levert
 * de historie van de speler aan (alleen wedstrijden uit de periode dat hij lid
 * was van het duo); hier wordt alleen geteld.
 */

export type BadgeMatch = {
  duoId: string;
  opponentDuoId: string;
  won: boolean;
  /** Sets vanuit het perspectief van de speler. */
  sets: { own: number; opponent: number }[];
  resultType: "PLAYED" | "WALKOVER" | "RETIRED";
  ownRatingBefore: number | null;
  opponentRatingBefore: number | null;
  at: Date;
  verified: boolean;
};

export type BadgeDuo = {
  id: string;
  startRating: number;
  maxRating: number;
  isFounding: boolean;
  /** Ingeschreven voordat de regio openging. */
  isPioneer: boolean;
};

export type PlayerBadgeInput = {
  accountCreatedAt: Date;
  matches: BadgeMatch[];
  /** Aantal netto forfeit-straffen (na eventuele correcties via een geschil). */
  forfeitPenalties: number;
  duos: BadgeDuo[];
  isRegionNumberOne: boolean;
  activatedReferrals: number;
};

export type PlayerBadgeStats = { matches: number; verified: number; referrals: number };

const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

export function computeBadges(
  input: PlayerBadgeInput,
  options: { tierSize: number; now: Date },
): { earned: BadgeId[]; stats: PlayerBadgeStats } {
  const { matches } = input;
  const earned = new Set<BadgeId>();
  const tier = (rating: number) => Math.floor(rating / options.tierSize);

  const played = matches.length;
  if (played >= T.matches_10) earned.add("matches_10");
  if (played >= T.matches_25) earned.add("matches_25");
  if (played >= T.matches_50) earned.add("matches_50");
  if (played >= T.matches_100) earned.add("matches_100");
  if (played >= 1 && options.now.getTime() - input.accountCreatedAt.getTime() >= YEAR_MS) earned.add("veteran");

  // On fire: reeks per duo, chronologisch.
  const byDuo = new Map<string, BadgeMatch[]>();
  for (const m of [...matches].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    byDuo.set(m.duoId, [...(byDuo.get(m.duoId) ?? []), m]);
  }
  for (const duoMatches of byDuo.values()) {
    let streak = 0;
    for (const m of duoMatches) {
      streak = m.won ? streak + 1 : 0;
      if (streak >= T.onFireStreak) earned.add("on_fire");
    }
  }

  for (const m of matches) {
    if (!m.won) continue;
    if (
      m.ownRatingBefore !== null &&
      m.opponentRatingBefore !== null &&
      tier(m.opponentRatingBefore) - tier(m.ownRatingBefore) >= T.giantKillerTiers
    ) {
      earned.add("giant_killer");
    }
    if (m.resultType === "PLAYED" && m.sets.length >= 2 && m.sets[0].own < m.sets[0].opponent) earned.add("comeback");
    if (m.resultType === "PLAYED" && m.sets.some((s) => s.own === 6 && s.opponent === 0)) earned.add("bagel");
  }

  if (input.duos.some((d) => tier(d.maxRating) - tier(d.startRating) >= T.climberTiers)) earned.add("climber");
  if (input.isRegionNumberOne) earned.add("king");

  if (played >= T.wordIsWordMatches && input.forfeitPenalties === 0) earned.add("word_is_word");
  const verified = matches.filter((m) => m.verified).length;
  if (verified >= T.verified) earned.add("verified_10");

  const perOpponent = new Map<string, number>();
  for (const m of matches) perOpponent.set(m.opponentDuoId, (perOpponent.get(m.opponentDuoId) ?? 0) + 1);
  if (Array.from(perOpponent.values()).some((n) => n >= T.rivals)) earned.add("rivals");

  if (input.duos.some((d) => d.isFounding)) earned.add("founding");
  if (input.duos.some((d) => d.isPioneer)) earned.add("pioneer");
  if (input.activatedReferrals >= T.ambassador) earned.add("ambassador");

  return {
    earned: Array.from(earned),
    stats: { matches: played, verified, referrals: input.activatedReferrals },
  };
}

/** Zeldzaamheid: aandeel spelers (0..1) dat de badge heeft; null zonder spelers. */
export function badgeRarity(count: number, players: number): number | null {
  return players > 0 ? count / players : null;
}
