/**
 * Automatische signalen voor beheerders (akkoord PO 2026-12-02): patronen die
 * op afgesproken of verzonnen uitslagen kunnen wijzen. Een signaal is geen
 * oordeel; de beheerder kijkt en beslist (bijv. via een geschil of door het
 * account te deactiveren). Alles is afgeleid uit bevestigde wedstrijden en de
 * ratinghistorie, er wordt niets opgeslagen.
 *
 * Pure functies, geen I/O.
 */

export const SIGNAL_CONFIG_KEYS = {
  windowDays: "signal_window_days",
  pairMinMatches: "signal_pair_min_matches",
  ratingGainPoints: "signal_rating_gain_points",
  unverifiedMinMatches: "signal_unverified_min_matches",
} as const;

export type SignalConfig = {
  windowDays: number;
  pairMinMatches: number;
  ratingGainPoints: number;
  unverifiedMinMatches: number;
};

export const DEFAULT_SIGNAL_CONFIG: SignalConfig = {
  windowDays: 60,
  pairMinMatches: 4,
  ratingGainPoints: 150,
  unverifiedMinMatches: 5,
};

export type SignalMatch = {
  id: string;
  challengerDuoId: string;
  challengedDuoId: string;
  winnerDuoId: string;
  confirmedAt: Date;
  scoreRaw: string;
  /** Baanbevestigd via QR-check-in. */
  verified: boolean;
  /** Een speler zat (op het moment van de wedstrijd) in beide duo's. */
  sharedMember: boolean;
};

export type SignalKind = "shared_member" | "repeated_pair" | "fast_riser" | "unverified";
export type SignalSeverity = "high" | "medium";

export type Signal = {
  kind: SignalKind;
  severity: SignalSeverity;
  duoIds: string[];
  /** Kerngetal: aantal wedstrijden of ratingwinst. */
  value: number;
  matchIds: string[];
};

function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function detectSignals(
  matches: readonly SignalMatch[],
  ratingGainByDuo: ReadonlyMap<string, number>,
  config: SignalConfig,
): Signal[] {
  const signals: Signal[] = [];

  // 1. Dezelfde speler aan beide kanten: tegen jezelf spelen.
  for (const m of matches) {
    if (m.sharedMember) {
      signals.push({
        kind: "shared_member",
        severity: "high",
        duoIds: [m.challengerDuoId, m.challengedDuoId],
        value: 1,
        matchIds: [m.id],
      });
    }
  }

  // 2. Steeds dezelfde twee duo's tegen elkaar.
  const byPair = new Map<string, SignalMatch[]>();
  for (const m of matches) {
    const key = pairKey(m.challengerDuoId, m.challengedDuoId);
    byPair.set(key, [...(byPair.get(key) ?? []), m]);
  }
  for (const [key, pairMatches] of byPair) {
    if (pairMatches.length < config.pairMinMatches) continue;
    const [a, b] = key.split("|");
    const winsA = pairMatches.filter((m) => m.winnerDuoId === a).length;
    const unverified = pairMatches.filter((m) => !m.verified).length;
    // Om beurten winnen zonder check-in is het klassieke patroon van punten "rondpompen".
    const splitWins = winsA > 0 && winsA < pairMatches.length;
    signals.push({
      kind: "repeated_pair",
      severity: splitWins && unverified * 2 > pairMatches.length ? "high" : "medium",
      duoIds: [a, b],
      value: pairMatches.length,
      matchIds: pairMatches.map((m) => m.id),
    });
  }

  // 3. Snelle stijger.
  for (const [duoId, gain] of ratingGainByDuo) {
    if (gain < config.ratingGainPoints) continue;
    const duoMatches = matches.filter((m) => m.challengerDuoId === duoId || m.challengedDuoId === duoId);
    signals.push({
      kind: "fast_riser",
      severity: gain >= 2 * config.ratingGainPoints ? "high" : "medium",
      duoIds: [duoId],
      value: gain,
      matchIds: duoMatches.map((m) => m.id),
    });
  }

  // 4. Veel wedstrijden, nooit ingecheckt.
  const byDuo = new Map<string, SignalMatch[]>();
  for (const m of matches) {
    for (const d of [m.challengerDuoId, m.challengedDuoId]) byDuo.set(d, [...(byDuo.get(d) ?? []), m]);
  }
  for (const [duoId, duoMatches] of byDuo) {
    if (duoMatches.length >= config.unverifiedMinMatches && duoMatches.every((m) => !m.verified)) {
      signals.push({
        kind: "unverified",
        severity: "medium",
        duoIds: [duoId],
        value: duoMatches.length,
        matchIds: duoMatches.map((m) => m.id),
      });
    }
  }

  const order: Record<SignalSeverity, number> = { high: 0, medium: 1 };
  return signals.sort((x, y) => order[x.severity] - order[y.severity] || y.value - x.value);
}
