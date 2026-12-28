import { audit } from "./audit";
import { adminTeamsOfGroup, ensureTeamAdminPositions } from "./groupTeamAdmin";
import { prisma } from "./prisma";
import { ADMIN_TEAMS, adminKindsOfRole, isAdminTeam, type AdminTeam } from "./teamAdmin";

/**
 * Memindahkan role Admin Tim lama ke jabatan Admin Tim di Kelompok, lalu mencabut rolenya. Aman diulang.
 * Akun dipindah hanya bila semua timnya punya jabatan pengganti (Usher, PAW, EBM), kelompok dan jabatannya ada, dan ia belum keluar dari kelompok itu;
 * selain itu rolenya tetap, supaya haknya tidak hilang. Akun tanpa data orang juga tetap.
 */
export async function retireAdminTimRole(tenantId: string): Promise<{ retired: number; kept: number }> {
  const groups = await prisma.meetingGroup.findMany({ where: { tenantId, deletedAt: null }, select: { id: true, name: true } });
  const groupOfKind = new Map<AdminTeam, string>();
  for (const g of groups) for (const k of adminTeamsOfGroup(g.name)) if (!groupOfKind.has(k)) groupOfKind.set(k, g.id);

  const users = await prisma.user.findMany({
    where: { tenantId, deletedAt: null, personId: { not: null }, roles: { some: { role: { code: "ADMIN_TIM" } } } },
    select: { id: true, personId: true, roles: { where: { role: { code: "ADMIN_TIM" } }, select: { id: true, teamType: { select: { name: true } } } } },
  });
  if (!users.length) return { retired: 0, kept: 0 };

  for (const g of groups.filter((x) => adminTeamsOfGroup(x.name).length)) await prisma.$transaction((tx) => ensureTeamAdminPositions(tx, tenantId, g)); // jabatan harus ada lebih dulu
  const positions = await prisma.groupPosition.findMany({
    where: { groupId: { in: [...new Set(groupOfKind.values())] }, deletedAt: null, adminTeam: { in: [...ADMIN_TEAMS] } },
    select: { id: true, groupId: true, adminTeam: true },
  });
  const positionOfKind = new Map<AdminTeam, { id: string; groupId: string }>();
  for (const p of positions) if (isAdminTeam(p.adminTeam) && groupOfKind.get(p.adminTeam) === p.groupId) positionOfKind.set(p.adminTeam, { id: p.id, groupId: p.groupId });

  let retired = 0;
  let kept = 0;
  for (const u of users) {
    const { kinds, complete } = adminKindsOfRole(u.roles.map((r) => ({ teamName: r.teamType?.name ?? null })));
    const targets = kinds.map((k) => positionOfKind.get(k));
    if (!complete || !kinds.length || targets.some((t) => !t)) { kept++; continue; }
    const members = await prisma.groupMember.findMany({ where: { personId: u.personId!, groupId: { in: targets.map((t) => t!.groupId) } }, select: { groupId: true, leftAt: true } });
    if (members.some((m) => m.leftAt)) { kept++; continue; } // sudah keluar dari kelompoknya: tidak dimasukkan lagi otomatis
    await prisma.$transaction(async (tx) => {
      for (const t of targets) {
        let member = await tx.groupMember.findFirst({ where: { groupId: t!.groupId, personId: u.personId! }, select: { id: true } });
        if (!member) member = await tx.groupMember.create({ data: { groupId: t!.groupId, personId: u.personId! }, select: { id: true } });
        await tx.groupMemberPosition.createMany({ data: [{ memberId: member.id, positionId: t!.id }], skipDuplicates: true });
      }
      await tx.userRole.deleteMany({ where: { id: { in: u.roles.map((r) => r.id) } } });
      await audit({ tenantId, userId: null, action: "user.role.retire", entity: "User", entityId: u.id, reason: "Otomatis: diganti jabatan Admin Tim di kelompok", payload: { role: "ADMIN_TIM", jabatan: kinds.join(",") } }, tx);
    });
    retired++;
  }
  return { retired, kept };
}
