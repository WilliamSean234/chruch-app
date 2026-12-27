import { audit } from "./audit";
import { adminTeamsOfGroup, ensureTeamAdminPositions } from "./groupTeamAdmin";
import { prisma } from "./prisma";
import { teamKind } from "./seatRules";
import { canRetirePenjadwal, isAdminTeam, type AdminTeam } from "./teamAdmin";

/**
 * Mencabut role Penjadwal lama dari akun yang sudah memegang jabatan Admin Tim Usher atau PAW di kelompok TKI.
 * Aman diulang. Syarat: ada kelompok TKI, dan semua tim tetap (selain EBM, Usher, Penatalayan/Pemusik, dan tim panitia) tidak ada,
 * sebab hak Penjadwal atas tim lain tidak tertampung jabatan; bila ada, tidak ada yang dicabut. Akun tanpa jabatan tetap berperan Penjadwal.
 */
export async function retirePenjadwalRole(tenantId: string): Promise<{ retired: number; skipped?: string }> {
  const groups = await prisma.meetingGroup.findMany({ where: { tenantId, deletedAt: null }, select: { id: true, name: true } });
  const tki = groups.find((g) => adminTeamsOfGroup(g.name).includes("USHER"));
  if (!tki) return { retired: 0, skipped: "kelompok TKI belum ada" };

  await prisma.$transaction((tx) => ensureTeamAdminPositions(tx, tenantId, tki)); // jabatan dan pemegangnya dari role lama harus sudah ada

  const teams = await prisma.teamType.findMany({ where: { tenantId, deletedAt: null, eventId: null, isCommittee: false }, select: { name: true } });
  const other = teams.filter((t) => teamKind(t.name) === "OTHER");
  if (other.length) return { retired: 0, skipped: `ada ${other.length} tim lain yang masih diatur lewat role Penjadwal` };

  const users = await prisma.user.findMany({
    where: { tenantId, deletedAt: null, personId: { not: null }, roles: { some: { role: { code: "PENJADWAL" } } } },
    select: { id: true, personId: true, roles: { where: { role: { code: "PENJADWAL" } }, select: { id: true } } },
  });
  let retired = 0;
  for (const u of users) {
    const m = await prisma.groupMember.findFirst({
      where: { groupId: tki.id, personId: u.personId!, leftAt: null },
      select: { positions: { select: { position: { select: { adminTeam: true, deletedAt: true } } } } },
    });
    const held: AdminTeam[] = (m?.positions ?? []).flatMap((p) => (!p.position.deletedAt && isAdminTeam(p.position.adminTeam) ? [p.position.adminTeam] : []));
    if (!canRetirePenjadwal(held)) continue;
    await prisma.$transaction(async (tx) => {
      await tx.userRole.deleteMany({ where: { id: { in: u.roles.map((r) => r.id) } } });
      await audit({ tenantId, userId: null, action: "user.role.retire", entity: "User", entityId: u.id, reason: "Otomatis: diganti jabatan Admin Tim di kelompok TKI", payload: { role: "PENJADWAL", jabatan: held.join(",") } }, tx);
    });
    retired++;
  }
  return { retired };
}
