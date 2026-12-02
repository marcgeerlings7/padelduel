import { z } from "zod";

/** Bovengrens wordt in de service tegen platform_config.duo_pause_max_days gecontroleerd. */
export const pauseDuoSchema = z.object({ days: z.number().int().min(1).max(365) });

export const duoIdParamSchema = z.string().uuid();
