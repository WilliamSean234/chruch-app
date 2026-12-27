import { prisma } from "./prisma";
import { requireUser } from "./session";
import type { AuthUser } from "./rbac";
import { can, isSuperadmin } from "./rbac";
import { ADMIN_TIM_POSITION } from "./groupRules";

/**
 * Tim panitia (acara khusus): orang yang bertugas di kursi tim panitia pada sebuah acara otomatis menjadi penjadwal khusus acara itu.
 * Ia bisa melakukan semua yang dilakukan Penjadwal di acara tersebut, kecuali tab EBM (yang tetap diatur Admin Tim Petugas EBM) dan acara lain.
 * Hanya tim tetap bertanda `isCommittee`; tim tambahan khusus acara tidak memberi akses.
 */
export const COMMITTEE_PERMISSIONS = ["event.write", "assignment.write", "rehearsal.write", "event.publish", "attendance.write", "calendar.read", "schedule.read-own"];

const committeeSeat = (u: AuthUser) => ({
  tenantId: u.tenantId, personId: u.personId!,
  event: { deletedAt: null },
  ministry: { deletedAt: null, teamType: { isCommittee: true, deletedAt: null, eventId: null } },
});

/** Izin tulis yang dicabut dari Penjadwal pada acara yang diurus kelompok lain (Penjadwal hanya melihat). */
const WRITE_PERMISSIONS = ["event.write", "assignment.write", "rehearsal.write", "event.publish", "attendance.write"];

/**
 * Kelompok yang akun ini boleh menjadwalkan acaranya: anggota aktif yang memegang jabatan berhak "menjadwalkan acara"
 * (Pengelola Kelompok selalu berhak). Anggota biasa tanpa hak itu tidak ikut. Kelompok sendiri yang menentukan siapa yang diberi hak.
 */
async function myGroupIds(u: AuthUser): Promise<string[]> {
  if (!u.personId) return [];
  const rows = await prisma.groupMember.findMany({
    where: {
      personId: u.personId, leftAt: null, group: { tenantId: u.tenantId, deletedAt: null },
      positions: { some: { position: { deletedAt: null, OR: [{ canScheduleEvents: true }, { name: ADMIN_TIM_POSITION }] } } },
    },
    select: { groupId: true },
  });
  return rows.map((r) => r.groupId);
}

/** Template yang diurus kelompok akun ini: anggotanya boleh membuat jadwal dari template itu dan mengurus semua acaranya. */
export async function ownedTemplateIds(u: AuthUser): Promise<string[]> {
  const groups = await myGroupIds(u);
  if (!groups.length) return [];
  const rows = await prisma.eventTemplate.findMany({ where: { tenantId: u.tenantId, deletedAt: null, ownerGroupId: { in: groups } }, select: { id: true } });
  return rows.map((r) => r.id);
}

/**
 * Boleh membuat jadwal dari template ini? Template tanpa kelompok pengurus: yang boleh mengatur acara (event.write).
 * Template yang diurus kelompok: anggota kelompoknya, Superadmin, dan Penjadwal hanya bila template mengizinkan.
 */
export async function canGenerateFromTemplate(u: AuthUser, templateId: string): Promise<boolean> {
  const t = await prisma.eventTemplate.findFirst({ where: { id: templateId, tenantId: u.tenantId, deletedAt: null }, select: { ownerGroupId: true, schedulerCanEdit: true } });
  if (!t) return can(u, "event.write"); // tidak ada: biar pemanggil menjawab "tidak ditemukan"
  if (!t.ownerGroupId) return can(u, "event.write");
  if (isSuperadmin(u)) return true;
  if ((await myGroupIds(u)).includes(t.ownerGroupId)) return true;
  return t.schedulerCanEdit && can(u, "event.write");
}

/** Acara dari template yang diurus kelompok akun ini (akses penuh untuk anggotanya). */
export async function ownedEventIds(u: AuthUser): Promise<string[]> {
  const groups = await myGroupIds(u);
  if (!groups.length) return [];
  const rows = await prisma.event.findMany({ where: { tenantId: u.tenantId, deletedAt: null, template: { ownerGroupId: { in: groups } } }, select: { id: true } });
  return rows.map((r) => r.id);
}

/** Pengurus acara ini lewat template: kelompok pemiliknya, dan apakah Penjadwal masih boleh mengubah. Null bila acara tidak diurus kelompok. */
async function ownerOf(eventId: string): Promise<{ groupId: string; schedulerCanEdit: boolean } | null> {
  const e = await prisma.event.findFirst({ where: { id: eventId }, select: { template: { select: { ownerGroupId: true, schedulerCanEdit: true } } } });
  const t = e?.template;
  return t?.ownerGroupId ? { groupId: t.ownerGroupId, schedulerCanEdit: t.schedulerCanEdit } : null;
}

/** Acara-acara yang akun ini urus: jadi panitia (sudah terbit atau masih draf) atau anggota kelompok pengurusnya; tidak termasuk acara yang dihapus. */
export async function committeeEventIds(u: AuthUser): Promise<string[]> {
  const seats = u.personId ? (await prisma.eventAssignment.findMany({ where: committeeSeat(u), select: { eventId: true }, distinct: ["eventId"] })).map((r) => r.eventId) : [];
  return [...new Set([...seats, ...(await ownedEventIds(u))])];
}

async function isSeatCommitteeOf(u: AuthUser, eventId: string): Promise<boolean> {
  if (!u.personId) return false;
  return !!(await prisma.eventAssignment.findFirst({ where: { ...committeeSeat(u), eventId }, select: { id: true } }));
}

export async function isCommitteeOf(u: AuthUser, eventId: string): Promise<boolean> {
  if (await isSeatCommitteeOf(u, eventId)) return true;
  const owner = await ownerOf(eventId);
  return !!owner && (await myGroupIds(u)).includes(owner.groupId);
}

const elevate = (u: AuthUser): AuthUser => ({
  ...u,
  permissions: [...new Set([...u.permissions, ...COMMITTEE_PERMISSIONS])],
  roles: [...u.roles, { code: "PENJADWAL", isSuperadmin: false, teamTypeId: null }],
});
const demote = (u: AuthUser): AuthUser => ({
  ...u,
  permissions: u.permissions.filter((p) => !WRITE_PERMISSIONS.includes(p)),
  roles: u.roles.filter((r) => r.code !== "PENJADWAL"),
});

/** Pengguna yang sama, tetapi untuk acara ini diberi izin Penjadwal bila ia panitianya. Hanya berlaku untuk satu acara; jangan dipakai di luar acara itu. */
export async function asCommittee(u: AuthUser, eventId: string): Promise<AuthUser> {
  if (isSuperadmin(u)) return u;
  // acara dari template yang diurus sebuah kelompok: anggotanya penuh, Penjadwal hanya melihat (kecuali template mengizinkan)
  const owner = await ownerOf(eventId);
  if (owner) {
    if ((await myGroupIds(u)).includes(owner.groupId) || (await isSeatCommitteeOf(u, eventId))) return elevate(u);
    if (!owner.schedulerCanEdit) return demote(u);
  }
  if (can(u, "event.write") && can(u, "assignment.write")) return u; // sudah Penjadwal
  if (!(await isCommitteeOf(u, eventId))) return u;
  return elevate(u);
}

/** Pengganti `requireUser` untuk rute di bawah /events/[id]: panitia acara itu diperlakukan sebagai penjadwal acara ini saja. */
export async function requireEventUser(req: Request | undefined, eventId: string): Promise<AuthUser> {
  return asCommittee(await requireUser(req), eventId);
}
