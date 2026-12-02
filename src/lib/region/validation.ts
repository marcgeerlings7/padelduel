import { z } from "zod";

export const regionIdParamSchema = z.string().uuid();

/**
 * Admin: regio in pre-launch zetten of openen (akkoord PO 2026-12-02).
 * `deadline` is een ISO-datum/tijd; minstens één van drempel/datum is
 * verplicht (ook als CHECK-constraint in de database).
 */
export const updateRegionLaunchSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("open") }),
  z
    .object({
      action: z.literal("prelaunch"),
      threshold: z.number().int().min(1).max(100_000).nullable(),
      deadline: z.string().datetime({ offset: true }).nullable(),
    })
    .refine((v) => v.threshold !== null || v.deadline !== null, {
      message: "Geef een drempel, een uiterlijke openingsdatum of allebei op.",
    }),
]);
