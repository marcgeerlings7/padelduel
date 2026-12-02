import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { getAdminSignals } from "@/server/services/signalService";

export const dynamic = "force-dynamic";

/** Automatische signalen (akkoord PO 2026-12-02): alleen voor admins. */
export async function GET(request: NextRequest) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;
  return NextResponse.json(await getAdminSignals());
}
