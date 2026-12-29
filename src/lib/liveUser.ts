import { prisma } from "./prisma";
import type { AuthUser } from "./rbac";
import { LIVE_MAX, LIVE_TTL_MS, sessionRevoked, sessionTooOld } from "./sessionRules";
import { heldAdminTeams } from "./groupTeamAdmin";
import { adminTeamPermissions, teamsOfKinds } from "./teamAdmin";

type Live = Omit<AuthUser, "authAt"> & { validFrom: Date | null };
const cache = new Map<string, { until: number; live: Live | null }>();

/** Buang catatan cache satu pengguna (setelah akun, role, atau kata sandinya berubah di server ini). */
export function forgetLiveUser(userId: string) {
  cache.delete(userId);
}

async function load(userId: string, tenantId: string): Promise<Live | null> {
  const user = await prisma.user.findFirst({
    where: { id: userId, tenantId, deletedAt: null, isActive: true },
    select: {
      personId: true, mustChangePassword: true, sessionsValidFrom: true,
      roles: { select: { teamTypeId: true, role: { select: { code: true, isSuperadmin: true, permissions: { select: { permission: { select: { code: true } } } } } } } },
    },
  });
  if (!user) return null;
  const permissions = new Set<string>();
  for (const ur of user.roles) for (const rp of ur.role.permissions) permissions.add(rp.permission.code);
  const roles = user.roles.map((ur) => ({ code: ur.role.code, isSuperadmin: ur.role.isSuperadmin, teamTypeId: ur.teamTypeId }));
  // Jabatan Admin Tim di kelompok TKI/EBM memberi akses seperti role Admin Tim untuk tim itu (ditambahkan ke role yang sudah ada).
  const held = user.personId ? await heldAdminTeams(tenantId, user.personId) : [];
  if (held.length) {
    const teams = await prisma.teamType.findMany({ where: { tenantId, deletedAt: null, eventId: null }, select: { id: true, name: true } });
    for (const id of teamsOfKinds(teams, held)) if (!roles.some((r) => r.code === "ADMIN_TIM" && r.teamTypeId === id)) roles.push({ code: "ADMIN_TIM", isSuperadmin: false, teamTypeId: id });
    for (const p of adminTeamPermissions(held)) permissions.add(p);
  }
  return {
    userId, tenantId, personId: user.personId,
    roles,
    permissions: [...permissions],
    mustChangePassword: user.mustChangePassword,
    validFrom: user.sessionsValidFrom,
  };
}

/**
 * Keadaan akun SEKARANG untuk sesi/token ini. Isi token (role, izin) hanya dipakai untuk mengenali pemiliknya; izin selalu dari database,
 * jadi akun yang dinonaktifkan, dihapus, dicabut rolenya, atau sudah ganti kata sandi langsung berlaku tanpa menunggu sesinya habis.
 * Mengembalikan null bila sesi tidak boleh dipakai lagi.
 */
export async function liveUser(claims: AuthUser): Promise<AuthUser | null> {
  const now = Date.now();
  let hit = cache.get(claims.userId);
  if (!hit || hit.until < now) {
    hit = { until: now + LIVE_TTL_MS, live: await load(claims.userId, claims.tenantId) };
    if (cache.size >= LIVE_MAX) cache.clear();
    cache.set(claims.userId, hit);
  }
  const live = hit.live;
  if (!live || live.tenantId !== claims.tenantId) return null;
  if (sessionRevoked(claims.authAt, live.validFrom)) return null;
  // akun yang membuka data pribadi jemaat (Superadmin, Orang & pelayanan) masuk lagi tiap 7 hari
  const privileged = live.roles.some((r) => r.isSuperadmin) || live.permissions.includes("person.write") || live.permissions.includes("person.manage");
  if (sessionTooOld(claims.authAt, now, privileged)) return null;
  return { userId: live.userId, tenantId: live.tenantId, personId: live.personId, roles: live.roles, permissions: live.permissions, mustChangePassword: live.mustChangePassword };
}
