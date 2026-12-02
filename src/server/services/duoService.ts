import { prisma } from "@/lib/prisma";
import { buildPairKey } from "@/lib/duo/pairKey";
import { generateDuoName } from "@/lib/duo/nameGenerator";
import { getTier } from "@/lib/elo";
import { getConfigNumber } from "@/server/repositories/platformConfigRepository";
import { computeDuoStartRating } from "@/lib/duo/startRating";
import { getPlacementConfig, getStartRatingConfig, playerStartInput } from "@/server/services/startRatingService";
import { challengeableTierRange, placementMatchesLeft } from "@/lib/challenge/placement";
import { publicDisplayName } from "@/lib/profile/displayName";
import { getLadderPositions } from "@/server/services/ladderService";
import type { DuoCategoryName } from "@/lib/duo/validation";
import { isDuoPaused } from "@/lib/duo/pause";
import { duosSharingMemberWith } from "@/lib/duo/sharedMember";
import { isRegionOpen } from "@/lib/region/launch";
import { tryOpenRegionSafely } from "@/server/services/regionLaunchService";

export class DuoError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly httpStatus: number,
  ) {
    super(message);
  }
}

async function activeMembershipCount(userId: string): Promise<number> {
  return prisma.duoMembership.count({ where: { userId, leftAt: null } });
}

async function assertUnderMaxActiveDuos(userId: string, errorMessage: string): Promise<void> {
  const [max, current] = await Promise.all([
    getConfigNumber("max_active_duos_per_user"),
    activeMembershipCount(userId),
  ]);
  if (current >= max) {
    throw new DuoError(errorMessage, "max_active_duos_reached", 400);
  }
}

export async function proposeDuo(
  proposerUserId: string,
  params: { duoName?: string; regionSlug: string; invitedEmail: string; category?: DuoCategoryName },
): Promise<{ id: string }> {
  const duoName = params.duoName?.trim() || generateDuoName();
  const region = await prisma.region.findUnique({ where: { slug: params.regionSlug } });
  if (!region) {
    throw new DuoError("Regio niet gevonden.", "region_not_found", 404);
  }

  const invitedUser = await prisma.user.findUnique({ where: { email: params.invitedEmail } });
  if (!invitedUser) {
    throw new DuoError("Gebruiker met dit e-mailadres niet gevonden.", "user_not_found", 404);
  }
  if (invitedUser.id === proposerUserId) {
    throw new DuoError("Je kunt jezelf niet uitnodigen.", "cannot_invite_self", 400);
  }
  if (!invitedUser.isActive) {
    throw new DuoError(
      "Deze gebruiker heeft zijn/haar account nog niet geactiveerd.",
      "invited_user_not_active",
      400,
    );
  }

  await assertUnderMaxActiveDuos(
    proposerUserId,
    "Je hebt het maximum aantal actieve duo's al bereikt.",
  );

  const pairKey = buildPairKey(proposerUserId, invitedUser.id);

  const existingActiveDuo = await prisma.duo.findFirst({
    where: { memberPairKey: pairKey, isActive: true },
  });
  if (existingActiveDuo) {
    throw new DuoError("Jullie hebben al een actief duo samen.", "duo_already_active", 400);
  }

  const cooldownDays = await getConfigNumber("duo_dissolution_cooldown_days");
  const mostRecentDissolved = await prisma.duo.findFirst({
    where: { memberPairKey: pairKey, dissolvedAt: { not: null } },
    orderBy: { dissolvedAt: "desc" },
  });
  if (mostRecentDissolved?.dissolvedAt) {
    const cooldownEndsAt = new Date(
      mostRecentDissolved.dissolvedAt.getTime() + cooldownDays * 24 * 60 * 60 * 1000,
    );
    if (cooldownEndsAt > new Date()) {
      const daysRemaining = Math.ceil((cooldownEndsAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
      throw new DuoError(
        `Jullie kunnen pas over ${daysRemaining} dag(en) weer samen een duo vormen (cooldown na ontbinding).`,
        "duo_dissolution_cooldown",
        400,
      );
    }
  }

  const existingPendingInvitation = await prisma.duoInvitation.findFirst({
    where: { invitationPairKey: pairKey, status: "PENDING" },
  });
  if (existingPendingInvitation) {
    throw new DuoError(
      "Er is al een openstaand voorstel tussen jullie.",
      "invitation_already_pending",
      400,
    );
  }

  const invitation = await prisma.duoInvitation.create({
    data: {
      duoName,
      regionId: region.id,
      proposedByUserId: proposerUserId,
      invitedUserId: invitedUser.id,
      invitationPairKey: pairKey,
      category: params.category ?? null,
    },
  });

  return { id: invitation.id };
}

export async function respondToInvitation(
  invitationId: string,
  respondingUserId: string,
  decision: "accept" | "decline",
): Promise<{ duoId?: string }> {
  const invitation = await prisma.duoInvitation.findUnique({ where: { id: invitationId } });
  if (!invitation) {
    throw new DuoError("Uitnodiging niet gevonden.", "invitation_not_found", 404);
  }
  if (invitation.status !== "PENDING") {
    throw new DuoError(
      "Deze uitnodiging is al beantwoord of niet meer geldig.",
      "invitation_not_pending",
      400,
    );
  }
  if (invitation.invitedUserId !== respondingUserId) {
    throw new DuoError(
      "Je bent niet gemachtigd om op deze uitnodiging te reageren.",
      "not_authorized",
      403,
    );
  }

  if (decision === "decline") {
    await prisma.duoInvitation.update({
      where: { id: invitationId },
      data: { status: "DECLINED", respondedAt: new Date() },
    });
    return {};
  }

  await assertUnderMaxActiveDuos(
    invitation.proposedByUserId,
    "De uitnodigende speler heeft het maximum aantal actieve duo's al bereikt.",
  );
  await assertUnderMaxActiveDuos(
    respondingUserId,
    "Je hebt het maximum aantal actieve duo's al bereikt.",
  );

  const existingActiveDuo = await prisma.duo.findFirst({
    where: { memberPairKey: invitation.invitationPairKey, isActive: true },
  });
  if (existingActiveDuo) {
    throw new DuoError("Jullie hebben al een actief duo samen.", "duo_already_active", 400);
  }

  const startRatingConfig = await getStartRatingConfig();

  try {
    const duo = await prisma.$transaction(async (tx) => {
      // Startrating = gemiddelde van beide spelers: per speler het gemiddelde
      // van zijn/haar ANDERE gespeelde actieve duo's, of default_start_rating
      // + een begrensde bonus op de (geverifieerde) speelsterkte (lagen A/C,
      // akkoord PO 2026-11-22). Binnen de transactie gelezen, vlak vóór het
      // aanmaken van het duo.
      const [playerA, playerB] = await Promise.all([
        playerStartInput(tx, invitation.proposedByUserId),
        playerStartInput(tx, invitation.invitedUserId),
      ]);
      const startRating = computeDuoStartRating(playerA, playerB, startRatingConfig);

      const createdDuo = await tx.duo.create({
        data: {
          name: invitation.duoName,
          regionId: invitation.regionId,
          memberPairKey: invitation.invitationPairKey,
          isActive: true,
          currentRating: startRating,
          category: invitation.category,
        },
      });
      await tx.duoMembership.create({
        data: { userId: invitation.proposedByUserId, duoId: createdDuo.id },
      });
      await tx.duoMembership.create({
        data: { userId: invitation.invitedUserId, duoId: createdDuo.id },
      });
      await tx.duoInvitation.update({
        where: { id: invitationId },
        data: { status: "ACCEPTED", respondedAt: new Date(), resultingDuoId: createdDuo.id },
      });
      return createdDuo;
    });
    // Regio-lancering: misschien haalt dit duo de drempel. Ná de commit en
    // zonder de aanroeper te breken.
    await tryOpenRegionSafely(duo.regionId);
    return { duoId: duo.id };
  } catch {
    throw new DuoError(
      "Kon het duo niet aanmaken (limiet bereikt of gelijktijdige wijziging). Probeer opnieuw.",
      "duo_creation_failed",
      409,
    );
  }
}

export async function dissolveDuo(
  duoId: string,
  actingUserId: string,
): Promise<{ status: "requested" | "dissolved" }> {
  const duo = await prisma.duo.findUnique({ where: { id: duoId } });
  if (!duo || !duo.isActive) {
    throw new DuoError("Duo niet gevonden of al ontbonden.", "duo_not_found", 404);
  }

  const membership = await prisma.duoMembership.findFirst({
    where: { duoId, userId: actingUserId, leftAt: null },
  });
  if (!membership) {
    throw new DuoError("Je bent geen lid van dit duo.", "not_a_member", 403);
  }

  if (!duo.dissolutionRequestedAt) {
    await prisma.duo.update({
      where: { id: duoId },
      data: { dissolutionRequestedAt: new Date(), dissolutionRequestedByUserId: actingUserId },
    });
    return { status: "requested" };
  }

  if (duo.dissolutionRequestedByUserId === actingUserId) {
    throw new DuoError(
      "Je hebt de ontbinding al aangevraagd; wacht op bevestiging van de andere speler.",
      "dissolution_already_requested_by_you",
      400,
    );
  }

  await prisma.$transaction([
    prisma.duo.update({
      where: { id: duoId },
      data: { isActive: false, dissolvedAt: new Date() },
    }),
    prisma.duoMembership.updateMany({
      where: { duoId, leftAt: null },
      data: { leftAt: new Date() },
    }),
  ]);

  return { status: "dissolved" };
}

export async function listMyDuos(userId: string) {
  const [duos, tierSize, placementConfig] = await Promise.all([
    prisma.duo.findMany({
      where: { isActive: true, memberships: { some: { userId, leftAt: null } } },
      include: { region: true },
      orderBy: { createdAt: "asc" },
    }),
    getConfigNumber("rating_tier_size"),
    getPlacementConfig(),
  ]);
  // Ladderpositie is altijd afgeleid (RANK-query); één query per regio,
  // ook als de gebruiker meerdere duo's in dezelfde regio heeft.
  const regionIds = Array.from(new Set(duos.map((duo) => duo.regionId)));
  const ladders = new Map(
    await Promise.all(regionIds.map(async (regionId) => [regionId, await getLadderPositions(regionId)] as const)),
  );
  // Niet tegen jezelf spelen (verzoek PO 2026-12-02): welke duo's delen een
  // speler met elk eigen duo? Alleen id's, geen persoonsgegevens.
  const ownMembers =
    duos.length === 0
      ? []
      : await prisma.duoMembership.findMany({
          where: { duoId: { in: duos.map((d) => d.id) }, leftAt: null },
          select: { userId: true, duoId: true },
        });
  const playerIds = Array.from(new Set(ownMembers.map((m) => m.userId)));
  const relatedMembers =
    playerIds.length === 0
      ? []
      : await prisma.duoMembership.findMany({
          where: { userId: { in: playerIds }, leftAt: null, duo: { isActive: true } },
          select: { userId: true, duoId: true },
        });
  const allMembers = [...ownMembers, ...relatedMembers];
  const now = new Date();
  return duos.map((duo) => {
    const ladder = ladders.get(duo.regionId) ?? [];
    const entry = ladder.find((row) => row.id === duo.id);
    const tier = getTier(duo.currentRating, tierSize);
    return {
      ...duo,
      tier,
      /** Inclusief tier-bereik dat dit duo mag uitdagen (plaatsingsperiode: ook hoger). */
      challengeableTiers: challengeableTierRange(tier, duo.matchesPlayed, placementConfig),
      /** Resterende plaatsingswedstrijden (0 = plaatsing afgerond of uitgeschakeld). */
      placementMatchesLeft: placementConfig.tiersUp > 0 ? placementMatchesLeft(duo.matchesPlayed, placementConfig) : 0,
      /** platform_config.rating_tier_size, voor tier-grenzen in grafieken. */
      tierSize,
      /** Afgeleide ladderpositie in de eigen regio (null als het duo er onverwacht niet in staat). */
      position: entry?.position ?? null,
      ladderSize: ladder.length,
      /** Pauzestand (afgeleid uit pausedUntil). */
      isPaused: isDuoPaused(duo.pausedUntil, now),
      /** Regio-lancering: false zolang de regio in pre-launch staat. */
      regionOpen: isRegionOpen(duo.region),
      isFoundingDuo: entry?.isFoundingDuo ?? false,
      /** Duo's met een speler van dit duo erin: die kan dit duo niet uitdagen. */
      sharedPlayerDuoIds: duosSharingMemberWith(allMembers, duo.id),
    };
  });
}

/**
 * KNLTB-aanvullingen: elke uitnodiging bevat nu de PUBLIEKE naam van de
 * andere speler (weergavenaam of neutrale fallback) — nooit het
 * e-mailadres. Voorheen stonden er alleen user-id's in, waardoor de
 * ontvanger niet kon zien wie hem/haar uitnodigde.
 */
const INVITATION_USERS_INCLUDE = {
  proposedBy: { select: { id: true, displayName: true } },
  invitedUser: { select: { id: true, displayName: true } },
  region: { select: { id: true, name: true, slug: true } },
} as const;

type InvitationWithUsers = Awaited<
  ReturnType<typeof prisma.duoInvitation.findMany<{ include: typeof INVITATION_USERS_INCLUDE }>>
>[number];

function toInvitationDto({ proposedBy, invitedUser, ...invitation }: InvitationWithUsers) {
  return {
    ...invitation,
    proposedByName: publicDisplayName(proposedBy),
    invitedUserName: publicDisplayName(invitedUser),
  };
}

export async function listMyInvitations(userId: string) {
  const [received, sent] = await Promise.all([
    prisma.duoInvitation.findMany({
      where: { invitedUserId: userId, status: "PENDING" },
      include: INVITATION_USERS_INCLUDE,
      orderBy: { createdAt: "desc" },
    }),
    prisma.duoInvitation.findMany({
      where: { proposedByUserId: userId, status: "PENDING" },
      include: INVITATION_USERS_INCLUDE,
      orderBy: { createdAt: "desc" },
    }),
  ]);
  return { received: received.map(toInvitationDto), sent: sent.map(toInvitationDto) };
}

/**
 * KNLTB-aanvullingen: speltype van een bestaand duo instellen of wissen.
 * Informatief (geen invloed op uitdaagregels); elk actief lid mag het
 * wijzigen, vastgelegd in de audit-log.
 */
export async function setDuoCategory(
  duoId: string,
  actingUserId: string,
  category: DuoCategoryName | null,
): Promise<{ id: string; category: DuoCategoryName | null }> {
  const duo = await prisma.duo.findUnique({ where: { id: duoId } });
  if (!duo || !duo.isActive) {
    throw new DuoError("Duo niet gevonden of al ontbonden.", "duo_not_found", 404);
  }
  const membership = await prisma.duoMembership.findFirst({
    where: { duoId, userId: actingUserId, leftAt: null },
  });
  if (!membership) {
    throw new DuoError("Je bent geen lid van dit duo.", "not_a_member", 403);
  }

  const dbCategory = category;
  await prisma.$transaction([
    prisma.duo.update({ where: { id: duoId }, data: { category: dbCategory } }),
    prisma.auditLog.create({
      data: {
        entityType: "duo",
        entityId: duoId,
        action: "duo_category_changed",
        performedBy: actingUserId,
        payload: { from: duo.category, to: dbCategory },
      },
    }),
  ]);
  return { id: duoId, category };
}
