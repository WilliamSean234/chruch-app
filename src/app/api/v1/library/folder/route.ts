import { NextResponse } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { requirePermission } from "@/lib/rbac";
import { setLibraryFolder } from "@/lib/songLibrary";
import { LIMIT } from "@/lib/setlistRules";
import { audit } from "@/lib/audit";

/** Simpan atau hapus tautan folder Google Drive induk semua chord (hanya Superadmin). */
export const PUT = handle(async (req: Request) => {
  const u = await requireUser(req);
  requirePermission(u, "calendar.read");
  const { folderUrl } = z.object({ folderUrl: z.string().max(LIMIT.url).nullable().optional() }).parse(await req.json());
  const saved = await setLibraryFolder(u, folderUrl);
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "library.folder", entity: "Tenant", entityId: u.tenantId, payload: { set: !!saved } });
  return NextResponse.json({ folderUrl: saved });
});
