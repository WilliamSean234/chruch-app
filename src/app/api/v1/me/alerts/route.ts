import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { requirePermission } from "@/lib/rbac";
import { alertApplyBody, alertSetBody, alertTargetQuery, applyAlertsToAll, getMyAlerts, setMyAlert } from "@/lib/serviceAlerts";

/** Alert saya untuk satu jadwal: ?kind=SERVICE|REHEARSAL|MEETING|COMMUNITY&targetId=…  `eligible: false` bila saya tidak ikut jadwal itu (atau sudah mulai). */
export const GET = handle(async (req: Request) => {
  const u = await requireUser(req);
  requirePermission(u, "schedule.read-own");
  const q = alertTargetQuery.parse(Object.fromEntries(new URL(req.url).searchParams));
  return NextResponse.json(await getMyAlerts(u, q.kind, q.targetId));
});

/** Pasang, ganti, atau hapus satu alert saya: { kind, targetId, slot: 1|2, minutesBefore: menit | null }. */
export const PUT = handle(async (req: Request) => {
  const u = await requireUser(req);
  requirePermission(u, "schedule.read-own");
  return NextResponse.json(await setMyAlert(u, alertSetBody.parse(await req.json())));
});

/** Terapkan susunan alert yang sama ke semua jadwal mendatang sejenis: { kind, alerts: [{ slot, minutesBefore }] }. */
export const POST = handle(async (req: Request) => {
  const u = await requireUser(req);
  requirePermission(u, "schedule.read-own");
  return NextResponse.json(await applyAlertsToAll(u, alertApplyBody.parse(await req.json())));
});
