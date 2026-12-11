import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { requirePermission } from "@/lib/rbac";
import { alertSetBody, getMyAlerts, setMyAlert } from "@/lib/serviceAlerts";
import { z } from "zod";

const idParam = z.string().uuid();

/** Alert saya untuk satu acara. `eligible: false` bila saya tidak bertugas di acara terbit itu (atau sudah mulai). */
export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const u = await requireUser(req);
  requirePermission(u, "schedule.read-own");
  return NextResponse.json(await getMyAlerts(u, idParam.parse((await ctx.params).id)));
});

/** Pasang, ganti, atau hapus satu alert saya: { slot: 1|2, minutesBefore: menit | null }. */
export const PUT = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const u = await requireUser(req);
  requirePermission(u, "schedule.read-own");
  return NextResponse.json(await setMyAlert(u, idParam.parse((await ctx.params).id), alertSetBody.parse(await req.json())));
});
