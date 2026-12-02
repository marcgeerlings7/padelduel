import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { generateReferralCode, referralCodeSchema } from "@/lib/referral/code";

/**
 * Groepslink (akkoord PO 2026-12-02). Elke speler heeft een persoonlijke
 * code (lui aangemaakt); wie zich via die link registreert, krijgt
 * referred_by_user_id. De speler ziet alleen HOEVEEL spelers via de link
 * kwamen, nooit wie (geen persoonsgegevens van anderen).
 */

const MAX_CODE_ATTEMPTS = 5;

export async function getOrCreateReferralCode(userId: string): Promise<string> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { referralCode: true } });
  if (user.referralCode) return user.referralCode;

  for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt += 1) {
    try {
      // Alleen zetten als er (nog steeds) geen code is: twee gelijktijdige
      // aanvragen eindigen zo met dezelfde code.
      await prisma.user.updateMany({
        where: { id: userId, referralCode: null },
        data: { referralCode: generateReferralCode() },
      });
      const updated = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { referralCode: true } });
      if (updated.referralCode) return updated.referralCode;
    } catch (err) {
      // Botsing met de code van een andere speler: opnieuw proberen.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
      throw err;
    }
  }
  throw new Error("Kon geen unieke uitnodigingscode aanmaken.");
}

export async function getReferralSummary(userId: string): Promise<{ code: string; referredCount: number }> {
  const code = await getOrCreateReferralCode(userId);
  const referredCount = await prisma.user.count({ where: { referredByUserId: userId, isActive: true } });
  return { code, referredCount };
}

/** De user-id achter een code uit een link, of null bij een ongeldige/onbekende code. */
export async function resolveReferrer(rawCode: string | undefined | null): Promise<string | null> {
  if (!rawCode) return null;
  const parsed = referralCodeSchema.safeParse(rawCode);
  if (!parsed.success) return null;
  const user = await prisma.user.findUnique({ where: { referralCode: parsed.data }, select: { id: true } });
  return user?.id ?? null;
}
