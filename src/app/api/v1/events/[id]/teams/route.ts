import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireEventUser } from "@/lib/committee";
import { requirePermission } from "@/lib/rbac";
import { addTeam, teamBody } from "@/lib/events";
import { audit } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string }> };

export const POST = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireEventUser(req, (await params).id);
  requirePermission(u, "event.write");
  const { id } = await params;
  const { teamTypeId, alsoPair } = teamBody.parse(await req.json());
  const e = await addTeam(u, id, teamTypeId, alsoPair === true);
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "event.team.add", entity: "Event", entityId: id, payload: { teamTypeId, alsoPair: alsoPair === true } });
  return NextResponse.json(e, { status: 201 });
});
