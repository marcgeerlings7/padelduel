import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isRegionOpen, toRegionLaunchStatus, type RegionLaunchStatus } from "@/lib/region/launch";
import { sortRegionsDemoLast } from "@/lib/region/demo";

/**
 * Regio-lancering (akkoord PO 2026-12-02). Zie src/lib/region/launch.ts voor
 * de regels. Openen gebeurt met één voorwaardelijke UPDATE (compare-and-swap
 * op launched_at IS NULL), zodat de job, een gelijktijdige duo-aanmaak en een
 * admin elkaar niet in de weg zitten en het openen idempotent is.
 */

export class RegionLaunchError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly httpStatus: number,
  ) {
    super(message);
  }
}

const REGION_LAUNCH_SELECT = {
  id: true,
  name: true,
  slug: true,
  launchedAt: true,
  launchThreshold: true,
  launchDeadline: true,
} as const;

async function activeDuoCounts(regionIds: string[]): Promise<Map<string, number>> {
  if (regionIds.length === 0) return new Map();
  const rows = await prisma.duo.groupBy({
    by: ["regionId"],
    where: { regionId: { in: regionIds }, isActive: true },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.regionId, r._count._all]));
}

export type RegionWithLaunch = { id: string; name: string; slug: string; launch: RegionLaunchStatus };

/** Alle regio's met hun lanceerstatus (publiek: alleen aantallen, geen persoonsgegevens). */
export async function listRegionsWithLaunch(): Promise<RegionWithLaunch[]> {
  const regions = await prisma.region.findMany({ select: REGION_LAUNCH_SELECT, orderBy: { name: "asc" } });
  const counts = await activeDuoCounts(regions.map((r) => r.id));
  return sortRegionsDemoLast(regions).map(({ launchedAt, launchThreshold, launchDeadline, ...region }) => ({
    ...region,
    launch: toRegionLaunchStatus({ launchedAt, launchThreshold, launchDeadline }, counts.get(region.id) ?? 0),
  }));
}

export async function getRegionLaunchStatus(regionId: string): Promise<RegionLaunchStatus | null> {
  const region = await prisma.region.findUnique({ where: { id: regionId }, select: REGION_LAUNCH_SELECT });
  if (!region) return null;
  const counts = await activeDuoCounts([regionId]);
  return toRegionLaunchStatus(region, counts.get(regionId) ?? 0);
}

export async function isRegionLaunched(regionId: string): Promise<boolean> {
  const region = await prisma.region.findUnique({ where: { id: regionId }, select: { launchedAt: true } });
  return region !== null && isRegionOpen(region);
}

/**
 * Opent de regio als die in pre-launch staat en de drempel of deadline is
 * gehaald. Geeft true als DEZE aanroep de regio opende.
 */
export async function tryOpenRegion(regionId: string, now: Date = new Date()): Promise<boolean> {
  const opened = await prisma.$queryRaw<{ id: string }[]>`
    UPDATE "region" AS r
    SET "launched_at" = ${now}
    WHERE r."id" = ${regionId}::uuid
      AND r."launched_at" IS NULL
      AND (
        (r."launch_threshold" IS NOT NULL
          AND (SELECT COUNT(*) FROM "duo" d WHERE d."region_id" = r."id" AND d."is_active" = true) >= r."launch_threshold")
        OR (r."launch_deadline" IS NOT NULL AND r."launch_deadline" <= ${now})
      )
    RETURNING r."id"
  `;
  return opened.length > 0;
}

/** Job: opent alle regio's in pre-launch waarvan de drempel of deadline is gehaald. */
export async function openDueRegions(now: Date = new Date()): Promise<string[]> {
  const pending = await prisma.region.findMany({ where: { launchedAt: null }, select: { id: true } });
  const opened: string[] = [];
  for (const { id } of pending) {
    if (await tryOpenRegion(id, now)) opened.push(id);
  }
  return opened;
}

/** Na het aanmaken van een duo: misschien is de drempel nu gehaald. Breekt nooit de aanroeper. */
export async function tryOpenRegionSafely(regionId: string): Promise<void> {
  try {
    await tryOpenRegion(regionId);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[regio-lancering] openen na duo-aanmaak mislukt:", err instanceof Error ? err.message : err);
  }
}

export type RegionLaunchUpdate =
  | { action: "prelaunch"; threshold: number | null; deadline: Date | null }
  | { action: "open" };

/** Admin: regio in pre-launch zetten (of drempel/datum wijzigen) of direct openen. */
export async function updateRegionLaunch(
  adminUserId: string,
  regionId: string,
  update: RegionLaunchUpdate,
): Promise<RegionLaunchStatus> {
  const region = await prisma.region.findUnique({ where: { id: regionId }, select: REGION_LAUNCH_SELECT });
  if (!region) {
    throw new RegionLaunchError("Regio niet gevonden.", "region_not_found", 404);
  }

  if (update.action === "open") {
    if (region.launchedAt === null) {
      await prisma.$transaction([
        prisma.region.updateMany({ where: { id: regionId, launchedAt: null }, data: { launchedAt: new Date() } }),
        prisma.auditLog.create({
          data: { entityType: "region", entityId: regionId, action: "region_opened", performedBy: adminUserId },
        }),
      ]);
    }
  } else {
    if (update.threshold === null && update.deadline === null) {
      throw new RegionLaunchError(
        "Geef een drempel, een uiterlijke openingsdatum of allebei op.",
        "launch_trigger_required",
        400,
      );
    }
    if (update.deadline !== null && update.deadline.getTime() <= Date.now()) {
      throw new RegionLaunchError("De uiterlijke openingsdatum moet in de toekomst liggen.", "deadline_in_past", 400);
    }
    // Terug naar pre-launch kan alleen zolang er in de regio nog niets is
    // uitgedaagd: anders zouden lopende uitdagingen en deadlines vastlopen.
    if (region.launchedAt !== null) {
      const challengeCount = await prisma.challenge.count({ where: { challengerDuo: { regionId } } });
      if (challengeCount > 0) {
        throw new RegionLaunchError(
          "Deze regio is al open en er is al uitgedaagd; terug naar pre-launch kan niet meer.",
          "region_already_active",
          400,
        );
      }
    }
    await prisma.$transaction([
      prisma.region.update({
        where: { id: regionId },
        data: { launchedAt: null, launchThreshold: update.threshold, launchDeadline: update.deadline },
      }),
      prisma.auditLog.create({
        data: {
          entityType: "region",
          entityId: regionId,
          action: "region_prelaunch_set",
          performedBy: adminUserId,
          payload: {
            threshold: update.threshold,
            deadline: update.deadline?.toISOString() ?? null,
          } satisfies Prisma.InputJsonObject,
        },
      }),
    ]);
    // De drempel kan al gehaald zijn.
    await tryOpenRegion(regionId);
  }

  const status = await getRegionLaunchStatus(regionId);
  return status!;
}
