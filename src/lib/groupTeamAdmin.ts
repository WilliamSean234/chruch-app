import type { Prisma } from "@prisma/client";
import { audit } from "./audit";
import { prisma } from "./prisma";
import { EBM_GROUP } from "./ebmGroup";
import { teamKind } from "./seatRules";
import { ADMIN_TEAM_POSITION_NAME, isAdminTeam, type AdminTeam } from "./teamAdmin";
import { TKI_GROUP } from "./tkiGroup";

type Db = Prisma.TransactionClient;

/** Jabatan Admin Tim yang sepatutnya ada di kelompok ini: Usher dan PAW di TKI, EBM di EBM, kosong di kelompok lain. */
export function adminTeamsOfGroup(groupName: string): AdminTeam[] {
  const n = groupName.trim();
  return TKI_GROUP.test(n) ? ["USHER", "PIMPINAN"] : EBM_GROUP.test(n) ? ["EBM"] : [];
}

/**
 * Pastikan kelompok TKI punya jabatan Admin Tim Petugas Usher dan PAW, dan kelompok EBM punya Admin Tim Petugas EBM.
 * Hanya membuat yang belum pernah ada (jabatan yang sengaja dihapus tidak dihidupkan lagi). Saat jabatan baru dibuat, pemegang role lama
 * langsung mendapat jabatannya supaya aksesnya tidak berubah: Penjadwal menjadi Admin Tim Usher dan PAW; Admin Tim sebuah tim menjadi Admin Tim tim itu.
 */
export async function ensureTeamAdminPositions(db: Db, tenantId: string, group: { id: string; name: string }) {
  const kinds = adminTeamsOfGroup(group.name);
  if (!kinds.length) return;
  const existing = await db.groupPosition.findMany({ where: { groupId: group.id, adminTeam: { in: kinds } }, select: { adminTeam: true } }); // termasuk yang terhapus
  const have = new Set(existing.map((e) => e.adminTeam));
  const missing = kinds.filter((k) => !have.has(k));
  if (!missing.length) return;

  const last = await db.groupPosition.aggregate({ where: { groupId: group.id, deletedAt: null, sortOrder: { lt: 99 } }, _max: { sortOrder: true } });
  let order = last._max.sortOrder ?? 0;
  const created = new Map<AdminTeam, string>();
  for (const k of missing) {
    const name = ADMIN_TEAM_POSITION_NAME[k];
    const same = await db.groupPosition.findFirst({ where: { groupId: group.id, name } });
    const p = same
      ? await db.groupPosition.update({ where: { id: same.id }, data: { adminTeam: k, deletedAt: null } })
      : await db.groupPosition.create({ data: { groupId: group.id, name, sortOrder: ++order, seats: null, adminTeam: k } });
    created.set(k, p.id);
  }

  const teams = await db.teamType.findMany({ where: { tenantId, deletedAt: null, eventId: null }, select: { id: true, name: true } });
  const kindOfTeam = new Map(teams.map((t) => [t.id, teamKind(t.name)]));
  const users = await db.user.findMany({
    where: { tenantId, deletedAt: null, isActive: true, personId: { not: null }, person: { deletedAt: null } },
    select: { personId: true, person: { select: { name: true } }, roles: { select: { teamTypeId: true, role: { select: { code: true } } } } },
  });
  let granted = 0;
  for (const u of users) {
    const held = new Set<AdminTeam>();
    for (const r of u.roles) {
      if (r.role.code === "PENJADWAL") { held.add("USHER"); held.add("PIMPINAN"); }
      if (r.role.code === "ADMIN_TIM") {
        if (!r.teamTypeId) kinds.forEach((k) => held.add(k)); // Admin Tim semua tim
        else {
          const tk = kindOfTeam.get(r.teamTypeId);
          if (tk === "USHER") held.add("USHER");
          else if (tk === "PIMPINAN" || tk === "PEMUSIK") held.add("PIMPINAN");
          else if (tk === "EBM") held.add("EBM");
        }
      }
    }
    const ids = [...held].flatMap((k) => (created.has(k) ? [created.get(k)!] : []));
    if (!ids.length || !u.personId) continue;
    let member = await db.groupMember.findFirst({ where: { groupId: group.id, personId: u.personId }, select: { id: true, leftAt: true } });
    if (!member) member = await db.groupMember.create({ data: { groupId: group.id, personId: u.personId }, select: { id: true, leftAt: true } });
    else if (member.leftAt) continue; // sudah keluar dari kelompok: tidak dimasukkan lagi
    await db.groupMemberPosition.createMany({ data: ids.map((positionId) => ({ memberId: member!.id, positionId })), skipDuplicates: true });
    granted++;
  }
  await audit({ tenantId, userId: null, action: "group.position.create", entity: "MeetingGroup", entityId: group.id, reason: "Otomatis: jabatan Admin Tim", payload: { positions: missing.map((k) => ADMIN_TEAM_POSITION_NAME[k]), granted } }, db);
}

/** Jenis tim yang diadmini orang ini lewat jabatan kelompok (anggota aktif, jabatan belum dihapus). */
export async function heldAdminTeams(tenantId: string, personId: string): Promise<AdminTeam[]> {
  const rows = await prisma.groupMember.findMany({
    where: { personId, leftAt: null, group: { tenantId, deletedAt: null }, positions: { some: { position: { deletedAt: null, adminTeam: { not: null } } } } },
    select: { positions: { select: { position: { select: { adminTeam: true, deletedAt: true } } } } },
  });
  const out = new Set<AdminTeam>();
  for (const m of rows) for (const mp of m.positions) if (!mp.position.deletedAt && isAdminTeam(mp.position.adminTeam)) out.add(mp.position.adminTeam);
  return [...out];
}

/** Akun aktif yang memegang jabatan Admin Tim untuk salah satu dari tim ini (anggota kelompok yang masih aktif, jabatan belum dihapus). */
export async function adminHolderUserIds(tenantId: string, kinds: AdminTeam[]): Promise<string[]> {
  if (!kinds.length) return [];
  const rows = await prisma.groupMember.findMany({
    where: { leftAt: null, group: { tenantId, deletedAt: null }, person: { deletedAt: null }, positions: { some: { position: { deletedAt: null, adminTeam: { in: kinds } } } } },
    select: { personId: true },
  });
  const personIds = [...new Set(rows.map((r) => r.personId))];
  if (!personIds.length) return [];
  const users = await prisma.user.findMany({ where: { tenantId, isActive: true, deletedAt: null, personId: { in: personIds } }, select: { id: true } });
  return users.map((x) => x.id);
}

/** Jenis Admin Tim yang mengurus jadwal TKI (Usher dan PAW): penerima kabar "untuk Penjadwal". */
export const TKI_ADMIN_KINDS: AdminTeam[] = ["USHER", "PIMPINAN"];
