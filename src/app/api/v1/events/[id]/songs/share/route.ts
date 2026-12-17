import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireEventUser } from "@/lib/committee";
import { requirePermission } from "@/lib/rbac";
import { shareBody, shareInfo, shareSetlist } from "@/lib/setlist";
import { audit } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string }> };

/** Isi dialog "Bagikan": jumlah orang per kelompok penerima dan keadaan daftar. */
export const GET = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireEventUser(req, (await params).id);
  requirePermission(u, "calendar.read");
  return NextResponse.json(await shareInfo(u, (await params).id));
});

/** Bagikan daftar ke pelayan acara, dengan pilihan penerima notifikasi (atau tanpa notifikasi). */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireEventUser(req, (await params).id);
  requirePermission(u, "calendar.read");
  const { id } = await params;
  const { audience } = shareBody.parse(await req.json());
  const r = await shareSetlist(u, id, audience);
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "event.songs.share", entity: "Event", entityId: id, payload: { audience, first: r.first, ...(r.result ?? {}) } });
  return NextResponse.json(r);
});
