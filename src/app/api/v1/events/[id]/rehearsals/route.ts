import { NextResponse } from "next/server";
import { requireRehearsalManage } from "@/lib/ebmAccess";
import { handle, notFound } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { canSeeDrafts } from "@/lib/calendar";
import { requireEventUser } from "@/lib/committee";
import { requirePermission } from "@/lib/rbac";
import { createRehearsal, listRehearsals, rehearsalBody } from "@/lib/rehearsals";
import { audit } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireEventUser(req, (await params).id);
  requirePermission(u, "calendar.read");
  const { id } = await params;
  const ev = await prisma.event.findFirst({ where: { id, tenantId: u.tenantId, deletedAt: null, kind: "IBADAH" }, select: { status: true } });
  if (!ev || (ev.status === "DRAFT" && !canSeeDrafts(u))) throw notFound("Acara"); // draf belum untuk umum
  return NextResponse.json(await listRehearsals(u.tenantId, id, u));
});

export const POST = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireEventUser(req, (await params).id);
  await requireRehearsalManage(u);
  const { id } = await params;
  const r = await createRehearsal(u, id, rehearsalBody.parse(await req.json()));
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "rehearsal.create", entity: "RehearsalSession", entityId: r.id, payload: { eventId: id } });
  return NextResponse.json(r, { status: 201 });
});
