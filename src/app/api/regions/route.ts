import { NextResponse } from "next/server";
import { listRegionsWithLaunch } from "@/server/services/regionLaunchService";

// Zonder request-afhankelijkheid zou Next.js deze route bij de build statisch
// vastleggen (met de regio's van dát moment — op productie: een lege lijst).
export const dynamic = "force-dynamic";

/**
 * Regio's (demoregio achteraan, verzoek PO 2026-11-22) met hun lanceerstatus
 * (akkoord PO 2026-12-02): open of pre-launch, teller, drempel en uiterlijke
 * datum. Alleen aantallen, geen persoonsgegevens.
 */
export async function GET() {
  return NextResponse.json(await listRegionsWithLaunch());
}
