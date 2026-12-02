import { describe, expect, it } from "vitest";
import {
  canCreateCode,
  CHECK_IN_CODE_LENGTH,
  checkInCodeSchema,
  checkRedeem,
  distanceMeters,
  generateCheckInCode,
  isNearby,
  type CheckInState,
} from "@/lib/checkIn/checkIn";

const now = new Date("2026-12-02T12:00:00Z");
const base: CheckInState = {
  status: "ACCEPTED",
  challengerDuoId: "A",
  challengedDuoId: "B",
  checkedInAt: null,
  checkInCodeDuoId: "A",
  checkInCodeExpiresAt: new Date(now.getTime() + 60_000),
};

describe("check-incode", () => {
  it("is 6 tekens uit het veilige alfabet en wordt genormaliseerd", () => {
    const code = generateCheckInCode();
    expect(code).toHaveLength(CHECK_IN_CODE_LENGTH);
    expect(checkInCodeSchema.parse(` ${code.toLowerCase()} `)).toBe(code);
    expect(checkInCodeSchema.safeParse("ABC12O").success).toBe(false);
  });
});

describe("canCreateCode", () => {
  it("alleen voor een duo uit een geaccepteerde, nog niet ingecheckte uitdaging", () => {
    expect(canCreateCode(base, "A")).toBeNull();
    expect(canCreateCode(base, "C")).toBe("not_in_challenge");
    expect(canCreateCode({ ...base, status: "PENDING" }, "A")).toBe("not_accepted");
    expect(canCreateCode({ ...base, checkedInAt: now }, "B")).toBe("already_checked_in");
  });
});

describe("checkRedeem", () => {
  it("lukt voor een speler van het andere duo", () => {
    expect(checkRedeem(base, ["B"], now)).toEqual({ ok: true, scannerDuoId: "B" });
  });

  it("het eigen duo kan zijn eigen code niet inwisselen", () => {
    expect(checkRedeem(base, ["A"], now)).toEqual({ ok: false, code: "same_duo" });
  });

  it("een speler in beide duo's telt als het andere duo (wordt als signaal opgepikt)", () => {
    expect(checkRedeem(base, ["A", "B"], now)).toEqual({ ok: true, scannerDuoId: "B" });
  });

  it("buitenstaanders, verlopen codes en dubbele check-ins worden geweigerd", () => {
    expect(checkRedeem(base, ["C"], now)).toEqual({ ok: false, code: "not_in_challenge" });
    expect(checkRedeem({ ...base, checkInCodeExpiresAt: now }, ["B"], now)).toEqual({ ok: false, code: "code_expired" });
    expect(checkRedeem({ ...base, checkedInAt: now }, ["B"], now)).toEqual({ ok: false, code: "already_checked_in" });
    expect(checkRedeem({ ...base, status: "COMPLETED" }, ["B"], now)).toEqual({ ok: false, code: "not_accepted" });
  });
});

describe("afstand", () => {
  const zwolle = { lat: 52.5168, lng: 6.083 };
  it("haversine geeft ruwweg de juiste afstand", () => {
    expect(distanceMeters(zwolle, zwolle)).toBe(0);
    // ~0.001° breedte ≈ 111 m
    expect(Math.round(distanceMeters(zwolle, { lat: 52.5178, lng: 6.083 }))).toBeGreaterThan(105);
    expect(Math.round(distanceMeters(zwolle, { lat: 52.5178, lng: 6.083 }))).toBeLessThan(118);
  });

  it("isNearby geeft null zonder beide locaties", () => {
    expect(isNearby(zwolle, null, 500)).toBeNull();
    expect(isNearby(zwolle, { lat: 52.518, lng: 6.084 }, 500)).toBe(true);
    expect(isNearby(zwolle, { lat: 52.3676, lng: 4.9041 }, 500)).toBe(false);
  });
});
