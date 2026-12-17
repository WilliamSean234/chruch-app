import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireEventUser } from "@/lib/committee";
import { requirePermission } from "@/lib/rbac";
import { publishBody, publishEvent } from "@/lib/eventStatus";
import { audit } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string }> };

export const POST = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireEventUser(req, (await params).id);
  requirePermission(u, "event.publish");
  const { id } = await params;
  const body = publishBody.parse(await req.json().catch(() => ({})));
  const r = await publishEvent(u, id, body);
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "event.publish", entity: "Event", entityId: id, payload: { alsoPair: body.alsoPair === true, syncPair: body.syncPair === true, pairPublished: r.pairPublished } });
  return NextResponse.json(r);
});
