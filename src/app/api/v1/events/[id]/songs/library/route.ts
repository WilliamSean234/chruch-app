import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireEventUser } from "@/lib/committee";
import { requirePermission } from "@/lib/rbac";
import { checkForLibrary, syncBody, syncToLibrary } from "@/lib/songLibrary";
import { audit } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string }> };

/** Lagu acara ini yang perlu ditanyakan sebelum masuk perpustakaan: baru, sama, mirip, atau chord baru. */
export const GET = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireEventUser(req, (await params).id);
  requirePermission(u, "calendar.read");
  return NextResponse.json({ items: await checkForLibrary(u, (await params).id) });
});

/** Terapkan pilihan penyusun: lagu baru, tautkan ke lagu yang sama, dan simpan chord. */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireEventUser(req, (await params).id);
  requirePermission(u, "calendar.read");
  const { id } = await params;
  const r = await syncToLibrary(u, id, syncBody.parse(await req.json()));
  if (r.created || r.chordsAdded) await audit({ tenantId: u.tenantId, userId: u.userId, action: "library.sync", entity: "Event", entityId: id, payload: r });
  return NextResponse.json(r);
});
