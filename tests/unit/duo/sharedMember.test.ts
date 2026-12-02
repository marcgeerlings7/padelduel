import { describe, expect, it } from "vitest";
import { duosShareMember, duosSharingMemberWith } from "@/lib/duo/sharedMember";

const ms = [
  { userId: "u1", duoId: "A" },
  { userId: "u2", duoId: "A" },
  { userId: "u2", duoId: "B" },
  { userId: "u3", duoId: "B" },
  { userId: "u4", duoId: "C" },
  { userId: "u5", duoId: "C" },
];

describe("niet tegen jezelf spelen", () => {
  it("herkent een gedeelde speler (in beide richtingen)", () => {
    expect(duosShareMember(ms, "A", "B")).toBe(true);
    expect(duosShareMember(ms, "B", "A")).toBe(true);
    expect(duosShareMember(ms, "A", "C")).toBe(false);
  });

  it("geeft de duo's die een speler delen, zonder het duo zelf", () => {
    expect(duosSharingMemberWith(ms, "A")).toEqual(["B"]);
    expect(duosSharingMemberWith(ms, "C")).toEqual([]);
  });
});
