import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  canCreateCode,
  CHECK_IN_CONFIG_KEYS,
  checkRedeem,
  DEFAULT_CHECK_IN_CONFIG,
  generateCheckInCode,
  isNearby,
  type CheckInConfig,
  type CheckInRefusal,
  type GeoPoint,
} from "@/lib/checkIn/checkIn";
import { getConfigNumberOrDefault } from "@/server/repositories/platformConfigRepository";

/** QR-check-in (akkoord PO 2026-12-02). Zie src/lib/checkIn/checkIn.ts voor de regels. */
export class CheckInError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly httpStatus: number,
  ) {
    super(message);
  }
}

const MESSAGES: Record<CheckInRefusal, [string, number]> = {
  not_accepted: ["Inchecken kan alleen bij een geaccepteerde uitdaging die nog gespeeld moet worden.", 400],
  already_checked_in: ["Deze wedstrijd is al ingecheckt.", 409],
  code_expired: ["Deze code is verlopen of bestaat niet. Vraag de tegenstander om een nieuwe code.", 400],
  same_duo: ["Deze code is van jullie eigen duo. Laat een speler van het andere duo scannen.", 400],
  not_in_challenge: ["Deze code hoort bij een wedstrijd waar je niet in speelt.", 403],
};

function refuse(code: CheckInRefusal): never {
  const [message, status] = MESSAGES[code];
  throw new CheckInError(message, code, status);
}

export async function getCheckInConfig(): Promise<CheckInConfig> {
  const [validMinutes, maxDistanceM] = await Promise.all([
    getConfigNumberOrDefault(CHECK_IN_CONFIG_KEYS.validMinutes, DEFAULT_CHECK_IN_CONFIG.validMinutes),
    getConfigNumberOrDefault(CHECK_IN_CONFIG_KEYS.maxDistanceM, DEFAULT_CHECK_IN_CONFIG.maxDistanceM),
  ]);
  return { validMinutes, maxDistanceM };
}

async function activeDuoIdsOf(userId: string, duoIds: string[]): Promise<string[]> {
  const memberships = await prisma.duoMembership.findMany({
    where: { userId, duoId: { in: duoIds }, leftAt: null },
    select: { duoId: true },
  });
  return memberships.map((m) => m.duoId);
}

/**
 * Maakt (of vervangt) de check-incode van een challenge namens `duoId`. De
 * speler moet actief lid van dat duo zijn.
 */
export async function createCheckInCode(
  challengeId: string,
  duoId: string,
  userId: string,
  location: GeoPoint | null,
  now: Date = new Date(),
): Promise<{ code: string; expiresAt: Date }> {
  const challenge = await prisma.challenge.findUnique({ where: { id: challengeId } });
  if (!challenge) throw new CheckInError("Uitdaging niet gevonden.", "challenge_not_found", 404);
  const [memberOf] = await activeDuoIdsOf(userId, [duoId]);
  if (!memberOf) throw new CheckInError("Je bent geen actief lid van dit duo.", "not_a_member", 403);
  const refusal = canCreateCode(challenge, duoId);
  if (refusal) refuse(refusal);

  const config = await getCheckInConfig();
  const expiresAt = new Date(now.getTime() + config.validMinutes * 60_000);
  // Bij een (zeer onwaarschijnlijke) botsing met een andere code: opnieuw.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = generateCheckInCode();
    try {
      await prisma.challenge.update({
        where: { id: challengeId },
        data: {
          checkInCode: code,
          checkInCodeExpiresAt: expiresAt,
          checkInCodeDuoId: duoId,
          checkInLat: location?.lat ?? null,
          checkInLng: location?.lng ?? null,
        },
      });
      return { code, expiresAt };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
      throw err;
    }
  }
  throw new CheckInError("Kon geen code aanmaken. Probeer het opnieuw.", "code_collision", 503);
}

/**
 * Wisselt een code in namens de ingelogde speler (lid van het andere duo).
 * Transactioneel met een rij-lock, zodat dubbel scannen één check-in oplevert.
 */
export async function redeemCheckInCode(
  code: string,
  userId: string,
  location: GeoPoint | null,
  now: Date = new Date(),
): Promise<{ challengeId: string; scannerDuoId: string; nearby: boolean | null }> {
  const config = await getCheckInConfig();
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "challenge" WHERE "check_in_code" = ${code} FOR UPDATE`;
    if (rows.length === 0) refuse("code_expired");
    const challenge = await tx.challenge.findUniqueOrThrow({ where: { id: rows[0].id } });
    const scannerDuoIds = await activeDuoIdsOf(userId, [challenge.challengerDuoId, challenge.challengedDuoId]);
    const check = checkRedeem(challenge, scannerDuoIds, now);
    if (!check.ok) refuse(check.code);

    const creatorLocation =
      challenge.checkInLat !== null && challenge.checkInLng !== null
        ? { lat: challenge.checkInLat, lng: challenge.checkInLng }
        : null;
    const nearby = isNearby(creatorLocation, location, config.maxDistanceM);
    await tx.challenge.update({
      where: { id: challenge.id },
      data: {
        checkedInAt: now,
        checkInNearby: nearby,
        // Code en coördinaten wissen: alleen de uitkomst blijft bewaard.
        checkInCode: null,
        checkInCodeExpiresAt: null,
        checkInCodeDuoId: null,
        checkInLat: null,
        checkInLng: null,
      },
    });
    await tx.auditLog.create({
      data: {
        entityType: "challenge",
        entityId: challenge.id,
        action: "challenge_checked_in",
        performedBy: userId,
        payload: { scannerDuoId: check.scannerDuoId, nearby },
      },
    });
    return { challengeId: challenge.id, scannerDuoId: check.scannerDuoId, nearby };
  });
}
