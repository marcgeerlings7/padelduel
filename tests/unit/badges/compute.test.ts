import { describe, expect, it } from "vitest";
import { computeBadges, type BadgeMatch, type PlayerBadgeInput } from "@/lib/badges/compute";
import { BADGE_IDS, BADGES } from "@/lib/badges/definitions";

const now = new Date("2026-12-02T12:00:00Z");
const opts = { tierSize: 100, now };

function m(won: boolean, extra: Partial<BadgeMatch> = {}): BadgeMatch {
  return {
    duoId: "D1",
    opponentDuoId: "O1",
    won,
    sets: won ? [{ own: 6, opponent: 4 }, { own: 6, opponent: 3 }] : [{ own: 4, opponent: 6 }, { own: 3, opponent: 6 }],
    resultType: "PLAYED",
    ownRatingBefore: 1200,
    opponentRatingBefore: 1200,
    at: new Date("2026-11-01"),
    verified: false,
    ...extra,
  };
}

function input(extra: Partial<PlayerBadgeInput> = {}): PlayerBadgeInput {
  return {
    accountCreatedAt: new Date("2026-10-01"),
    matches: [],
    forfeitPenalties: 0,
    duos: [{ id: "D1", startRating: 1200, maxRating: 1200, isFounding: false, isPioneer: false }],
    isRegionNumberOne: false,
    activatedReferrals: 0,
    ...extra,
  };
}

const earned = (i: PlayerBadgeInput) => computeBadges(i, opts).earned.sort();

describe("badge-definities", () => {
  it("hebben unieke id's", () => {
    expect(new Set(BADGE_IDS).size).toBe(BADGES.length);
  });
});

describe("computeBadges", () => {
  it("een nieuwe speler heeft geen badges", () => {
    expect(earned(input())).toEqual([]);
  });

  it("mijlpalen op aantal wedstrijden, verspreid over tegenstanders", () => {
    const matches = Array.from({ length: 25 }, (_, i) => m(i % 2 === 0, { opponentDuoId: `O${i}`, at: new Date(2026, 0, i + 1) }));
    expect(earned(input({ matches }))).toEqual(["matches_10", "matches_25", "word_is_word"]);
  });

  it("woord is woord vervalt met een forfeit-straf", () => {
    const matches = Array.from({ length: 20 }, (_, i) => m(i % 2 === 0, { opponentDuoId: `O${i}`, at: new Date(2026, 0, i + 1) }));
    expect(earned(input({ matches, forfeitPenalties: 1 }))).not.toContain("word_is_word");
  });

  it("on fire: 5 op rij met hetzelfde duo, chronologisch", () => {
    const streak = [1, 2, 3, 4, 5].map((d) => m(true, { opponentDuoId: `O${d}`, at: new Date(2026, 0, d) }));
    expect(earned(input({ matches: streak }))).toContain("on_fire");
    const broken = [...streak, m(false, { opponentDuoId: "X", at: new Date(2026, 0, 3, 12) })];
    expect(earned(input({ matches: broken }))).not.toContain("on_fire");
  });

  it("reuzendoder: winst tegen twee tiers hoger", () => {
    expect(earned(input({ matches: [m(true, { ownRatingBefore: 1150, opponentRatingBefore: 1300 })] }))).toContain("giant_killer");
    expect(earned(input({ matches: [m(true, { ownRatingBefore: 1150, opponentRatingBefore: 1299 })] }))).not.toContain("giant_killer");
    expect(earned(input({ matches: [m(false, { ownRatingBefore: 1150, opponentRatingBefore: 1400 })] }))).not.toContain("giant_killer");
  });

  it("comeback en brilstopper, maar niet bij een walkover", () => {
    const comeback = m(true, { sets: [{ own: 3, opponent: 6 }, { own: 6, opponent: 0 }, { own: 10, opponent: 8 }] });
    expect(earned(input({ matches: [comeback] }))).toEqual(["bagel", "comeback"]);
    const walkover = m(true, { resultType: "WALKOVER", sets: [{ own: 6, opponent: 0 }, { own: 6, opponent: 0 }] });
    expect(earned(input({ matches: [walkover] }))).toEqual([]);
  });

  it("klimmer, koning, rivalen, check-ins en community", () => {
    const rivals = [1, 2, 3, 4, 5].map((d) => m(d % 2 === 0, { at: new Date(2026, 0, d), verified: true }));
    const result = earned(
      input({
        matches: rivals,
        duos: [{ id: "D1", startRating: 1190, maxRating: 1305, isFounding: true, isPioneer: true }],
        isRegionNumberOne: true,
        activatedReferrals: 5,
      }),
    );
    expect(result).toEqual(["ambassador", "climber", "founding", "king", "pioneer", "rivals"]);
  });

  it("baanbevestigd vanaf 10 check-ins, en de teller staat in stats", () => {
    const matches = Array.from({ length: 10 }, (_, i) => m(i % 2 === 0, { opponentDuoId: `O${i}`, verified: true, at: new Date(2026, 0, i + 1) }));
    const result = computeBadges(input({ matches, activatedReferrals: 2 }), opts);
    expect(result.earned).toContain("verified_10");
    expect(result.stats).toEqual({ matches: 10, verified: 10, referrals: 2 });
  });

  it("veteraan: een jaar lid met minstens één wedstrijd", () => {
    expect(earned(input({ accountCreatedAt: new Date("2025-12-01"), matches: [m(false)] }))).toEqual(["veteran"]);
    expect(earned(input({ accountCreatedAt: new Date("2025-12-01") }))).toEqual([]);
  });
});
