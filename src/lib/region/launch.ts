/**
 * Regio-lancering (akkoord PO 2026-12-02, panelfeedback "kip-en-ei"). Een
 * regio kan in pre-launch staan: duo's schrijven zich in en zien een teller,
 * maar uitdagen kan pas zodra de regio open is. "Open" is AFGELEID uit
 * `launchedAt` (net als ladderpositie en tier geen losse boolean).
 *
 * De regio gaat open zodra het aantal actieve duo's de drempel haalt, of
 * uiterlijk op de deadline. De panelfeedback was expliciet: alleen een drempel
 * ("wanneer gaat het dan open?") werkt niet zonder uiterlijke datum.
 *
 * Pure functies, geen I/O.
 */

export type RegionLaunchFields = {
  launchedAt: Date | null;
  launchThreshold: number | null;
  launchDeadline: Date | null;
};

export type RegionLaunchStatus = {
  isOpen: boolean;
  launchedAt: Date | null;
  activeDuoCount: number;
  threshold: number | null;
  deadline: Date | null;
  /** Nog nodig tot de drempel (0 als gehaald of er geen drempel is). */
  duosToGo: number;
  /** 0..1 voor een voortgangsbalk; null zonder drempel. */
  progress: number | null;
};

export function isRegionOpen(region: Pick<RegionLaunchFields, "launchedAt">): boolean {
  return region.launchedAt !== null;
}

/** Moet een regio in pre-launch NU open? (false voor een regio die al open is.) */
export function shouldOpenRegion(region: RegionLaunchFields, activeDuoCount: number, now: Date): boolean {
  if (isRegionOpen(region)) return false;
  if (region.launchThreshold !== null && activeDuoCount >= region.launchThreshold) return true;
  if (region.launchDeadline !== null && region.launchDeadline.getTime() <= now.getTime()) return true;
  return false;
}

export function toRegionLaunchStatus(region: RegionLaunchFields, activeDuoCount: number): RegionLaunchStatus {
  const threshold = region.launchThreshold;
  return {
    isOpen: isRegionOpen(region),
    launchedAt: region.launchedAt,
    activeDuoCount,
    threshold,
    deadline: region.launchDeadline,
    duosToGo: threshold === null ? 0 : Math.max(0, threshold - activeDuoCount),
    progress: threshold === null ? null : Math.min(1, activeDuoCount / threshold),
  };
}
