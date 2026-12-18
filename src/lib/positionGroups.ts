import type { Prisma } from "@prisma/client";
import { audit } from "./audit";

type Db = Prisma.TransactionClient;

/**
 * Posisi gereja ↔ kelompok rapat. Kelompok boleh dihubungkan ke satu atau lebih posisi gereja (MeetingGroup.autoPositionIds,
 * yang pertama = posisi utamanya). Hubungannya dua arah dan selalu sama:
 * - orang yang mendapat posisi itu otomatis masuk kelompok, dan yang posisinya dilepas otomatis keluar;
 * - orang yang dimasukkan ke kelompok mendapat posisinya, dan yang dikeluarkan dari kelompok kehilangan posisinya.
 * Yang bereaksi hanya PERUBAHAN posisi (sebelum dan sesudah), jadi anggota lama yang dimasukkan manual tidak dikeluarkan
 * sendiri saat hubungan baru disimpan; saat disimpan hanya pemegang posisi yang ditambahkan ke kelompok.
 */

const BASE_POSITION = /^jemaat$/i; // posisi dasar, bukan jabatan

async function linkedGroups(db: Db, tenantId: string, groupId?: string) {
  return db.meetingGroup.findMany({
    where: { tenantId, deletedAt: null, ...(groupId ? { id: groupId } : {}), NOT: { autoPositionIds: { isEmpty: true } } },
    select: { id: true, name: true, autoPositionIds: true },
  });
}

async function join(db: Db, tenantId: string, g: { id: string; name: string }, personId: string, userId: string | null | undefined, why: string) {
  const m = await db.groupMember.findUnique({ where: { groupId_personId: { groupId: g.id, personId } }, select: { id: true, leftAt: true } });
  if (m && !m.leftAt) return false;
  if (m) {
    await db.groupMember.update({ where: { id: m.id }, data: { leftAt: null, joinedAt: new Date() } });
    await db.groupMemberPosition.deleteMany({ where: { memberId: m.id } }); // masuk lagi = tanpa jabatan lamanya
  } else {
    await db.groupMember.create({ data: { groupId: g.id, personId } });
  }
  await audit({ tenantId, userId: userId ?? null, action: "group.member.add", entity: "MeetingGroup", entityId: g.id, reason: why, payload: { personId, group: g.name, auto: "POSISI" } }, db);
  return true;
}

async function leave(db: Db, tenantId: string, g: { id: string; name: string }, personId: string, userId: string | null | undefined, why: string) {
  const m = await db.groupMember.findFirst({ where: { groupId: g.id, personId, leftAt: null }, select: { id: true } });
  if (!m) return false;
  await db.groupMember.update({ where: { id: m.id }, data: { leftAt: new Date() } });
  await db.groupMemberPosition.deleteMany({ where: { memberId: m.id } });
  await db.meetingParticipant.deleteMany({
    where: { personId, status: { not: "PRESENT" }, event: { groupId: g.id, kind: "RAPAT", deletedAt: null, status: { not: "CANCELLED" }, endsAt: { gt: new Date() } } },
  });
  await audit({ tenantId, userId: userId ?? null, action: "group.member.remove", entity: "MeetingGroup", entityId: g.id, reason: why, payload: { personId, group: g.name, auto: "POSISI" } }, db);
  return true;
}

/** Posisi seseorang berubah (sebelum → sesudah): masukkan ke kelompok yang baru terhubung dengan posisinya, keluarkan dari yang tidak lagi. */
export async function syncGroupsForPositionChange(db: Db, tenantId: string, personId: string, beforeIds: string[], afterIds: string[], userId?: string | null) {
  const before = new Set(beforeIds), after = new Set(afterIds);
  for (const g of await linkedGroups(db, tenantId)) {
    const had = g.autoPositionIds.some((x) => before.has(x));
    const has = g.autoPositionIds.some((x) => after.has(x));
    if (!had && has) await join(db, tenantId, g, personId, userId, "Otomatis: mendapat posisi kelompok");
    else if (had && !has) await leave(db, tenantId, g, personId, userId, "Otomatis: posisi kelompok dilepas");
  }
}

/** Semua pemegang posisi terhubung dimasukkan ke kelompok (hanya menambah). Dipanggil saat hubungan kelompok-posisi disimpan. */
export async function joinHolders(db: Db, tenantId: string, groupId: string, userId?: string | null) {
  const [g] = await linkedGroups(db, tenantId, groupId);
  if (!g) return 0;
  const people = await db.person.findMany({
    where: { tenantId, deletedAt: null, OR: [{ positionId: { in: g.autoPositionIds } }, { extraPositions: { some: { positionId: { in: g.autoPositionIds } } } }] },
    select: { id: true },
  });
  let n = 0;
  for (const p of people) if (await join(db, tenantId, g, p.id, userId, "Otomatis: memegang posisi kelompok")) n++;
  return n;
}

/** Posisi-posisi seseorang (utama + tambahan), utama di depan. */
async function positionsOf(db: Db, personId: string) {
  const p = await db.person.findUnique({ where: { id: personId }, select: { positionId: true, extraPositions: { select: { positionId: true } } } });
  return p ? [p.positionId, ...p.extraPositions.map((x) => x.positionId)] : [];
}

/** Orang dikeluarkan dari kelompok: posisi yang terhubung dengan kelompok itu dilepas. Posisi utama diganti posisi tambahan yang tersisa, atau Jemaat. */
export async function releaseAutoPositions(db: Db, tenantId: string, groupId: string, personId: string, userId?: string | null) {
  const [g] = await linkedGroups(db, tenantId, groupId);
  if (!g) return;
  const before = await positionsOf(db, personId);
  const linked = new Set(g.autoPositionIds);
  if (!before.some((x) => linked.has(x))) return;
  const keep = before.filter((x) => !linked.has(x));
  let main: string | undefined = keep[0];
  if (!main) {
    const base = await db.personPosition.findMany({ where: { tenantId, deletedAt: null }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } });
    main = (base.find((x) => BASE_POSITION.test(x.name.trim())) ?? base.find((x) => !linked.has(x.id)))?.id;
    if (!main) return; // tidak ada posisi pengganti: dibiarkan
    keep.push(main);
  }
  await db.personExtraPosition.deleteMany({ where: { personId } });
  await db.person.update({ where: { id: personId }, data: { positionId: main, extraPositions: { create: keep.slice(1).map((positionId) => ({ positionId })) } } });
  await audit({ tenantId, userId: userId ?? null, action: "person.positions", entity: "Person", entityId: personId, reason: `Otomatis: dikeluarkan dari kelompok ${g.name}`, payload: { from: before, to: keep } }, db);
  await syncGroupsForPositionChange(db, tenantId, personId, before, keep, userId); // posisi yang sama bisa terhubung ke kelompok lain
}

/** Orang dimasukkan manual ke kelompok: ia mendapat posisi utama kelompok (atau yang dipilih) bila belum memegang satu pun. */
export async function grantAutoPosition(db: Db, tenantId: string, groupId: string, personId: string, chosenId?: string | null, userId?: string | null) {
  const [g] = await linkedGroups(db, tenantId, groupId);
  if (!g) return;
  const before = await positionsOf(db, personId);
  if (before.some((x) => g.autoPositionIds.includes(x))) return;
  const grant = chosenId && g.autoPositionIds.includes(chosenId) ? chosenId : g.autoPositionIds[0]!;
  const cur = await db.personPosition.findFirst({ where: { id: before[0] }, select: { name: true } });
  const after = !cur || BASE_POSITION.test(cur.name.trim()) ? [grant, ...before.slice(1)] : [...before, grant]; // dari Jemaat jadi posisi itu; selain itu jadi posisi tambahan
  await db.personExtraPosition.deleteMany({ where: { personId } });
  await db.person.update({ where: { id: personId }, data: { positionId: after[0]!, extraPositions: { create: after.slice(1).map((positionId) => ({ positionId })) } } });
  await audit({ tenantId, userId: userId ?? null, action: "person.positions", entity: "Person", entityId: personId, reason: `Otomatis: dimasukkan ke kelompok ${g.name}`, payload: { from: before, to: after } }, db);
  await syncGroupsForPositionChange(db, tenantId, personId, before, after, userId); // kelompok lain yang terhubung ke posisi ini
}
