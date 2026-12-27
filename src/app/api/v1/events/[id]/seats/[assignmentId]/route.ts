import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireEventUser } from "@/lib/committee";
import { requirePermission } from "@/lib/rbac";
import { removeSeat } from "@/lib/events";
import { audit } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string; assignmentId: string }> };

export const DELETE = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireEventUser(req, (await params).id);
  requirePermission(u, "calendar.read"); // hak sebenarnya diperiksa di addSeats/removeSeat: Penjadwal, atau Admin Tim Petugas EBM untuk tim EBM
  const { id, assignmentId } = await params;
  const alsoPair = new URL(req.url).searchParams.get("alsoPair") === "1";
  const e = await removeSeat(u, id, assignmentId, alsoPair);
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "event.seat.remove", entity: "Event", entityId: id, payload: { assignmentId, alsoPair } });
  return NextResponse.json(e);
});
