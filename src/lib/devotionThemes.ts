import { prisma } from "./prisma";
import { audit } from "./audit";
import { badRequest, notFound } from "./errors";
import { can, requirePermission, type AuthUser } from "./rbac";
import type { ThemeBody } from "./devotionThemeRules";

/**
 * Tema renungan: satu tema memuat banyak renungan (mis. tema bulan ini) dan punya warna sendiri. Tema itu opsional per renungan.
 * Yang membuat, mengubah, dan menghapus: pemegang izin devotion.write. Semua pengguna melihat tema yang sudah dipakai renungan yang tayang.
 */
export { THEME_LIMITS, themeBody, type ThemeBody } from "./devotionThemeRules";

export type ThemeDto = { id: string; name: string; description: string; color: string; total: number; live: number };
export type ThemeRef = { id: string; name: string; color: string };

const dup = (name: string) => badRequest(`Tema "${name}" sudah ada.`);

/** Tema untuk penulis: semua, dengan jumlah renungannya. Untuk pembaca: hanya yang sudah punya renungan tayang. */
export async function listThemes(u: AuthUser, now = new Date()): Promise<ThemeDto[]> {
  const writer = can(u, "devotion.write");
  const rows = await prisma.devotionTheme.findMany({
    where: { tenantId: u.tenantId }, orderBy: { createdAt: "desc" },
    select: { id: true, name: true, description: true, color: true, devotions: { where: { deletedAt: null }, select: { status: true, publishAt: true } } },
  });
  return rows
    .map((t) => ({
      id: t.id, name: t.name, description: t.description, color: t.color,
      total: t.devotions.length,
      live: t.devotions.filter((d) => d.status === "SCHEDULED" && d.publishAt && d.publishAt.getTime() <= now.getTime()).length,
    }))
    .filter((t) => writer || t.live > 0);
}

async function nameTaken(tenantId: string, name: string, exceptId?: string) {
  const all = await prisma.devotionTheme.findMany({ where: { tenantId, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { name: true } });
  return all.some((t) => t.name.toLowerCase() === name.toLowerCase());
}

export async function createTheme(u: AuthUser, b: ThemeBody) {
  requirePermission(u, "devotion.write");
  if (await nameTaken(u.tenantId, b.name)) throw dup(b.name);
  const t = await prisma.devotionTheme.create({ data: { tenantId: u.tenantId, name: b.name, description: b.description, color: b.color } });
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "devotion.theme.create", entity: "DevotionTheme", entityId: t.id, payload: { name: t.name, color: t.color } });
  return { id: t.id, name: t.name, description: t.description, color: t.color, total: 0, live: 0 } satisfies ThemeDto;
}

export async function updateTheme(u: AuthUser, id: string, b: ThemeBody) {
  requirePermission(u, "devotion.write");
  const cur = await prisma.devotionTheme.findFirst({ where: { id, tenantId: u.tenantId } });
  if (!cur) throw notFound("Tema");
  if (await nameTaken(u.tenantId, b.name, id)) throw dup(b.name);
  const t = await prisma.devotionTheme.update({ where: { id }, data: { name: b.name, description: b.description, color: b.color } });
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "devotion.theme.update", entity: "DevotionTheme", entityId: id, payload: { name: t.name, dulu: cur.name, color: t.color } });
  return { id: t.id, name: t.name, description: t.description, color: t.color };
}

/** Hapus tema. Renungan di dalamnya tidak ikut terhapus; mereka menjadi renungan biasa tanpa tema. */
export async function deleteTheme(u: AuthUser, id: string) {
  requirePermission(u, "devotion.write");
  const cur = await prisma.devotionTheme.findFirst({ where: { id, tenantId: u.tenantId }, select: { id: true, name: true } });
  if (!cur) throw notFound("Tema");
  const n = await prisma.devotion.count({ where: { themeId: id, deletedAt: null } });
  await prisma.devotionTheme.delete({ where: { id } }); // themeId di renungan menjadi null (ON DELETE SET NULL)
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "devotion.theme.delete", entity: "DevotionTheme", entityId: id, payload: { name: cur.name, renungan: n } });
  return { ok: true, released: n };
}

/** Pastikan tema ada di gereja ini; kembalikan id-nya (atau null bila tanpa tema). */
export async function resolveTheme(tenantId: string, themeId: string | null | undefined): Promise<string | null> {
  if (!themeId) return null;
  const t = await prisma.devotionTheme.findFirst({ where: { id: themeId, tenantId }, select: { id: true } });
  if (!t) throw badRequest("Tema tidak ditemukan.");
  return t.id;
}
