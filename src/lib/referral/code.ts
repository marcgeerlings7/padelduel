import { randomInt } from "crypto";
import { z } from "zod";

/**
 * Groepslink (akkoord PO 2026-12-02): elke speler krijgt een persoonlijke
 * uitnodigingscode voor /register?ref=<code>. De code bevat geen
 * persoonsgegevens (willekeurig, niet afgeleid van id of e-mail).
 * Alfabet zonder verwarrende tekens (0/O, 1/I/L), zodat een code ook
 * overgetypt kan worden.
 */
export const REFERRAL_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const REFERRAL_CODE_LENGTH = 8;

export function generateReferralCode(): string {
  let code = "";
  for (let i = 0; i < REFERRAL_CODE_LENGTH; i += 1) {
    code += REFERRAL_ALPHABET[randomInt(REFERRAL_ALPHABET.length)];
  }
  return code;
}

/** Normaliseert (trim + hoofdletters) en valideert een code uit een link. */
export const referralCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(new RegExp(`^[${REFERRAL_ALPHABET}]{${REFERRAL_CODE_LENGTH}}$`));
