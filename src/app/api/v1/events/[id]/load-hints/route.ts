import { NextResponse } from "next/server";
import { handle, notFound } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { canSeeDraftEvents, requirePermission } from "@/lib/rbac";
import { eventLoadHints } from "@/lib/loadHints";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Petunjuk beban (tinggi/sedang/wajar) untuk orang-orang yang sudah dijadwalkan di acara ini; untuk ikon info di editor acara. */
export const GET = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireUser(req);
  requirePermission(u, "assignment.write");
  const out = await eventLoadHints(u, (await params).id, canSeeDraftEvents(u));
  if (!out) throw notFound("Acara");
  return NextResponse.json(out);
});
