import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireEventUser } from "@/lib/committee";
import { requirePermission } from "@/lib/rbac";
import { createExtraTeam, extraTeamBody } from "@/lib/extraTeams";
import { audit } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string }> };

/** Tim khusus acara ini (nama dan posisi bebas, tidak masuk master). */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireEventUser(req, (await params).id);
  requirePermission(u, "event.write");
  const { id } = await params;
  const b = extraTeamBody.parse(await req.json());
  const r = await createExtraTeam(u, id, b);
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "event.extraTeam.add", entity: "Event", entityId: id, payload: { name: b.name, positions: b.positions.map((p) => `${p.name} x${p.count}`) } });
  return NextResponse.json(r, { status: 201 });
});
