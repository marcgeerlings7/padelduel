/**
 * Pauzestand (akkoord PO 2026-12-02, panelfeedback "voelt als verplichting":
 * vakantie, blessure, competitieseizoen, kinderen). Een gepauzeerd duo kan
 * niet uitdagen en niet uitgedaagd worden; zo kan het ook geen
 * forfeit-penalty oplopen.
 *
 * Gepauzeerd = `pausedUntil` ligt in de toekomst (afgeleid). Regels:
 * - Alleen zonder actieve uitdaging (PENDING/ACCEPTED): pauzeren is geen
 *   manier om onder een lopende verplichting uit te komen.
 * - Hooguit `maxDays` per pauze; daarna een cooldown van `cooldownDays`,
 *   gerekend vanaf het einde van de vorige pauze (ook bij vroegtijdig stoppen).
 *
 * Pure functies, geen I/O.
 */

export const PAUSE_CONFIG_KEYS = {
  maxDays: "duo_pause_max_days",
  cooldownDays: "duo_pause_cooldown_days",
} as const;

export type PauseConfig = { maxDays: number; cooldownDays: number };

/** Fallbacks zolang een config-rij ontbreekt (zelfde waarden als de migratie). */
export const DEFAULT_PAUSE_CONFIG: PauseConfig = { maxDays: 28, cooldownDays: 14 };

const DAY_MS = 24 * 60 * 60 * 1000;

export function isDuoPaused(pausedUntil: Date | null | undefined, now: Date): boolean {
  return pausedUntil != null && pausedUntil.getTime() > now.getTime();
}

export type PauseCheck =
  | { ok: true; pausedUntil: Date }
  | { ok: false; code: "invalid_days" | "already_paused" | "has_active_challenge" | "pause_cooldown"; availableFrom?: Date };

export function checkPauseRequest(input: {
  days: number;
  pausedUntil: Date | null;
  hasActiveChallenge: boolean;
  now: Date;
  config: PauseConfig;
}): PauseCheck {
  const { days, pausedUntil, hasActiveChallenge, now, config } = input;
  if (!Number.isInteger(days) || days < 1 || days > config.maxDays) {
    return { ok: false, code: "invalid_days" };
  }
  if (isDuoPaused(pausedUntil, now)) {
    return { ok: false, code: "already_paused" };
  }
  if (hasActiveChallenge) {
    return { ok: false, code: "has_active_challenge" };
  }
  if (pausedUntil !== null) {
    const availableFrom = new Date(pausedUntil.getTime() + config.cooldownDays * DAY_MS);
    if (availableFrom.getTime() > now.getTime()) {
      return { ok: false, code: "pause_cooldown", availableFrom };
    }
  }
  return { ok: true, pausedUntil: new Date(now.getTime() + days * DAY_MS) };
}
