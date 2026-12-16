import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { requirePermission } from "@/lib/rbac";
import { importFromEvents } from "@/lib/songLibrary";
import { audit } from "@/lib/audit";

/** Isi awal perpustakaan dari lagu yang sudah ada di daftar acara (Penjadwal). Aman diulang. */
export const POST = handle(async (req: Request) => {
  const u = await requireUser(req);
  requirePermission(u, "calendar.read");
  const r = await importFromEvents(u);
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "library.import", entity: "LibrarySong", entityId: "perpustakaan", payload: r });
  return NextResponse.json(r);
});
