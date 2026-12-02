import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/currentUser";
import { jsonError } from "@/lib/http";
import { getReferralSummary } from "@/server/services/referralService";

export const dynamic = "force-dynamic";

/** Groepslink van de ingelogde speler: { code, referredCount } (alleen een aantal, geen namen). */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser(request);
  if (!user) return jsonError("Niet ingelogd.", 401, "unauthorized");
  return NextResponse.json(await getReferralSummary(user.id));
}
