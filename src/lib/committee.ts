import { prisma } from "./prisma";
import { requireUser } from "./session";
import type { AuthUser } from "./rbac";
import { can } from "./rbac";

/**
 * Tim panitia (acara khusus): orang yang bertugas di kursi tim panitia pada sebuah acara otomatis menjadi penjadwal khusus acara itu.
 * Ia bisa melakukan semua yang dilakukan Penjadwal di acara tersebut, kecuali tab EBM (yang tetap diatur orang EBM) dan acara lain.
 * Hanya tim tetap bertanda `isCommittee`; tim tambahan khusus acara tidak memberi akses.
 */
export const COMMITTEE_PERMISSIONS = ["event.write", "assignment.write", "rehearsal.write", "event.publish", "attendance.write", "calendar.read", "schedule.read-own"];

const committeeSeat = (u: AuthUser) => ({
  tenantId: u.tenantId, personId: u.personId!,
  event: { deletedAt: null },
  ministry: { deletedAt: null, teamType: { isCommittee: true, deletedAt: null, eventId: null } },
});

/** Acara-acara yang akun ini jadi panitianya (sudah terbit atau masih draf, tidak termasuk acara yang dihapus). */
export async function committeeEventIds(u: AuthUser): Promise<string[]> {
  if (!u.personId) return [];
  const rows = await prisma.eventAssignment.findMany({ where: committeeSeat(u), select: { eventId: true }, distinct: ["eventId"] });
  return rows.map((r) => r.eventId);
}

export async function isCommitteeOf(u: AuthUser, eventId: string): Promise<boolean> {
  if (!u.personId) return false;
  return !!(await prisma.eventAssignment.findFirst({ where: { ...committeeSeat(u), eventId }, select: { id: true } }));
}

/** Pengguna yang sama, tetapi untuk acara ini diberi izin Penjadwal bila ia panitianya. Hanya berlaku untuk satu acara; jangan dipakai di luar acara itu. */
export async function asCommittee(u: AuthUser, eventId: string): Promise<AuthUser> {
  if (can(u, "event.write") && can(u, "assignment.write")) return u; // sudah Penjadwal atau Superadmin
  if (!(await isCommitteeOf(u, eventId))) return u;
  return {
    ...u,
    permissions: [...new Set([...u.permissions, ...COMMITTEE_PERMISSIONS])],
    roles: [...u.roles, { code: "PENJADWAL", isSuperadmin: false, teamTypeId: null }],
  };
}

/** Pengganti `requireUser` untuk rute di bawah /events/[id]: panitia acara itu diperlakukan sebagai penjadwal acara ini saja. */
export async function requireEventUser(req: Request | undefined, eventId: string): Promise<AuthUser> {
  return asCommittee(await requireUser(req), eventId);
}
