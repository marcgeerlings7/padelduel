import { describe, expect, it } from "vitest";
import { isRegionOpen, shouldOpenRegion, toRegionLaunchStatus } from "@/lib/region/launch";

const now = new Date("2026-12-02T12:00:00Z");
const prelaunch = (threshold: number | null, deadline: Date | null) => ({
  launchedAt: null,
  launchThreshold: threshold,
  launchDeadline: deadline,
});

describe("isRegionOpen", () => {
  it("is afgeleid uit launchedAt", () => {
    expect(isRegionOpen({ launchedAt: null })).toBe(false);
    expect(isRegionOpen({ launchedAt: now })).toBe(true);
  });
});

describe("shouldOpenRegion", () => {
  it("opent bij het halen van de drempel", () => {
    expect(shouldOpenRegion(prelaunch(10, null), 9, now)).toBe(false);
    expect(shouldOpenRegion(prelaunch(10, null), 10, now)).toBe(true);
  });

  it("opent uiterlijk op de deadline, ook onder de drempel", () => {
    expect(shouldOpenRegion(prelaunch(100, new Date("2026-12-03T00:00:00Z")), 3, now)).toBe(false);
    expect(shouldOpenRegion(prelaunch(100, now), 3, now)).toBe(true);
  });

  it("een al open regio hoeft niet opnieuw open", () => {
    expect(shouldOpenRegion({ launchedAt: now, launchThreshold: 1, launchDeadline: null }, 50, now)).toBe(false);
  });
});

describe("toRegionLaunchStatus", () => {
  it("berekent resterend aantal en voortgang", () => {
    const s = toRegionLaunchStatus(prelaunch(200, null), 50);
    expect(s).toMatchObject({ isOpen: false, duosToGo: 150, progress: 0.25 });
  });

  it("begrenst voortgang op 1 en resterend op 0", () => {
    const s = toRegionLaunchStatus(prelaunch(10, null), 12);
    expect(s).toMatchObject({ duosToGo: 0, progress: 1 });
  });

  it("zonder drempel geen voortgang", () => {
    const s = toRegionLaunchStatus(prelaunch(null, now), 4);
    expect(s).toMatchObject({ duosToGo: 0, progress: null, deadline: now });
  });
});
