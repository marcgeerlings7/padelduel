import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/currentUser";
import { createCheckInCodeSchema } from "@/lib/checkIn/checkIn";
import { jsonError } from "@/lib/http";
import { CheckInError, createCheckInCode } from "@/server/services/checkInService";

/**
 * QR-check-in (akkoord PO 2026-12-02): maakt een kortlevende code namens het
 * eigen duo. Body: { duoId, location?: { lat, lng } } (locatie optioneel).
 */
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const user = await getCurrentUser(request);
  if (!user) return jsonError("Niet ingelogd.", 401, "unauthorized");
  if (!z.string().uuid().safeParse(params.id).success) {
    return jsonError("Uitdaging niet gevonden.", 404, "challenge_not_found");
  }
  const parsed = createCheckInCodeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Ongeldige invoer.", 400, "invalid_input");

  try {
    const result = await createCheckInCode(params.id, parsed.data.duoId, user.id, parsed.data.location ?? null);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    if (err instanceof CheckInError) return jsonError(err.message, err.httpStatus, err.code);
    throw err;
  }
}
