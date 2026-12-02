import { prisma } from "@/lib/prisma";
import { checkPauseRequest, DEFAULT_PAUSE_CONFIG, isDuoPaused, PAUSE_CONFIG_KEYS, type PauseConfig } from "@/lib/duo/pause";
import { getConfigNumberOrDefault } from "@/server/repositories/platformConfigRepository";

/**
 * Pauzestand (akkoord PO 2026-12-02). Regels in src/lib/duo/pause.ts. De
 * duo-rij wordt in de transactie vergrendeld (FOR UPDATE), zodat twee leden
 * niet tegelijk een pauze starten of stoppen.
 */

export class DuoPauseError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly httpStatus: number,
  ) {
    super(message);
  }
}

export async function getPauseConfig(): Promise<PauseConfig> {
  const [maxDays, cooldownDays] = await Promise.all([
    getConfigNumberOrDefault(PAUSE_CONFIG_KEYS.maxDays, DEFAULT_PAUSE_CONFIG.maxDays),
    getConfigNumberOrDefault(PAUSE_CONFIG_KEYS.cooldownDays, DEFAULT_PAUSE_CONFIG.cooldownDays),
  ]);
  return { maxDays, cooldownDays };
}

const ACTIVE_CHALLENGE_STATUSES = ["PENDING", "ACCEPTED"] as const;

async function assertActiveMember(duoId: string, userId: string) {
  const duo = await prisma.duo.findUnique({ where: { id: duoId } });
  if (!duo || !duo.isActive) {
    throw new DuoPauseError("Duo niet gevonden of al ontbonden.", "duo_not_found", 404);
  }
  const membership = await prisma.duoMembership.findFirst({ where: { duoId, userId, leftAt: null } });
  if (!membership) {
    throw new DuoPauseError("Je bent geen lid van dit duo.", "not_a_member", 403);
  }
}

function formatDate(date: Date): string {
  return date.toLocaleDateString("nl-NL", { day: "numeric", month: "long", timeZone: "Europe/Amsterdam" });
}

export async function pauseDuo(duoId: string, actingUserId: string, days: number): Promise<{ pausedUntil: Date }> {
  await assertActiveMember(duoId, actingUserId);
  const config = await getPauseConfig();

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "duo" WHERE id = ${duoId}::uuid FOR UPDATE`;
    const duo = await tx.duo.findUniqueOrThrow({ where: { id: duoId } });
    const activeChallenge = await tx.challenge.findFirst({
      where: {
        status: { in: [...ACTIVE_CHALLENGE_STATUSES] },
        OR: [{ challengerDuoId: duoId }, { challengedDuoId: duoId }],
      },
      select: { id: true },
    });
    const now = new Date();
    const check = checkPauseRequest({
      days,
      pausedUntil: duo.pausedUntil,
      hasActiveChallenge: activeChallenge !== null,
      now,
      config,
    });
    if (!check.ok) {
      switch (check.code) {
        case "invalid_days":
          throw new DuoPauseError(`Een pauze duurt 1 tot ${config.maxDays} dagen.`, check.code, 400);
        case "already_paused":
          throw new DuoPauseError("Jullie duo is al gepauzeerd.", check.code, 400);
        case "has_active_challenge":
          throw new DuoPauseError(
            "Pauzeren kan niet zolang er een openstaande of geaccepteerde uitdaging is. Speel of rond die eerst af.",
            check.code,
            400,
          );
        case "pause_cooldown":
          throw new DuoPauseError(
            `Jullie kunnen weer pauzeren vanaf ${formatDate(check.availableFrom!)}.`,
            check.code,
            400,
          );
      }
    }
    await tx.duo.update({ where: { id: duoId }, data: { pausedUntil: check.pausedUntil } });
    await tx.auditLog.create({
      data: {
        entityType: "duo",
        entityId: duoId,
        action: "duo_paused",
        performedBy: actingUserId,
        payload: { days, pausedUntil: check.pausedUntil.toISOString() },
      },
    });
    return { pausedUntil: check.pausedUntil };
  });
}

/** Pauze vroegtijdig stoppen. De cooldown telt vanaf nu. */
export async function resumeDuo(duoId: string, actingUserId: string): Promise<void> {
  await assertActiveMember(duoId, actingUserId);
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "duo" WHERE id = ${duoId}::uuid FOR UPDATE`;
    const duo = await tx.duo.findUniqueOrThrow({ where: { id: duoId } });
    const now = new Date();
    if (!isDuoPaused(duo.pausedUntil, now)) {
      throw new DuoPauseError("Jullie duo is niet gepauzeerd.", "not_paused", 400);
    }
    await tx.duo.update({ where: { id: duoId }, data: { pausedUntil: now } });
    await tx.auditLog.create({
      data: { entityType: "duo", entityId: duoId, action: "duo_resumed", performedBy: actingUserId },
    });
  });
}
