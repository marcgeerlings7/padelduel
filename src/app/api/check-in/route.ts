import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/currentUser";
import { redeemCheckInSchema } from "@/lib/checkIn/checkIn";
import { jsonError } from "@/lib/http";
import { CheckInError, redeemCheckInCode } from "@/server/services/checkInService";

/** QR-check-in inwisselen: { code, location? } door een speler van het andere duo. */
export async function POST(request: NextRequest) {
  const user = await getCurrentUser(request);
  if (!user) return jsonError("Niet ingelogd.", 401, "unauthorized");
  const parsed = redeemCheckInSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Deze code klopt niet. Een code heeft 6 tekens.", 400, "invalid_code");

  try {
    const result = await redeemCheckInCode(parsed.data.code, user.id, parsed.data.location ?? null);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof CheckInError) return jsonError(err.message, err.httpStatus, err.code);
    throw err;
  }
}
