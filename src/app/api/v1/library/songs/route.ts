import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { requirePermission } from "@/lib/rbac";
import { createLibrarySong, librarySongBody, listLibrary } from "@/lib/songLibrary";
import { audit } from "@/lib/audit";

/** Seluruh perpustakaan lagu (PIC dan Penjadwal). */
export const GET = handle(async (req: Request) => {
  const u = await requireUser(req);
  requirePermission(u, "calendar.read");
  return NextResponse.json(await listLibrary(u));
});

/** Tambah lagu (Penjadwal). 409 dengan `details.matches` bila ada judul yang sama atau mirip. */
export const POST = handle(async (req: Request) => {
  const u = await requireUser(req);
  requirePermission(u, "calendar.read");
  const body = librarySongBody.parse(await req.json());
  const id = await createLibrarySong(u, body);
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "library.song.create", entity: "LibrarySong", entityId: id, payload: { title: body.title, chords: body.chords.length } });
  return NextResponse.json({ id }, { status: 201 });
});
