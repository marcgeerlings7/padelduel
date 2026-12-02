import { describe, expect, it } from "vitest";
import { checkPauseRequest, DEFAULT_PAUSE_CONFIG, isDuoPaused } from "@/lib/duo/pause";

const DAY = 86_400_000;
const now = new Date("2026-12-02T12:00:00Z");
const base = { days: 7, pausedUntil: null, hasActiveChallenge: false, now, config: DEFAULT_PAUSE_CONFIG };

describe("isDuoPaused", () => {
  it("alleen een pauze in de toekomst telt", () => {
    expect(isDuoPaused(null, now)).toBe(false);
    expect(isDuoPaused(undefined, now)).toBe(false);
    expect(isDuoPaused(new Date(now.getTime() - 1), now)).toBe(false);
    expect(isDuoPaused(new Date(now.getTime() + 1), now)).toBe(true);
  });
});

describe("checkPauseRequest", () => {
  it("staat een geldige pauze toe en rekent het einde uit", () => {
    expect(checkPauseRequest(base)).toEqual({ ok: true, pausedUntil: new Date(now.getTime() + 7 * DAY) });
  });

  it.each([0, -1, 1.5, 29])("weigert ongeldig aantal dagen (%s)", (days) => {
    expect(checkPauseRequest({ ...base, days })).toMatchObject({ ok: false, code: "invalid_days" });
  });

  it("weigert als het duo al gepauzeerd is", () => {
    const r = checkPauseRequest({ ...base, pausedUntil: new Date(now.getTime() + DAY) });
    expect(r).toMatchObject({ ok: false, code: "already_paused" });
  });

  it("weigert met een lopende uitdaging", () => {
    expect(checkPauseRequest({ ...base, hasActiveChallenge: true })).toMatchObject({
      ok: false,
      code: "has_active_challenge",
    });
  });

  it("dwingt de cooldown af vanaf het einde van de vorige pauze", () => {
    const pausedUntil = new Date(now.getTime() - 3 * DAY);
    const r = checkPauseRequest({ ...base, pausedUntil });
    expect(r).toEqual({ ok: false, code: "pause_cooldown", availableFrom: new Date(pausedUntil.getTime() + 14 * DAY) });
  });

  it("na de cooldown mag het weer", () => {
    const r = checkPauseRequest({ ...base, pausedUntil: new Date(now.getTime() - 14 * DAY) });
    expect(r.ok).toBe(true);
  });
});
