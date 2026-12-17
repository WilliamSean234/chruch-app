import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireEventUser } from "@/lib/committee";
import { requirePermission } from "@/lib/rbac";
import { getSetlist, saveSetlist, setlistBody } from "@/lib/setlist";
import { audit } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string }> };

/** Daftar lagu ibadah untuk pembaca yang berhak (pelayan acara, PIC, Penjadwal). `songs: null` = tidak ada yang boleh dilihat. */
export const GET = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireEventUser(req, (await params).id);
  requirePermission(u, "calendar.read");
  const proposal = new URL(req.url).searchParams.get("mode") === "proposal";
  return NextResponse.json({ songs: await getSetlist(u, (await params).id, { proposal }) });
});

/** Simpan seluruh daftar lagu (PIC acara atau Penjadwal); `?mode=proposal` atau Liturgos/WL = simpan sebagai usulan. */
export const PUT = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireEventUser(req, (await params).id);
  requirePermission(u, "calendar.read");
  const { id } = await params;
  const body = setlistBody.parse(await req.json());
  const proposal = new URL(req.url).searchParams.get("mode") === "proposal";
  const r = await saveSetlist(u, id, body, { proposal });
  if (r.changed) await audit({ tenantId: u.tenantId, userId: u.userId, action: r.view?.mode === "PROPOSAL" ? "event.songs.propose" : "event.songs.save", entity: "Event", entityId: id, payload: r.changed });
  return NextResponse.json({ songs: r.view, changed: !!r.changed });
});
