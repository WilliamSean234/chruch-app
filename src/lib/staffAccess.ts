import { prisma } from "./prisma";
import { can, isSuperadmin, type AuthUser } from "./rbac";
import { editableEbmTeamIds, isEbmFixedTeam } from "./ebmAccess";
import type { StaffGroup } from "./staffPublish";

/** Orang-orang di daftar ini yang punya akun aktif (hanya mereka yang bisa ditanya bersedia atau tidak). */
export async function peopleWithAccount(tenantId: string, personIds: string[]): Promise<Set<string>> {
  const ids = [...new Set(personIds)];
  if (!ids.length) return new Set();
  const rows = await prisma.user.findMany({ where: { tenantId, personId: { in: ids }, deletedAt: null, isActive: true }, select: { personId: true } });
  return new Set(rows.map((r) => r.personId!).filter(Boolean));
}

/** Boleh menerbitkan atau menarik petugas kelompok ini? TKI: pengatur acara (izin event.publish, termasuk panitia acara khusus). EBM: Admin Tim Petugas EBM dan Superadmin. */
export async function canManageStaff(u: AuthUser, group: StaffGroup): Promise<boolean> {
  if (isSuperadmin(u)) return true;
  if (group === "TKI") return can(u, "event.publish");
  const ed = await editableEbmTeamIds(u);
  if (ed.all) return true;
  if (!ed.ids.length) return false;
  const teams = await prisma.teamType.findMany({ where: { id: { in: ed.ids }, tenantId: u.tenantId, deletedAt: null }, select: { name: true, eventId: true } });
  return teams.some((t) => isEbmFixedTeam(t));
}

/** Kelompok petugas yang boleh diterbitkan akun ini pada acara ini. */
export async function manageableGroups(u: AuthUser): Promise<StaffGroup[]> {
  const out: StaffGroup[] = [];
  if (await canManageStaff(u, "TKI")) out.push("TKI");
  if (await canManageStaff(u, "EBM")) out.push("EBM");
  return out;
}
