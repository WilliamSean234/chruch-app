import { NextResponse } from "next/server";
import { forbidden, handle, notFound } from "@/lib/errors";
import { requireEventUser } from "@/lib/committee";
import { can, canSeeDraftEvents } from "@/lib/rbac";
import { ebmMemberTeamIds } from "@/lib/ebmAccess";
import { eventLoadHints } from "@/lib/loadHints";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Petunjuk beban (tinggi/sedang/wajar) untuk orang-orang yang sudah dijadwalkan di acara ini; untuk ikon info di editor acara. */
export const GET = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireEventUser(req, (await params).id);
  if (!can(u, "assignment.write") && !(await ebmMemberTeamIds(u)).length) throw forbidden(); // pengatur petugas, atau orang EBM
  const out = await eventLoadHints(u, (await params).id, canSeeDraftEvents(u));
  if (!out) throw notFound("Acara");
  return NextResponse.json(out);
});
