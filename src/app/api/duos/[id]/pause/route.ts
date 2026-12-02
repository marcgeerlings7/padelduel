import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/currentUser";
import { duoIdParamSchema, pauseDuoSchema } from "@/lib/duo/pauseValidation";
import { jsonError } from "@/lib/http";
import { DuoPauseError, pauseDuo, resumeDuo } from "@/server/services/duoPauseService";

/** Pauzestand starten: { days } (akkoord PO 2026-12-02). Alleen voor actieve leden. */
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const user = await getCurrentUser(request);
  if (!user) return jsonError("Niet ingelogd.", 401, "unauthorized");
  if (!duoIdParamSchema.safeParse(params.id).success) {
    return jsonError("Duo niet gevonden of al ontbonden.", 404, "duo_not_found");
  }

  const body = await request.json().catch(() => null);
  const parsed = pauseDuoSchema.safeParse(body);
  if (!parsed.success) return jsonError("Ongeldige invoer.", 400, "invalid_input");

  try {
    const { pausedUntil } = await pauseDuo(params.id, user.id, parsed.data.days);
    return NextResponse.json({ pausedUntil });
  } catch (err) {
    if (err instanceof DuoPauseError) return jsonError(err.message, err.httpStatus, err.code);
    throw err;
  }
}

/** Pauze vroegtijdig stoppen. */
export async function DELETE(request: NextRequest, { params }: { params: { id: string } }) {
  const user = await getCurrentUser(request);
  if (!user) return jsonError("Niet ingelogd.", 401, "unauthorized");
  if (!duoIdParamSchema.safeParse(params.id).success) {
    return jsonError("Duo niet gevonden of al ontbonden.", 404, "duo_not_found");
  }

  try {
    await resumeDuo(params.id, user.id);
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    if (err instanceof DuoPauseError) return jsonError(err.message, err.httpStatus, err.code);
    throw err;
  }
}
