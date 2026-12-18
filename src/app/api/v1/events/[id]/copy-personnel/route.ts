import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireEventUser } from "@/lib/committee";
import { requirePermission } from "@/lib/rbac";
import { copyBody, copyPersonnel } from "@/lib/assignments";
import { audit } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string }> };

/** Isi kursi kosong di acara ini dengan personel dari acara lain (mis. Ibadah Minggu 1 ke Minggu 2). */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const u = await requireEventUser(req, id);
  requirePermission(u, "assignment.write");
  const body = copyBody.parse(await req.json());
  const r = await copyPersonnel(u, id, body.sourceEventId);
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "assignment.copy", entity: "Event", entityId: id, payload: { sourceEventId: body.sourceEventId, filled: r.filled, sessions: r.rehearsals.added, skipped: r.skipped.length } });
  return NextResponse.json(r);
});
