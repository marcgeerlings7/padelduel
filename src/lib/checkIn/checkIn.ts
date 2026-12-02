import { randomInt } from "crypto";
import { z } from "zod";
import { REFERRAL_ALPHABET } from "@/lib/referral/code";

/**
 * QR-check-in (akkoord PO 2026-12-02). Het ene duo maakt op de baan een
 * kortlevende code (getoond als QR), een speler van het ANDERE duo scant of
 * typt hem in. Dat bewijst dat beide duo's op hetzelfde moment bij elkaar
 * waren. Optioneel vergelijken we de locatie van beide telefoons; de
 * coördinaten worden niet bewaard, alleen of ze dicht genoeg bij elkaar lagen.
 *
 * Pure functies (behalve de willekeurige code), geen I/O.
 */

export const CHECK_IN_CODE_LENGTH = 6;

export const CHECK_IN_CONFIG_KEYS = {
  validMinutes: "check_in_code_valid_minutes",
  maxDistanceM: "check_in_max_distance_m",
} as const;

export type CheckInConfig = { validMinutes: number; maxDistanceM: number };
export const DEFAULT_CHECK_IN_CONFIG: CheckInConfig = { validMinutes: 15, maxDistanceM: 500 };

export function generateCheckInCode(): string {
  let code = "";
  for (let i = 0; i < CHECK_IN_CODE_LENGTH; i += 1) {
    code += REFERRAL_ALPHABET[randomInt(REFERRAL_ALPHABET.length)];
  }
  return code;
}

export const checkInCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(new RegExp(`^[${REFERRAL_ALPHABET}]{${CHECK_IN_CODE_LENGTH}}$`));

export const locationSchema = z
  .object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })
  .nullable()
  .optional();

export const createCheckInCodeSchema = z.object({ duoId: z.string().uuid(), location: locationSchema });
export const redeemCheckInSchema = z.object({ code: checkInCodeSchema, location: locationSchema });

export type GeoPoint = { lat: number; lng: number };

/** Afstand in meters (haversine). */
export function distanceMeters(a: GeoPoint, b: GeoPoint): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** true/false als beide locaties bekend zijn, anders null (geen oordeel). */
export function isNearby(a: GeoPoint | null, b: GeoPoint | null, maxDistanceM: number): boolean | null {
  if (!a || !b) return null;
  return distanceMeters(a, b) <= maxDistanceM;
}

export type CheckInState = {
  status: string;
  challengerDuoId: string;
  challengedDuoId: string;
  checkedInAt: Date | null;
  checkInCodeDuoId: string | null;
  checkInCodeExpiresAt: Date | null;
};

export type CheckInRefusal =
  | "not_accepted"
  | "already_checked_in"
  | "code_expired"
  | "same_duo"
  | "not_in_challenge";

/** Mag dit duo nu een code aanmaken? */
export function canCreateCode(c: CheckInState, duoId: string): CheckInRefusal | null {
  if (duoId !== c.challengerDuoId && duoId !== c.challengedDuoId) return "not_in_challenge";
  if (c.checkedInAt) return "already_checked_in";
  if (c.status !== "ACCEPTED") return "not_accepted";
  return null;
}

/** Mag een speler uit één van `scannerDuoIds` deze code inwisselen? Geeft het scannende duo terug. */
export function checkRedeem(
  c: CheckInState,
  scannerDuoIds: readonly string[],
  now: Date,
): { ok: true; scannerDuoId: string } | { ok: false; code: CheckInRefusal } {
  if (c.checkedInAt) return { ok: false, code: "already_checked_in" };
  if (c.status !== "ACCEPTED") return { ok: false, code: "not_accepted" };
  if (!c.checkInCodeExpiresAt || c.checkInCodeExpiresAt.getTime() <= now.getTime()) {
    return { ok: false, code: "code_expired" };
  }
  const otherDuoId = c.checkInCodeDuoId === c.challengerDuoId ? c.challengedDuoId : c.challengerDuoId;
  if (scannerDuoIds.includes(otherDuoId)) return { ok: true, scannerDuoId: otherDuoId };
  if (c.checkInCodeDuoId && scannerDuoIds.includes(c.checkInCodeDuoId)) return { ok: false, code: "same_duo" };
  return { ok: false, code: "not_in_challenge" };
}
