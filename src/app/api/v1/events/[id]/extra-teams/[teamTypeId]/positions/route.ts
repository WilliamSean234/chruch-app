import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireEventUser } from "@/lib/committee";
import { requirePermission } from "@/lib/rbac";
import { addExtraPosition, extraPositionBody } from "@/lib/extraTeams";
import { audit } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string; teamTypeId: string }> };

export const POST = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireEventUser(req, (await params).id);
  requirePermission(u, "event.write");
  const { id, teamTypeId } = await params;
  const b = extraPositionBody.parse(await req.json());
  const r = await addExtraPosition(u, id, teamTypeId, b);
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "event.extraTeam.position", entity: "Event", entityId: id, payload: { teamTypeId, name: b.name, count: b.count } });
  return NextResponse.json(r, { status: 201 });
});
