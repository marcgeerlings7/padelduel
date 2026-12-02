import { prisma } from "@/lib/prisma";
import { determineWinner, parseScore } from "@/lib/match/score";
import { publicDisplayName } from "@/lib/profile/displayName";
import {
  DEFAULT_SIGNAL_CONFIG,
  detectSignals,
  SIGNAL_CONFIG_KEYS,
  type SignalConfig,
  type SignalKind,
  type SignalMatch,
  type SignalSeverity,
} from "@/lib/signals/detect";
import { getConfigNumberOrDefault } from "@/server/repositories/platformConfigRepository";

/** Signalen voor beheerders (akkoord PO 2026-12-02). Zie src/lib/signals/detect.ts. */

export async function getSignalConfig(): Promise<SignalConfig> {
  const [windowDays, pairMinMatches, ratingGainPoints, unverifiedMinMatches] = await Promise.all([
    getConfigNumberOrDefault(SIGNAL_CONFIG_KEYS.windowDays, DEFAULT_SIGNAL_CONFIG.windowDays),
    getConfigNumberOrDefault(SIGNAL_CONFIG_KEYS.pairMinMatches, DEFAULT_SIGNAL_CONFIG.pairMinMatches),
    getConfigNumberOrDefault(SIGNAL_CONFIG_KEYS.ratingGainPoints, DEFAULT_SIGNAL_CONFIG.ratingGainPoints),
    getConfigNumberOrDefault(SIGNAL_CONFIG_KEYS.unverifiedMinMatches, DEFAULT_SIGNAL_CONFIG.unverifiedMinMatches),
  ]);
  return { windowDays, pairMinMatches, ratingGainPoints, unverifiedMinMatches };
}

export type AdminSignalDuo = { id: string; name: string; regionName: string; currentRating: number; players: string[] };
export type AdminSignalMatch = {
  id: string;
  confirmedAt: Date;
  challengerName: string;
  challengedName: string;
  scoreRaw: string;
  verified: boolean;
};
export type AdminSignal = {
  kind: SignalKind;
  severity: SignalSeverity;
  value: number;
  duos: AdminSignalDuo[];
  matches: AdminSignalMatch[];
};

export async function getAdminSignals(now: Date = new Date()): Promise<{ config: SignalConfig; signals: AdminSignal[] }> {
  const config = await getSignalConfig();
  const since = new Date(now.getTime() - config.windowDays * 24 * 60 * 60 * 1000);

  const matches = await prisma.match.findMany({
    where: { status: "COMPLETED", confirmedAt: { gte: since } },
    select: {
      id: true,
      scoreRaw: true,
      confirmedAt: true,
      submittedAt: true,
      challenge: { select: { challengerDuoId: true, challengedDuoId: true, checkedInAt: true } },
    },
    orderBy: { confirmedAt: "desc" },
  });

  const duoIds = Array.from(new Set(matches.flatMap((m) => [m.challenge.challengerDuoId, m.challenge.challengedDuoId])));
  const memberships = await prisma.duoMembership.findMany({
    where: { duoId: { in: duoIds } },
    select: { duoId: true, userId: true, joinedAt: true, leftAt: true },
  });
  const membersAt = (duoId: string, at: Date) =>
    new Set(
      memberships
        .filter((ms) => ms.duoId === duoId && ms.joinedAt <= at && (ms.leftAt === null || ms.leftAt > at))
        .map((ms) => ms.userId),
    );

  const signalMatches: SignalMatch[] = [];
  for (const m of matches) {
    const at = m.confirmedAt ?? m.submittedAt;
    let winnerDuoId: string;
    try {
      winnerDuoId =
        determineWinner(parseScore(m.scoreRaw)) === "challenger" ? m.challenge.challengerDuoId : m.challenge.challengedDuoId;
    } catch {
      continue; // onleesbare score: geen signaal op baseren
    }
    const a = membersAt(m.challenge.challengerDuoId, at);
    const b = membersAt(m.challenge.challengedDuoId, at);
    signalMatches.push({
      id: m.id,
      challengerDuoId: m.challenge.challengerDuoId,
      challengedDuoId: m.challenge.challengedDuoId,
      winnerDuoId,
      confirmedAt: at,
      scoreRaw: m.scoreRaw,
      verified: m.challenge.checkedInAt !== null,
      sharedMember: Array.from(a).some((u) => b.has(u)),
    });
  }

  // Ratingwinst uit wedstrijden (forfeits tellen niet mee) binnen de periode.
  const history = await prisma.ratingHistory.findMany({
    where: { createdAt: { gte: since }, isForfeit: false, matchId: { not: null } },
    select: { duoId: true, ratingBefore: true, ratingAfter: true },
  });
  const gains = new Map<string, number>();
  for (const h of history) gains.set(h.duoId, (gains.get(h.duoId) ?? 0) + h.ratingAfter - h.ratingBefore);

  const detected = detectSignals(signalMatches, gains, config);
  if (detected.length === 0) return { config, signals: [] };

  const involvedDuoIds = Array.from(new Set(detected.flatMap((s) => s.duoIds)));
  const duos = await prisma.duo.findMany({
    where: { id: { in: involvedDuoIds } },
    select: {
      id: true,
      name: true,
      currentRating: true,
      region: { select: { name: true } },
      memberships: { where: { leftAt: null }, select: { user: { select: { id: true, displayName: true } } } },
    },
  });
  const duoById = new Map(
    duos.map((d) => [
      d.id,
      {
        id: d.id,
        name: d.name,
        regionName: d.region.name,
        currentRating: d.currentRating,
        players: d.memberships.map((ms) => publicDisplayName(ms.user)),
      },
    ]),
  );
  const nameOf = (id: string) => duoById.get(id)?.name ?? "Onbekend duo";
  const matchById = new Map(signalMatches.map((m) => [m.id, m]));

  return {
    config,
    signals: detected.map((s) => ({
      kind: s.kind,
      severity: s.severity,
      value: s.value,
      duos: s.duoIds.map((id) => duoById.get(id)).filter((d): d is AdminSignalDuo => Boolean(d)),
      matches: s.matchIds
        .map((id) => matchById.get(id))
        .filter((m): m is SignalMatch => Boolean(m))
        .slice(0, 10)
        .map((m) => ({
          id: m.id,
          confirmedAt: m.confirmedAt,
          challengerName: nameOf(m.challengerDuoId),
          challengedName: nameOf(m.challengedDuoId),
          scoreRaw: m.scoreRaw,
          verified: m.verified,
        })),
    })),
  };
}
