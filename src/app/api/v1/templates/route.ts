import { NextResponse } from "next/server";
import { handle, forbidden } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { can, isSuperadmin, requirePermission } from "@/lib/rbac";
import { ownedTemplateIds } from "@/lib/committee";
import { createTemplate, listTemplates, templateBody } from "@/lib/templates";
import { audit } from "@/lib/audit";

export const GET = handle(async (req: Request) => {
  const u = await requireUser(req);
  const owned = await ownedTemplateIds(u); // template yang diurus kelompok akun ini
  if (!can(u, "event.write") && !owned.length) throw forbidden();
  const items = await listTemplates(u.tenantId);
  // Penjadwal tidak melihat template yang diurus kelompok lain (kecuali diizinkan); anggota kelompok hanya melihat template kelompoknya
  const usable = can(u, "event.write")
    ? items.filter((t) => !t.ownerGroupId || isSuperadmin(u) || t.schedulerCanEdit || owned.includes(t.id))
    : items.filter((t) => owned.includes(t.id));
  return NextResponse.json({ items: usable });
});

/** Mengelola template untuk Superadmin dan Penjadwal (permission template.write). */
export const POST = handle(async (req: Request) => {
  const u = await requireUser(req);
  requirePermission(u, "template.write");
  const b = templateBody.parse(await req.json());
  if (!isSuperadmin(u)) { b.ownerGroupId = undefined; b.schedulerCanEdit = undefined; } // kelompok pengurus hanya diatur Superadmin
  const t = await createTemplate(u.tenantId, b);
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "template.create", entity: "EventTemplate", entityId: t.id, payload: { name: t.name } });
  return NextResponse.json(t, { status: 201 });
});
