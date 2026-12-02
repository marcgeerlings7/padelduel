import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { jsonError } from "@/lib/http";
import { regionIdParamSchema, updateRegionLaunchSchema } from "@/lib/region/validation";
import { RegionLaunchError, updateRegionLaunch } from "@/server/services/regionLaunchService";

/** Regio in pre-launch zetten (drempel/uiterlijke datum) of direct openen. */
export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;
  if (!regionIdParamSchema.safeParse(params.id).success) {
    return jsonError("Regio niet gevonden.", 404, "region_not_found");
  }

  const body = await request.json().catch(() => null);
  const parsed = updateRegionLaunchSchema.safeParse(body);
  if (!parsed.success) {
    const message = parsed.error.issues.find((i) => i.code === "custom")?.message ?? "Ongeldige invoer.";
    return jsonError(message, 400, "invalid_input");
  }

  try {
    const update =
      parsed.data.action === "open"
        ? ({ action: "open" } as const)
        : ({
            action: "prelaunch",
            threshold: parsed.data.threshold,
            deadline: parsed.data.deadline ? new Date(parsed.data.deadline) : null,
          } as const);
    return NextResponse.json(await updateRegionLaunch(admin.id, params.id, update));
  } catch (err) {
    if (err instanceof RegionLaunchError) return jsonError(err.message, err.httpStatus, err.code);
    throw err;
  }
}
