import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { forbidden } from "@/lib/errors";
import { createMinistry, ministryBody, ministryCreateTeamIds } from "@/lib/teams";
import { audit } from "@/lib/audit";
import { ebmMemberTeamIds } from "@/lib/ebmAccess";
import { committeeEventIds } from "@/lib/committee";
import { can } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";

export const POST = handle(async (req: Request) => {
  const u = await requireUser(req);
  const body = ministryBody.parse(await req.json());
  // Superadmin untuk semua tim; Admin Tim EBM dan orang EBM hanya menambah pelayanan baru di tim EBM miliknya.
  const allowed = new Set([...(await ministryCreateTeamIds(u)), ...(await ebmMemberTeamIds(u))]);
  // Tim panitia: Penjadwal dan panitia acara juga boleh menambah posisi (Konsumsi, Sie Acara, dst.), karena posisinya berbeda tiap acara.
  if (!allowed.has(body.teamTypeId) && (can(u, "event.write") || (await committeeEventIds(u)).length > 0)) {
    const t = await prisma.teamType.findFirst({ where: { id: body.teamTypeId, tenantId: u.tenantId, deletedAt: null, eventId: null, isCommittee: true }, select: { id: true } });
    if (t) allowed.add(t.id);
  }
  if (!allowed.has(body.teamTypeId)) throw forbidden("Pelayanan baru hanya bisa ditambah oleh Superadmin, orang EBM untuk tim EBM-nya, atau Penjadwal dan panitia untuk tim panitia.");
  const row = await createMinistry(u.tenantId, body);
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "ministry.create", entity: "Ministry", entityId: row.id, payload: { name: row.name } });
  return NextResponse.json(row, { status: 201 });
});
