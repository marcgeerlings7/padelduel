import { prisma } from "@/lib/prisma";
import { getTier } from "@/lib/elo";
import { DuoStatsSummary, toDuoStatsSummary } from "@/lib/stats";
import { getConfigNumber, getConfigNumberOrDefault } from "@/server/repositories/platformConfigRepository";
import { isDuoPaused } from "@/lib/duo/pause";
import { getDuoStats } from "@/server/services/statsService";

export type LadderPosition = {
  id: string;
  name: string;
  regionId: string;
  currentRating: number;
  createdAt: Date;
  position: number;
  tier: number;
  /**
   * Founding Duo (akkoord PO 2026-12-02): afgeleid, het duo hoort bij de
   * eerste `founding_duo_count` duo's die zich in deze regio inschreven
   * (ook ontbonden duo's tellen mee voor de volgorde). Blijvend.
   */
  isFoundingDuo: boolean;
  /** Pauzestand (afgeleid uit paused_until). */
  isPaused: boolean;
};

/**
 * Ladderrij incl. afgeleide statistieken (zie statsService/src/lib/stats).
 * `wins`/`losses`/`streak` bestonden al; sinds de KNLTB-aanvullingen
 * tellen daarin uitsluitend BEVESTIGDE matches (voorheen telde een
 * forfeit-penalty als verlies — forfeits zitten nu in `reliability`).
 */
export type LadderEntry = LadderPosition & DuoStatsSummary;

type RawLadderEntry = Omit<LadderPosition, "tier" | "isPaused"> & { pausedUntil: Date | null };

export const FOUNDING_DUO_COUNT_KEY = "founding_duo_count";
export const DEFAULT_FOUNDING_DUO_COUNT = 250;

/**
 * Ladderpositie is een AFGELEIDE waarde (FR-3.3), berekend via een SQL
 * window function — nooit een opgeslagen kolom. ROW_NUMBER() (i.p.v. een
 * kale RANK()) zodat de tiebreaker uit US-C1 ("bij gelijke rating op
 * created_at, oudste eerst") ook daadwerkelijk de positie bepaalt i.p.v.
 * genegeerd te worden door gelijke ranks.
 *
 * Rating-tier (FR-3.5/FR-4.2) is eveneens afgeleid — floor(rating /
 * tier_size) — nooit een kolom.
 */
export async function getLadderPositions(regionId: string): Promise<LadderPosition[]> {
  const foundingCount = await getConfigNumberOrDefault(FOUNDING_DUO_COUNT_KEY, DEFAULT_FOUNDING_DUO_COUNT);
  const [rows, tierSize] = await Promise.all([
    prisma.$queryRaw<RawLadderEntry[]>`
      WITH signup AS (
        SELECT id, ROW_NUMBER() OVER (ORDER BY created_at ASC, id ASC) AS signup_rank
        FROM duo
        WHERE region_id = ${regionId}::uuid
      )
      SELECT
        d.id,
        d.name,
        d.region_id AS "regionId",
        d.current_rating AS "currentRating",
        d.created_at AS "createdAt",
        d.paused_until AS "pausedUntil",
        (s.signup_rank <= ${foundingCount}) AS "isFoundingDuo",
        (ROW_NUMBER() OVER (ORDER BY d.current_rating DESC, d.created_at ASC))::int AS position
      FROM duo d
      JOIN signup s ON s.id = d.id
      WHERE d.region_id = ${regionId}::uuid AND d.is_active = true
      ORDER BY d.current_rating DESC, d.created_at ASC
    `,
    getConfigNumber("rating_tier_size"),
  ]);

  const now = new Date();
  return rows.map(({ pausedUntil, ...row }) => ({
    ...row,
    isPaused: isDuoPaused(pausedUntil, now),
    tier: getTier(row.currentRating, tierSize),
  }));
}

/**
 * Ladder incl. W-L, reeks, saldo's, betrouwbaarheid en inactief-vlag voor
 * ALLE duo's van de regio — in twee extra geaggregeerde queries (geen N+1).
 */
export async function getLadder(regionId: string): Promise<LadderEntry[]> {
  const positions = await getLadderPositions(regionId);
  const stats = await getDuoStats(positions.map((p) => ({ id: p.id, createdAt: p.createdAt })));
  return positions.map((p) => ({ ...p, ...toDuoStatsSummary(stats.get(p.id)!) }));
}
