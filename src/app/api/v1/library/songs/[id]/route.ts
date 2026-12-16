import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { requirePermission } from "@/lib/rbac";
import { deleteLibrarySong, getLibrarySong, librarySongBody, updateLibrarySong } from "@/lib/songLibrary";
import { audit } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string }> };

/** Satu lagu beserta riwayat pemakaiannya. */
export const GET = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireUser(req);
  requirePermission(u, "calendar.read");
  return NextResponse.json(await getLibrarySong(u, (await params).id));
});

export const PUT = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireUser(req);
  requirePermission(u, "calendar.read");
  const { id } = await params;
  const body = librarySongBody.parse(await req.json());
  await updateLibrarySong(u, id, body);
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "library.song.update", entity: "LibrarySong", entityId: id, payload: { title: body.title, chords: body.chords.length } });
  return NextResponse.json({ ok: true });
});

export const DELETE = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireUser(req);
  requirePermission(u, "calendar.read");
  const { id } = await params;
  const title = await deleteLibrarySong(u, id);
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "library.song.delete", entity: "LibrarySong", entityId: id, payload: { title } });
  return NextResponse.json({ ok: true });
});
