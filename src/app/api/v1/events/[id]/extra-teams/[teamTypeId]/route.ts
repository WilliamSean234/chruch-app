import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireEventUser } from "@/lib/committee";
import { requirePermission } from "@/lib/rbac";
import { extraTeamPatch, renameExtraTeam } from "@/lib/extraTeams";
import { removeTeam } from "@/lib/events";
import { audit } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string; teamTypeId: string }> };

export const PATCH = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireEventUser(req, (await params).id);
  requirePermission(u, "event.write");
  const { id, teamTypeId } = await params;
  const b = extraTeamPatch.parse(await req.json());
  const r = await renameExtraTeam(u, id, teamTypeId, b);
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "event.extraTeam.rename", entity: "Event", entityId: id, payload: { teamTypeId, name: b.name } });
  return NextResponse.json(r);
});

/** Hapus tim khusus acara beserta posisi, kursi, dan latihan khusus timnya. */
export const DELETE = handle(async (_req: Request, { params }: Ctx) => {
  const u = await requireEventUser(_req, (await params).id);
  requirePermission(u, "event.write");
  const { id, teamTypeId } = await params;
  const r = await removeTeam(u, id, teamTypeId);
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "event.extraTeam.remove", entity: "Event", entityId: id, payload: { teamTypeId } });
  return NextResponse.json(r);
});
