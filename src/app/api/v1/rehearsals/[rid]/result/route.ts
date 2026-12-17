import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { asCommittee } from "@/lib/committee";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/rbac";
import { resultNoteBody, setResultNote } from "@/lib/rehearsals";
import { audit } from "@/lib/audit";

type Ctx = { params: Promise<{ rid: string }> };

/** Catatan hasil latihan: ditulis Penjadwal atau PIC tim yang berlatih (dicek di setResultNote); peserta membacanya lewat jadwalnya. */
export const PUT = handle(async (req: Request, { params }: Ctx) => {
  const user = await requireUser(req);
  requirePermission(user, "calendar.read");
  const { rid } = await params;
  const ses = await prisma.rehearsalSession.findFirst({ where: { id: rid, tenantId: user.tenantId, deletedAt: null }, select: { eventId: true } });
  const u = ses ? await asCommittee(user, ses.eventId) : user; // panitia acara ini = penjadwal acara ini
  const b = resultNoteBody.parse(await req.json());
  const r = await setResultNote(u, rid, b.note);
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "rehearsal.result", entity: "RehearsalSession", entityId: rid, payload: { cleared: !r.resultNote } });
  return NextResponse.json(r);
});
