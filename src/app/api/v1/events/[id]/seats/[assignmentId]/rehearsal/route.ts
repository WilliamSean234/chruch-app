import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireEventUser } from "@/lib/committee";
import { requirePermission } from "@/lib/rbac";
import { requiredBody, setSeatRequired } from "@/lib/rehearsals";
import { audit } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string; assignmentId: string }> };

/** Wajib / tidak wajib latihan untuk satu kursi. */
export const PUT = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireEventUser(req, (await params).id);
  requirePermission(u, "calendar.read"); // hak sebenarnya diperiksa di server per kursi: rehearsal.write, atau orang EBM untuk tim EBM
  const { id, assignmentId } = await params;
  const b = requiredBody.parse(await req.json());
  const r = await setSeatRequired(u, id, assignmentId, b.required, b.override);
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "rehearsal.required", entity: "EventAssignment", entityId: assignmentId, payload: { eventId: id, required: b.required } });
  return NextResponse.json(r);
});
