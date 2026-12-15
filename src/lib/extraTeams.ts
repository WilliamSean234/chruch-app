import { z } from "zod";
import { prisma } from "./prisma";
import { conflict, notFound } from "./errors";
import { createSeats, getEvent, loadEditable } from "./events";
import { assignCore } from "./assignments";
import type { AuthUser } from "./rbac";

/**
 * Tim tambahan khusus SATU acara (mis. Drama, Solo Performance, Handmime, Dekor di Natal).
 * Nama tim dan posisinya diketik bebas dan tidak masuk master: tersimpan sebagai TeamType dengan `eventId` terisi dan ikut hilang bersama timnya.
 * Selebihnya memakai mesin kursi yang sama (jadwal saya, pengingat, latihan per tim, catatan latihan, beban pelayan).
 * Tiap tim punya satu kursi PIC (boleh kosong dulu); orang yang sama boleh ada di beberapa tim atau posisi, hanya diberi catatan.
 */
const text = (max: number) => z.string().trim().min(1, "Wajib diisi").max(max);

export const extraPosition = z.object({ name: text(40), count: z.number().int().min(1).max(40).default(1) });
export const extraTeamBody = z.object({
  name: text(40),
  positions: z.array(extraPosition).max(20).default([]),
  picPersonId: z.string().uuid().nullish(),
  rehearsalRequired: z.boolean().default(true), // anggota tim ini wajib ikut latihan tim (bisa diubah per kursi)
});
export const extraTeamPatch = z.object({ name: text(40) });
export const extraPositionBody = extraPosition.extend({ rehearsalRequired: z.boolean().optional() });

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

async function assertNameFree(tenantId: string, eventId: string, name: string, exceptId?: string) {
  const [master, mine] = await Promise.all([
    prisma.teamType.findMany({ where: { tenantId, deletedAt: null, eventId: null }, select: { name: true } }),
    prisma.teamType.findMany({ where: { tenantId, eventId, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { name: true } }),
  ]);
  if (master.some((t) => same(t.name, name))) throw conflict(`Nama "${name}" sudah dipakai tim tetap. Pilih nama lain, atau tambahkan tim tetapnya lewat "Tambah tim".`);
  if (mine.some((t) => same(t.name, name))) throw conflict(`Tim "${name}" sudah ada di acara ini.`);
}

async function extraTeamOf(tenantId: string, eventId: string, teamTypeId: string) {
  const t = await prisma.teamType.findFirst({ where: { id: teamTypeId, tenantId, eventId } });
  if (!t) throw notFound("Tim khusus acara");
  return t;
}

export async function createExtraTeam(u: AuthUser, eventId: string, b: z.infer<typeof extraTeamBody>) {
  const ev = await loadEditable(u.tenantId, eventId);
  await assertNameFree(u.tenantId, eventId, b.name);
  // PIC selalu ada dan pertama; posisi bernama sama digabung (jumlah dijumlahkan)
  const merged = new Map<string, { name: string; count: number }>();
  for (const p of b.positions) {
    const k = p.name.toLowerCase();
    if (k === "pic") continue;
    const cur = merged.get(k);
    merged.set(k, { name: cur?.name ?? p.name, count: Math.min(40, (cur?.count ?? 0) + p.count) });
  }
  const order = await prisma.teamType.aggregate({ where: { tenantId: u.tenantId, eventId }, _max: { sortOrder: true } });
  const team = await prisma.teamType.create({ data: { tenantId: u.tenantId, name: b.name, isCore: false, sortOrder: (order._max.sortOrder ?? 99) + 1, eventId } });
  await prisma.eventTeam.create({ data: { eventId, teamTypeId: team.id } });
  const list = [{ name: "PIC", count: 1 }, ...merged.values()];
  let picSeatId: string | null = null;
  for (const [i, p] of list.entries()) {
    const m = await prisma.ministry.create({ data: { tenantId: u.tenantId, teamTypeId: team.id, name: p.name, sortOrder: i, rehearsalRequiredDefault: b.rehearsalRequired, bandOnly: false } });
    await createSeats(u.tenantId, ev, m, p.count, b.rehearsalRequired);
    if (i === 0) picSeatId = (await prisma.eventAssignment.findFirstOrThrow({ where: { eventId, ministryId: m.id }, select: { id: true } })).id;
  }
  const warnings: string[] = [];
  if (b.picPersonId && picSeatId) {
    try { warnings.push(...(await assignCore(u, eventId, picSeatId, { personId: b.picPersonId }, { mirror: false })).warnings); }
    catch (e) { warnings.push(`PIC belum terisi: ${e instanceof Error ? e.message : "gagal"}`); } // tim tetap dibuat; PIC bisa dipilih ulang
  }
  return { teamTypeId: team.id, ...(await getEvent(u.tenantId, eventId, u)), warnings };
}

export async function renameExtraTeam(u: AuthUser, eventId: string, teamTypeId: string, b: z.infer<typeof extraTeamPatch>) {
  await loadEditable(u.tenantId, eventId);
  const t = await extraTeamOf(u.tenantId, eventId, teamTypeId);
  if (!same(t.name, b.name)) await assertNameFree(u.tenantId, eventId, b.name, t.id);
  await prisma.teamType.update({ where: { id: t.id }, data: { name: b.name } });
  return getEvent(u.tenantId, eventId, u);
}

/** Tambah posisi bebas (mis. Penari ×3) ke tim khusus acara ini; nama yang sudah ada hanya menambah kursi. */
export async function addExtraPosition(u: AuthUser, eventId: string, teamTypeId: string, b: z.infer<typeof extraPositionBody>) {
  const ev = await loadEditable(u.tenantId, eventId);
  const t = await extraTeamOf(u.tenantId, eventId, teamTypeId);
  const old = await prisma.ministry.findMany({ where: { teamTypeId: t.id }, select: { id: true, name: true, sortOrder: true } });
  const found = old.find((m) => same(m.name, b.name));
  const m = found
    ? await prisma.ministry.findFirstOrThrow({ where: { id: found.id } })
    : await prisma.ministry.create({ data: { tenantId: u.tenantId, teamTypeId: t.id, name: b.name, sortOrder: Math.max(-1, ...old.map((x) => x.sortOrder)) + 1, rehearsalRequiredDefault: true, bandOnly: false } });
  await createSeats(u.tenantId, ev, m, b.count, b.rehearsalRequired);
  return getEvent(u.tenantId, eventId, u);
}
