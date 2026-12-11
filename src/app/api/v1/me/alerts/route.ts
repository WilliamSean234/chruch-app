import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { requirePermission } from "@/lib/rbac";
import { alertApplyBody, applyAlertsToAll } from "@/lib/serviceAlerts";

/** Terapkan susunan alert yang sama ke semua jadwal terbit saya yang akan datang. */
export const POST = handle(async (req: Request) => {
  const u = await requireUser(req);
  requirePermission(u, "schedule.read-own");
  return NextResponse.json(await applyAlertsToAll(u, alertApplyBody.parse(await req.json())));
});
