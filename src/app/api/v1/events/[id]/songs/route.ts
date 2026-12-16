import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { requirePermission } from "@/lib/rbac";
import { getSetlist, saveSetlist, setlistBody } from "@/lib/setlist";
import { audit } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string }> };

/** Daftar lagu ibadah untuk pembaca yang berhak (pelayan acara, PIC, Penjadwal). `songs: null` = tidak ada yang boleh dilihat. */
export const GET = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireUser(req);
  requirePermission(u, "calendar.read");
  return NextResponse.json({ songs: await getSetlist(u, (await params).id) });
});

/** Simpan seluruh daftar lagu (PIC acara atau Penjadwal). */
export const PUT = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireUser(req);
  requirePermission(u, "calendar.read");
  const { id } = await params;
  const body = setlistBody.parse(await req.json());
  const r = await saveSetlist(u, id, body);
  if (r.changed) await audit({ tenantId: u.tenantId, userId: u.userId, action: "event.songs.save", entity: "Event", entityId: id, payload: r.changed });
  return NextResponse.json({ songs: r.view, changed: !!r.changed });
});
