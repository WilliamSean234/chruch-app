import { forbidden } from "./errors";
import { prisma } from "./prisma";
import { can, isSuperadmin, requirePermission, requireTeamAccess, teamScope, type AuthUser } from "./rbac";
import { teamKind } from "./seatRules";

/** Tim EBM tetap (bukan tim khusus acara). */
export const isEbmFixedTeam = (t: { name: string; eventId?: string | null }): boolean => !t.eventId && teamKind(t.name) === "EBM";

/** Id tim EBM tempat orang ini punya pelayanan (anggota EBM). Kosong bila bukan orang EBM atau akunnya belum terhubung ke data orang. */
export async function ebmMemberTeamIds(u: AuthUser): Promise<string[]> {
  if (!u.personId) return [];
  const teams = await prisma.teamType.findMany({ where: { tenantId: u.tenantId, deletedAt: null, eventId: null }, select: { id: true, name: true } });
  const ids = teams.filter((t) => teamKind(t.name) === "EBM").map((t) => t.id);
  if (!ids.length) return [];
  const mine = await prisma.personMinistry.findMany({ where: { personId: u.personId, ministry: { deletedAt: null, teamTypeId: { in: ids } }, person: { deletedAt: null } }, select: { ministry: { select: { teamTypeId: true } } } });
  return [...new Set(mine.map((m) => m.ministry.teamTypeId))];
}

/** Tim EBM yang terkait akun ini: tempat ia punya pelayanan, atau yang ia jadi Admin Tim-nya. */
export async function ebmRelatedTeamIds(u: AuthUser): Promise<string[]> {
  const member = await ebmMemberTeamIds(u);
  const adminOf = u.roles.flatMap((r) => (r.code === "ADMIN_TIM" && r.teamTypeId ? [r.teamTypeId] : []));
  if (!adminOf.length) return member;
  const teams = await prisma.teamType.findMany({ where: { tenantId: u.tenantId, deletedAt: null, eventId: null, id: { in: adminOf } }, select: { id: true, name: true } });
  return [...new Set([...member, ...teams.filter((t) => teamKind(t.name) === "EBM").map((t) => t.id)])];
}

/**
 * Tim EBM yang boleh diatur akun ini di acara: Superadmin, Admin Tim semua tim, dan pemegang jabatan "Admin Tim Petugas EBM" di kelompok EBM
 * (jabatan itu menjadi role Admin Tim untuk tim EBM saat login, lihat liveUser). Anggota EBM biasa dan Penjadwal hanya melihat.
 */
export async function editableEbmTeamIds(u: AuthUser): Promise<{ all: boolean; ids: string[] }> {
  if (isSuperadmin(u) || u.roles.some((r) => r.code === "ADMIN_TIM" && r.teamTypeId === null)) return { all: true, ids: [] };
  return { all: false, ids: [...new Set(u.roles.flatMap((r) => (r.code === "ADMIN_TIM" && r.teamTypeId ? [r.teamTypeId] : [])))] };
}

export async function requireEbmEdit(u: AuthUser, team: { id: string; name: string; eventId?: string | null }): Promise<void> {
  if (!isEbmFixedTeam(team)) return;
  const e = await editableEbmTeamIds(u);
  if (!e.all && !e.ids.includes(team.id)) throw forbidden("Petugas EBM hanya diatur oleh Admin Tim Petugas EBM. Anda hanya bisa melihatnya.");
}

/**
 * Izin mengubah kursi di satu tim: tim EBM oleh Admin Tim Petugas EBM (tanpa perlu izin lain), tim lain oleh yang berizin `perm` dan bertanggung jawab atas timnya.
 */
export async function requireSeatTeam(u: AuthUser, team: { id: string; name: string; eventId?: string | null }, perm: string): Promise<void> {
  if (isEbmFixedTeam(team)) return requireEbmEdit(u, team);
  requirePermission(u, perm);
  requireTeamAccess(u, team.id);
}

/**
 * Sesi latihan (membuat, mengubah, menghapus): berizin latihan dan tidak hanya mengurus tim EBM. Tim EBM tidak membuat sesi latihan, mereka hanya melihat.
 */
export async function canManageRehearsals(u: AuthUser): Promise<boolean> {
  if (!can(u, "rehearsal.write")) return false;
  const scope = teamScope(u);
  if (scope === null) return true;
  const teams = await prisma.teamType.findMany({ where: { id: { in: scope }, tenantId: u.tenantId, deletedAt: null }, select: { id: true, name: true, eventId: true } });
  return teams.some((t) => !isEbmFixedTeam(t));
}

export async function requireRehearsalManage(u: AuthUser): Promise<void> {
  requirePermission(u, "rehearsal.write");
  if (!(await canManageRehearsals(u))) throw forbidden("Sesi latihan diatur Penjadwal dan Admin Tim selain EBM. Tim EBM hanya bisa melihat.");
}
