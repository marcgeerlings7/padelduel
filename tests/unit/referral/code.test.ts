import { describe, expect, it } from "vitest";
import { generateReferralCode, REFERRAL_ALPHABET, REFERRAL_CODE_LENGTH, referralCodeSchema } from "@/lib/referral/code";

describe("generateReferralCode", () => {
  it("geeft codes van de juiste lengte uit het veilige alfabet", () => {
    for (let i = 0; i < 200; i += 1) {
      const code = generateReferralCode();
      expect(code).toHaveLength(REFERRAL_CODE_LENGTH);
      for (const ch of code) expect(REFERRAL_ALPHABET).toContain(ch);
    }
  });

  it("is willekeurig", () => {
    const codes = new Set(Array.from({ length: 100 }, generateReferralCode));
    expect(codes.size).toBeGreaterThan(95);
  });
});

describe("referralCodeSchema", () => {
  it("normaliseert spaties en kleine letters", () => {
    expect(referralCodeSchema.parse(" abcd2345 ")).toBe("ABCD2345");
  });

  it.each(["ABCD234", "ABCD23456", "ABCD234O", "ABCD2341", "ABC-2345"])("weigert %s", (code) => {
    expect(referralCodeSchema.safeParse(code).success).toBe(false);
  });
});
