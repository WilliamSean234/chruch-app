import { prisma } from "./prisma";
import { ApiError } from "./errors";
import { zonedToUtc } from "./time";
import { sundayPair } from "./seatRules";
import { assignCore } from "./assignments";
import { liveUser } from "./liveUser";
import type { AuthUser } from "./rbac";
import { slotMinistryName, type FillSlot } from "./personRequestSlot";

export type FillResult = { filled: number; skipped: { date: string; label: string; reason: string }[] };

/**
 * Setelah pengajuan disetujui: isi kursi-kursi yang tadinya dikosongkan menunggu persetujuan, supaya penjadwal tidak mengerjakan dua kali.
 * Dijalankan dengan hak akun pengaju (apa yang boleh ia lakukan sendiri), bukan hak peninjau. Hanya kursi yang masih kosong yang diisi;
 * acara yang belum dibuat, sudah lewat, atau bentrok dilewati dan dilaporkan. Yang dilewati terisi sendiri saat file diunggah ulang karena namanya sudah cocok.
 */
export async function fillSeatsAfterApproval(requesterId: string, tenantId: string, personId: string, slots: FillSlot[]): Promise<FillResult> {
  const out: FillResult = { filled: 0, skipped: [] };
  const todo = slots;
  if (!todo.length) return out;

  const actor = await liveUser({ userId: requesterId, tenantId } as AuthUser);
  if (!actor) {
    for (const s of todo) out.skipped.push({ date: s.date, label: s.label, reason: "akun pengaju sudah tidak aktif" });
    return out;
  }
  const tpls = new Map<1 | 2, { id: string; startTime: string }>();
  for (const t of await prisma.eventTemplate.findMany({ where: { tenantId, deletedAt: null }, select: { id: true, name: true, startTime: true } })) {
    const p = sundayPair(t.name);
    if (p && !tpls.has(p.n)) tpls.set(p.n, { id: t.id, startTime: t.startTime });
  }
  const skip = (s: FillSlot, reason: string) => { if (!out.skipped.some((x) => x.date === s.date && x.label === s.label && x.reason === reason)) out.skipped.push({ date: s.date, label: s.label, reason }); };

  for (const s of todo) {
    for (const n of s.service ? [s.service] : ([1, 2] as const)) {
      const tpl = tpls.get(n);
      if (!tpl) { skip(s, "template ibadah tidak ada"); continue; }
      const ev = await prisma.event.findFirst({ where: { tenantId, templateId: tpl.id, startsAt: zonedToUtc(s.date, tpl.startTime), deletedAt: null }, select: { id: true } });
      if (!ev) { skip(s, "acaranya belum dibuat"); continue; }
      let seat: { id: string; personId: string | null; ministryId: string } | null = s.ministryId
        ? await prisma.eventAssignment.findFirst({ where: { eventId: ev.id, ministryId: s.ministryId, slotNo: s.slotNo ?? 1 }, select: { id: true, personId: true, ministryId: true } })
        : null;
      if (!seat) {
        // pelayanan yang baru dibuat saat unggah: cari kursinya lewat nama pelayanan dan nomor kursi
        const name = slotMinistryName(s);
        const found = name ? await prisma.eventAssignment.findMany({ where: { eventId: ev.id, slotNo: s.slotNo ?? 1, ministry: { name: { equals: name, mode: "insensitive" }, deletedAt: null } }, select: { id: true, personId: true, ministryId: true } }) : [];
        if (new Set(found.map((x) => x.ministryId)).size > 1) { skip(s, "nama pelayanannya ganda di beberapa tim"); continue; }
        seat = found[0] ?? null;
      }
      if (!seat) { skip(s, "kursinya tidak ada di acara itu"); continue; }
      if (seat.personId === personId) continue;
      if (seat.personId) { skip(s, "kursi sudah diisi orang lain"); continue; }
      try {
        // seperti unggahan jadwal: orang yang ditugaskan tercatat bisa di posisinya (penting untuk posisi yang baru dibuat saat unggah)
        await prisma.personMinistry.createMany({ data: [{ personId, ministryId: seat.ministryId }], skipDuplicates: true });
        await assignCore(actor, ev.id, seat.id, { personId }, { mirror: false });
        out.filled++;
      } catch (e) {
        if (e instanceof ApiError) skip(s, e.message);
        else throw e;
      }
    }
  }
  return out;
}

/**
 * Dipanggil sesudah satu tanggal jadwal tim disimpan: pengajuan yang sudah disetujui sebelum jadwalnya disimpan (jadi kursinya belum ada
 * saat disetujui) mengisi kursinya sekarang. Hanya kursi kosong yang diisi; kegagalan tidak mengganggu penyimpanan jadwal.
 */
export async function fillApprovedForDate(u: AuthUser, date: string): Promise<number> {
  const since = new Date(Date.now() - 60 * 86_400_000);
  const rows = await prisma.personRequest.findMany({
    where: { tenantId: u.tenantId, status: "APPROVED", personId: { not: null }, decidedAt: { gte: since }, slots: { array_contains: [{ date }] } },
    select: { personId: true, slots: true }, take: 200,
  });
  let filled = 0;
  for (const r of rows) {
    const slots = (Array.isArray(r.slots) ? r.slots : []).flatMap((x) => (!!x && typeof x === "object" && !Array.isArray(x) && (x as { date?: unknown }).date === date ? [x as unknown as FillSlot] : []));
    if (slots.length) filled += (await fillSeatsAfterApproval(u.userId, u.tenantId, r.personId!, slots)).filled;
  }
  return filled;
}
