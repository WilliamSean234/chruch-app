import { z } from "zod";
import { prisma } from "./prisma";
import { audit } from "./audit";
import { badRequest, forbidden } from "./errors";
import { isSuperadmin, type AuthUser } from "./rbac";
import { forgetLiveUser } from "./liveUser";
import { ACCESS_ROLES, ACCESS_TABS, ALL_ACCESS, EMPTY_ACCESS, GRANTABLE_SHEETS, canTab, cleanAccess, importSheets, mergeAccess, type Access, type AccessTab, type RoleAccess } from "./settingsAccessRules";
import type { SheetKey } from "./importer/common";

const grantable = new Set<string>(ACCESS_ROLES.map((r) => r.code));

/** Akses tab Pengaturan milik pengguna ini: Superadmin semuanya, role lain gabungan centangan Superadmin utama untuk role-nya. */
export async function settingsAccess(u: AuthUser): Promise<Access> {
  if (isSuperadmin(u)) return ALL_ACCESS;
  const codes = [...new Set(u.roles.map((r) => r.code).filter((c) => grantable.has(c)))];
  if (!codes.length) return mergeAccess([]);
  const rows = await prisma.role.findMany({ where: { tenantId: u.tenantId, code: { in: codes } }, select: { settingsAccess: true } });
  return mergeAccess(rows.map((r) => cleanAccess(r.settingsAccess)));
}

export async function requireSettingsTab(u: AuthUser, tab: AccessTab): Promise<Access> {
  const a = await settingsAccess(u);
  if (!canTab(a, tab)) throw forbidden("Anda tidak punya akses ke bagian ini. Hubungi Superadmin.");
  return a;
}

/** Sheet impor yang boleh dipakai pengguna ini (kosong = tidak boleh impor). */
export async function allowedImportSheets(u: AuthUser): Promise<SheetKey[]> {
  return importSheets(await settingsAccess(u));
}

/** Akun aktif yang boleh membuka tab ini: semua Superadmin, ditambah pemegang role yang diberi tab tersebut. */
export async function userIdsWithTab(tenantId: string, tab: AccessTab): Promise<string[]> {
  const roles = await prisma.role.findMany({ where: { tenantId, code: { in: ACCESS_ROLES.map((r) => r.code) } }, select: { id: true, settingsAccess: true } });
  const roleIds = roles.filter((r) => cleanAccess(r.settingsAccess).tabs.includes(tab)).map((r) => r.id);
  const users = await prisma.user.findMany({
    where: { tenantId, isActive: true, deletedAt: null, OR: [{ roles: { some: { role: { isSuperadmin: true } } } }, ...(roleIds.length ? [{ roles: { some: { roleId: { in: roleIds } } } }] : [])] },
    select: { id: true },
  });
  return users.map((x) => x.id);
}

export async function isOwnerUser(u: AuthUser): Promise<boolean> {
  if (!isSuperadmin(u)) return false;
  const me = await prisma.user.findFirst({ where: { id: u.userId, tenantId: u.tenantId, deletedAt: null, isActive: true }, select: { isOwner: true } });
  return !!me?.isOwner;
}

/** Centangan saat ini untuk setiap role yang bisa diberi akses (dipakai panel Akses). */
export async function listRoleAccess(tenantId: string): Promise<Record<string, RoleAccess>> {
  const rows = await prisma.role.findMany({ where: { tenantId, code: { in: ACCESS_ROLES.map((r) => r.code) } }, select: { code: true, settingsAccess: true } });
  const byCode = new Map(rows.map((r) => [r.code, cleanAccess(r.settingsAccess)]));
  return Object.fromEntries(ACCESS_ROLES.map((r) => [r.code, byCode.get(r.code) ?? EMPTY_ACCESS]));
}

export const accessBody = z.object({
  access: z.record(z.string(), z.object({ tabs: z.array(z.string()).max(10), sheets: z.array(z.string()).max(20) })),
});

/** Simpan centangan akses per role. Hanya Superadmin utama. Sheet hanya berlaku bila tab Impor data dicentang. */
export async function setRoleAccess(actor: AuthUser, b: z.infer<typeof accessBody>) {
  if (!(await isOwnerUser(actor))) throw forbidden("Hanya Superadmin utama yang boleh mengatur akses tab Pengaturan.");
  const bad = Object.keys(b.access).filter((c) => !grantable.has(c));
  if (bad.length) throw badRequest("Ada role yang tidak bisa diberi akses.");
  const tabKeys = new Set<string>(ACCESS_TABS.map((t) => t.key));
  const sheetKeys = new Set<string>(GRANTABLE_SHEETS.map(([k]) => k));
  for (const v of Object.values(b.access)) {
    if (v.tabs.some((t) => !tabKeys.has(t)) || v.sheets.some((s) => !sheetKeys.has(s))) throw badRequest("Ada tab atau sheet yang tidak dikenal.");
  }
  const roles = await prisma.role.findMany({ where: { tenantId: actor.tenantId, code: { in: Object.keys(b.access) } }, select: { id: true, code: true, settingsAccess: true } });
  const changed: { id: string; code: string; to: RoleAccess }[] = [];
  for (const r of roles) {
    const raw = b.access[r.code]!;
    const to = cleanAccess({ tabs: raw.tabs, sheets: raw.tabs.includes("impor") ? raw.sheets : [] });
    if (JSON.stringify(cleanAccess(r.settingsAccess)) !== JSON.stringify(to)) changed.push({ id: r.id, code: r.code, to });
  }
  await prisma.$transaction(changed.map((c) => prisma.role.update({ where: { id: c.id }, data: { settingsAccess: c.to } })));
  for (const c of changed) await audit({ tenantId: actor.tenantId, userId: actor.userId, action: "settings.access.update", entity: "Role", entityId: c.id, payload: { role: c.code, tabs: c.to.tabs.join(","), sheets: c.to.sheets.length } });
  // izin dibaca langsung dari database tiap permintaan, tetapi cache pengguna dibuang supaya menu ikut berubah
  const users = await prisma.userRole.findMany({ where: { roleId: { in: changed.map((c) => c.id) } }, select: { userId: true } });
  for (const x of users) forgetLiveUser(x.userId);
  return { changed: changed.map((c) => c.code) };
}
