import { prisma } from "@/lib/prisma";
import { getTier, applyForfeitPenalty } from "@/lib/elo";
import { getConfigNumber } from "@/server/repositories/platformConfigRepository";
import { canChallengeTier, isInPlacement } from "@/lib/challenge/placement";
import { getPlacementConfig } from "@/server/services/startRatingService";
import { notifyChallengeReceived, notifySafely } from "@/server/services/notificationService";
import { isRegionLaunched } from "@/server/services/regionLaunchService";
import { isDuoPaused } from "@/lib/duo/pause";
import { duosShareMember } from "@/lib/duo/sharedMember";

export class ChallengeError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly httpStatus: number,
  ) {
    super(message);
  }
}

const ACTIVE_STATUSES = ["PENDING", "ACCEPTED"] as const;

export async function assertDuoMember(duoId: string, userId: string): Promise<void> {
  const membership = await prisma.duoMembership.findFirst({
    where: { duoId, userId, leftAt: null },
  });
  if (!membership) {
    throw new ChallengeError("Je bent geen lid van dit duo.", "not_a_member", 403);
  }
}

async function hasActiveChallenge(duoId: string): Promise<boolean> {
  const existing = await prisma.challenge.findFirst({
    where: {
      status: { in: [...ACTIVE_STATUSES] },
      OR: [{ challengerDuoId: duoId }, { challengedDuoId: duoId }],
    },
  });
  return existing !== null;
}

/**
 * Cooldown na een forfeit-penalty wordt afgeleid uit RatingHistory (net
 * als de duo-dissolution-cooldown in duoService) — geen aparte
 * "cooldown_until"-kolom nodig.
 */
async function isDuoInForfeitCooldown(duoId: string): Promise<boolean> {
  const cooldownDays = await getConfigNumber("forfeit_cooldown_days");
  const mostRecentForfeit = await prisma.ratingHistory.findFirst({
    where: { duoId, isForfeit: true },
    orderBy: { createdAt: "desc" },
  });
  if (!mostRecentForfeit) return false;
  const cooldownEndsAt = new Date(
    mostRecentForfeit.createdAt.getTime() + cooldownDays * 24 * 60 * 60 * 1000,
  );
  return cooldownEndsAt > new Date();
}

export async function proposeChallenge(
  challengerDuoId: string,
  challengedDuoId: string,
  actingUserId: string,
): Promise<{ id: string }> {
  await assertDuoMember(challengerDuoId, actingUserId);

  if (challengerDuoId === challengedDuoId) {
    throw new ChallengeError(
      "Een duo kan zichzelf niet uitdagen.",
      "cannot_challenge_self",
      400,
    );
  }

  const [challenger, challenged] = await Promise.all([
    prisma.duo.findUnique({ where: { id: challengerDuoId } }),
    prisma.duo.findUnique({ where: { id: challengedDuoId } }),
  ]);
  if (!challenger || !challenger.isActive) {
    throw new ChallengeError("Uitdagend duo niet gevonden of niet actief.", "duo_not_found", 404);
  }
  if (!challenged || !challenged.isActive) {
    throw new ChallengeError("Uitgedaagd duo niet gevonden of niet actief.", "duo_not_found", 404);
  }

  // Uitdagen is bedoeld voor duo's die daadwerkelijk tegen elkaar kunnen
  // spelen — zelfde regio (fysiek relevant) én zelfde rating-tier (FR-4.2),
  // met als enige uitzondering de plaatsingsperiode: een duo met nog weinig
  // wedstrijden mag ook enkele tiers HOGER uitdagen (laag B, akkoord PO
  // 2026-11-22). Omlaag blijft altijd alleen de eigen tier.
  if (challenger.regionId !== challenged.regionId) {
    throw new ChallengeError(
      "Je kunt alleen duo's binnen je eigen regio uitdagen.",
      "different_region",
      400,
    );
  }

  // Niet tegen jezelf spelen (verzoek PO 2026-12-02): twee duo's met een
  // gemeenschappelijke actieve speler mogen elkaar niet uitdagen.
  const activeMembers = await prisma.duoMembership.findMany({
    where: { duoId: { in: [challengerDuoId, challengedDuoId] }, leftAt: null },
    select: { userId: true, duoId: true },
  });
  if (duosShareMember(activeMembers, challengerDuoId, challengedDuoId)) {
    throw new ChallengeError(
      "Je kunt geen duo uitdagen waar een speler van jullie duo zelf in zit.",
      "shared_player",
      400,
    );
  }

  // Regio-lancering (akkoord PO 2026-12-02): in pre-launch kan nog niemand
  // uitdagen; de ladder gaat open bij de drempel of de uiterlijke datum.
  if (!(await isRegionLaunched(challenger.regionId))) {
    throw new ChallengeError(
      "Deze regio is nog niet open. Uitdagen kan zodra de ladder opengaat.",
      "region_not_launched",
      400,
    );
  }

  // Pauzestand (akkoord PO 2026-12-02): een gepauzeerd duo daagt niet uit en
  // wordt niet uitgedaagd.
  const now = new Date();
  if (isDuoPaused(challenger.pausedUntil, now)) {
    throw new ChallengeError(
      "Jullie duo is gepauzeerd. Stop de pauze om uit te dagen.",
      "challenger_paused",
      400,
    );
  }
  if (isDuoPaused(challenged.pausedUntil, now)) {
    throw new ChallengeError("Dit duo is gepauzeerd en kan nu niet uitgedaagd worden.", "challenged_paused", 400);
  }

  const [tierSize, placementConfig] = await Promise.all([
    getConfigNumber("rating_tier_size"),
    getPlacementConfig(),
  ]);
  const challengerTier = getTier(challenger.currentRating, tierSize);
  const challengedTier = getTier(challenged.currentRating, tierSize);
  if (!canChallengeTier(challengerTier, challenger.matchesPlayed, challengedTier, placementConfig)) {
    const inPlacement = isInPlacement(challenger.matchesPlayed, placementConfig) && placementConfig.tiersUp > 0;
    throw new ChallengeError(
      inPlacement
        ? `Tijdens de plaatsingsperiode kun je duo's in jouw tier of tot ${placementConfig.tiersUp} ${placementConfig.tiersUp === 1 ? "tier" : "tiers"} hoger uitdagen.`
        : "Je kunt alleen duo's binnen jouw rating-tier uitdagen.",
      "different_tier",
      400,
    );
  }

  if (await hasActiveChallenge(challengerDuoId)) {
    throw new ChallengeError(
      "Jouw duo heeft al een actieve challenge (als uitdager of uitgedaagde).",
      "challenger_has_active_challenge",
      400,
    );
  }
  if (await hasActiveChallenge(challengedDuoId)) {
    throw new ChallengeError(
      "Dit duo heeft al een actieve challenge (als uitdager of uitgedaagde).",
      "challenged_has_active_challenge",
      400,
    );
  }

  if (await isDuoInForfeitCooldown(challengerDuoId)) {
    throw new ChallengeError(
      "Jouw duo zit nog in de cooldown na een eerdere forfeit-penalty.",
      "challenger_in_cooldown",
      400,
    );
  }
  if (await isDuoInForfeitCooldown(challengedDuoId)) {
    throw new ChallengeError(
      "Dit duo zit nog in de cooldown na een eerdere forfeit-penalty.",
      "challenged_in_cooldown",
      400,
    );
  }

  const responseDeadlineDays = await getConfigNumber("challenge_response_deadline_days");
  const challenge = await prisma.challenge.create({
    data: {
      challengerDuoId,
      challengedDuoId,
      responseDeadline: new Date(Date.now() + responseDeadlineDays * 24 * 60 * 60 * 1000),
    },
  });

  // Ná de commit; een mislukte mail breekt het uitdagen nooit.
  await notifySafely("nieuwe uitdaging", () => notifyChallengeReceived(challenge.id));
  return { id: challenge.id };
}

export async function respondToChallenge(
  challengeId: string,
  actingUserId: string,
  decision: "accept" | "decline",
): Promise<void> {
  const challenge = await prisma.challenge.findUnique({ where: { id: challengeId } });
  if (!challenge) {
    throw new ChallengeError("Challenge niet gevonden.", "challenge_not_found", 404);
  }

  await assertDuoMember(challenge.challengedDuoId, actingUserId);

  if (challenge.status !== "PENDING") {
    throw new ChallengeError(
      "Deze challenge is niet (meer) beschikbaar om op te reageren.",
      "challenge_not_pending",
      400,
    );
  }
  if (challenge.responseDeadline < new Date()) {
    throw new ChallengeError(
      "De reactietermijn voor deze challenge is al verstreken.",
      "response_deadline_passed",
      400,
    );
  }

  if (decision === "decline") {
    await prisma.challenge.update({
      where: { id: challengeId },
      data: { status: "DECLINED", respondedAt: new Date() },
    });
    return;
  }

  const matchDeadlineDays = await getConfigNumber("challenge_match_deadline_days");
  const now = new Date();
  await prisma.challenge.update({
    where: { id: challengeId },
    data: {
      status: "ACCEPTED",
      respondedAt: now,
      acceptedAt: now,
      matchDeadline: new Date(now.getTime() + matchDeadlineDays * 24 * 60 * 60 * 1000),
    },
  });
}

export type ExpireResult = { challengeId: string; challengedDuoId: string } | null;

/**
 * Verwerkt precies één verlopen challenge, idempotent: de
 * `updateMany`-guard (status nog PENDING) fungeert als compare-and-swap,
 * zodat een dubbele/gelijktijdige aanroep de penalty niet dubbel toepast.
 */
async function expireOneChallenge(challengeId: string): Promise<ExpireResult> {
  return prisma.$transaction(async (tx) => {
    const updated = await tx.challenge.updateMany({
      where: { id: challengeId, status: "PENDING" },
      data: { status: "EXPIRED", respondedAt: new Date() },
    });
    if (updated.count === 0) {
      return null; // al verwerkt door een eerdere/gelijktijdige run
    }

    const challenge = await tx.challenge.findUniqueOrThrow({ where: { id: challengeId } });
    const duo = await tx.duo.findUniqueOrThrow({ where: { id: challenge.challengedDuoId } });
    const penalty = await getConfigNumber("forfeit_rating_penalty");
    const ratingBefore = duo.currentRating;
    const ratingAfter = applyForfeitPenalty(duo, penalty);

    await tx.duo.update({ where: { id: duo.id }, data: { currentRating: ratingAfter } });
    await tx.ratingHistory.create({
      data: {
        duoId: duo.id,
        challengeId: challenge.id,
        ratingBefore,
        ratingAfter,
        isForfeit: true,
      },
    });

    return { challengeId, challengedDuoId: duo.id };
  });
}

export async function expireOverdueChallenges(): Promise<ExpireResult[]> {
  const overdue = await prisma.challenge.findMany({
    where: { status: "PENDING", responseDeadline: { lt: new Date() } },
    select: { id: true },
  });

  const results: ExpireResult[] = [];
  for (const { id } of overdue) {
    results.push(await expireOneChallenge(id));
  }
  return results;
}

/**
 * Duo-velden die aan BEIDE partijen van een challenge getoond mogen
 * worden. Bewust geen volledige duo-rij: die bevat o.a. member_pair_key
 * (= de user-id's van de leden) en dissolution_requested_by_user_id, die
 * de tegenstander niet hoeft te zien (KNLTB-aanvullingen, privacy-audit).
 */
const PUBLIC_DUO_SELECT = {
  select: { id: true, name: true, regionId: true, currentRating: true, isActive: true, category: true },
} as const;

/**
 * Post-v1: een challenge kan meerdere matches hebben (replay na een
 * overturned dispute). De response behoudt het bestaande `match`-veld
 * (de actieve, niet-voided match, of null) zodat clients niet hoeven te
 * weten dat het intern 1:n is; `voidedMatches` bevat de ongeldig
 * verklaarde eerdere pogingen (nieuwste eerst) voor weergave/audit.
 *
 * KNLTB-aanvullingen: matches bevatten nu ook resultType/concedingSide/
 * playedScoreRaw, en `postponements` (nieuwste eerst) de uitstelverzoeken.
 * Elke match heeft `submittedByDuoId` (het duo namens wie de score is
 * ingediend; additief).
 */
export async function listChallengesForDuo(duoId: string) {
  const challenges = await prisma.challenge.findMany({
    where: { OR: [{ challengerDuoId: duoId }, { challengedDuoId: duoId }] },
    include: {
      challengerDuo: PUBLIC_DUO_SELECT,
      challengedDuo: PUBLIC_DUO_SELECT,
      matches: { include: { dispute: true }, orderBy: { submittedAt: "desc" } },
      dispute: true,
      postponements: {
        select: {
          id: true,
          requestedByDuoId: true,
          requestedDays: true,
          reason: true,
          status: true,
          previousMatchDeadline: true,
          newMatchDeadline: true,
          createdAt: true,
          respondedAt: true,
        },
        orderBy: { createdAt: "desc" },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  // Namens welk duo is elke score ingediend? Zelfde regel als
  // matchService.respondToMatch (actief lid van het uitdagende duo → dat duo,
  // anders het uitgedaagde duo), zodat de UI bevestigen/betwisten verbergt
  // voor precies het duo dat de server ook weigert. Eén query voor alles.
  const submitterIds = Array.from(new Set(challenges.flatMap((c) => c.matches.map((m) => m.submittedBy))));
  const challengerDuoIds = Array.from(new Set(challenges.map((c) => c.challengerDuoId)));
  const activeChallengerMemberships =
    submitterIds.length === 0
      ? []
      : await prisma.duoMembership.findMany({
          where: { userId: { in: submitterIds }, duoId: { in: challengerDuoIds }, leftAt: null },
          select: { userId: true, duoId: true },
        });
  const isActiveMember = new Set(activeChallengerMemberships.map((m) => `${m.duoId}:${m.userId}`));

  const now = Date.now();
  return challenges.map(({ matches, ...withCheckIn }) => {
    // QR-check-in: de code is alleen zichtbaar voor het duo dat hem maakte
    // (anders kan de tegenpartij op afstand "inchecken"); coördinaten nooit.
    const challenge = omitCheckInSecrets(withCheckIn);
    const ownActiveCode =
      withCheckIn.checkInCode &&
      withCheckIn.checkInCodeDuoId === duoId &&
      withCheckIn.checkInCodeExpiresAt &&
      withCheckIn.checkInCodeExpiresAt.getTime() > now
        ? { code: withCheckIn.checkInCode, expiresAt: withCheckIn.checkInCodeExpiresAt }
        : null;
    const checkIn = { checkedInAt: withCheckIn.checkedInAt, nearby: withCheckIn.checkInNearby, ownActiveCode };
    const withSubmitterDuo = matches.map((match) => ({
      ...match,
      submittedByDuoId: isActiveMember.has(`${challenge.challengerDuoId}:${match.submittedBy}`)
        ? challenge.challengerDuoId
        : challenge.challengedDuoId,
    }));
    return {
      ...challenge,
      match: withSubmitterDuo.find((m) => m.status !== "VOIDED") ?? null,
      voidedMatches: withSubmitterDuo.filter((m) => m.status === "VOIDED"),
      checkIn,
    };
  });
}

/** Haalt de check-inkolommen uit een challenge-rij (code en coördinaten zijn geheim). */
function omitCheckInSecrets<
  T extends {
    checkInCode: string | null;
    checkInCodeExpiresAt: Date | null;
    checkInCodeDuoId: string | null;
    checkInLat: number | null;
    checkInLng: number | null;
    checkedInAt: Date | null;
    checkInNearby: boolean | null;
  },
>(row: T) {
  const copy: Partial<T> = { ...row };
  delete copy.checkInCode;
  delete copy.checkInCodeExpiresAt;
  delete copy.checkInCodeDuoId;
  delete copy.checkInLat;
  delete copy.checkInLng;
  delete copy.checkedInAt;
  delete copy.checkInNearby;
  return copy as Omit<
    T,
    "checkInCode" | "checkInCodeExpiresAt" | "checkInCodeDuoId" | "checkInLat" | "checkInLng" | "checkedInAt" | "checkInNearby"
  >;
}
