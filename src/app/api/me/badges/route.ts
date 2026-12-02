import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/currentUser";
import { jsonError } from "@/lib/http";
import { getPlayerBadges } from "@/server/services/badgeService";

export const dynamic = "force-dynamic";

/** Badges van de ingelogde speler (akkoord PO 2026-12-02). */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser(request);
  if (!user) return jsonError("Niet ingelogd.", 401, "unauthorized");
  return NextResponse.json(await getPlayerBadges(user.id));
}
