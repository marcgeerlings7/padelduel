import { describe, expect, it } from "vitest";
import { DEFAULT_SIGNAL_CONFIG, detectSignals, type SignalMatch } from "@/lib/signals/detect";

let n = 0;
function match(a: string, b: string, winner: string, extra: Partial<SignalMatch> = {}): SignalMatch {
  n += 1;
  return {
    id: `m${n}`,
    challengerDuoId: a,
    challengedDuoId: b,
    winnerDuoId: winner,
    confirmedAt: new Date("2026-11-01"),
    scoreRaw: "6-4,6-4",
    verified: false,
    sharedMember: false,
    ...extra,
  };
}

describe("detectSignals", () => {
  it("geen signalen bij normaal spel", () => {
    const matches = [match("A", "B", "A"), match("C", "D", "D"), match("A", "C", "C")];
    expect(detectSignals(matches, new Map([["A", 20]]), DEFAULT_SIGNAL_CONFIG)).toEqual([]);
  });

  it("herhaalde paren: om beurten winnen zonder check-in is hoog", () => {
    const matches = [match("A", "B", "A"), match("B", "A", "B"), match("A", "B", "A"), match("B", "A", "B")];
    const [signal] = detectSignals(matches, new Map(), DEFAULT_SIGNAL_CONFIG);
    expect(signal).toMatchObject({ kind: "repeated_pair", severity: "high", value: 4 });
    expect(signal.duoIds.sort()).toEqual(["A", "B"]);
  });

  it("herhaalde paren met check-ins of steeds dezelfde winnaar is 'let op'", () => {
    const sameWinner = [1, 2, 3, 4].map(() => match("A", "B", "A"));
    expect(detectSignals(sameWinner, new Map(), DEFAULT_SIGNAL_CONFIG)[0]).toMatchObject({ severity: "medium" });
    const verified = [1, 2, 3, 4].map((i) => match("A", "B", i % 2 ? "A" : "B", { verified: true }));
    expect(detectSignals(verified, new Map(), DEFAULT_SIGNAL_CONFIG)[0]).toMatchObject({ severity: "medium" });
  });

  it("dezelfde speler aan beide kanten is altijd hoog", () => {
    const signals = detectSignals([match("A", "B", "A", { sharedMember: true })], new Map(), DEFAULT_SIGNAL_CONFIG);
    expect(signals).toEqual([expect.objectContaining({ kind: "shared_member", severity: "high" })]);
  });

  it("snelle stijger: drempel en dubbele drempel", () => {
    const signals = detectSignals([], new Map([["A", 150], ["B", 300], ["C", 149]]), DEFAULT_SIGNAL_CONFIG);
    expect(signals.map((s) => [s.duoIds[0], s.severity])).toEqual([
      ["B", "high"],
      ["A", "medium"],
    ]);
  });

  it("nooit ingecheckt vanaf het minimum aantal wedstrijden", () => {
    const opponents = ["B", "C", "D", "E", "F"];
    const matches = opponents.map((o) => match("A", o, "A"));
    const signals = detectSignals(matches, new Map(), DEFAULT_SIGNAL_CONFIG);
    expect(signals).toEqual([expect.objectContaining({ kind: "unverified", duoIds: ["A"], value: 5 })]);
    matches[0].verified = true;
    expect(detectSignals(matches, new Map(), DEFAULT_SIGNAL_CONFIG)).toEqual([]);
  });
});
