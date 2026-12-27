import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireEventUser } from "@/lib/committee";
import { requirePermission } from "@/lib/rbac";
import { addSeats, seatBody } from "@/lib/events";
import { audit } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string }> };

export const POST = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireEventUser(req, (await params).id);
  requirePermission(u, "calendar.read"); // hak sebenarnya diperiksa di addSeats/removeSeat: Penjadwal, atau Admin Tim Petugas EBM untuk tim EBM
  const { id } = await params;
  const body = seatBody.parse(await req.json());
  const e = await addSeats(u, id, body);
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "event.seat.add", entity: "Event", entityId: id, payload: body });
  return NextResponse.json(e, { status: 201 });
});
