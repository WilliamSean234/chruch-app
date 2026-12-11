import { prisma } from "./prisma";
import { ApiError } from "./errors";
import { zonedToUtc } from "./time";
import { sundayPair } from "./seatRules";
import { assignCore } from "./assignments";
import { liveUser } from "./liveUser";
import type { AuthUser } from "./rbac";

/** Satu kursi di file jadwal tempat nama yang diajukan tertulis. `ministryId` kosong bila pelayanannya baru dibuat saat unggah. */
export type FillSlot = { date: string; label: string; ministryId?: string | null; slotNo?: number | null; service?: 1 | 2 | null };
export type FillResult = { filled: number; skipped: { date: string; label: string; reason: string }[] };

/**
 * Setelah pengajuan disetujui: isi kursi-kursi yang tadinya dikosongkan menunggu persetujuan, supaya penjadwal tidak mengerjakan dua kali.
 * Dijalankan dengan hak akun pengaju (apa yang boleh ia lakukan sendiri), bukan hak peninjau. Hanya kursi yang masih kosong yang diisi;
 * acara yang belum dibuat, sudah lewat, atau bentrok dilewati dan dilaporkan. Yang dilewati terisi sendiri saat file diunggah ulang karena namanya sudah cocok.
 */
export async function fillSeatsAfterApproval(requesterId: string, tenantId: string, personId: string, slots: FillSlot[]): Promise<FillResult> {
  const out: FillResult = { filled: 0, skipped: [] };
  const todo = slots.filter((s) => s.ministryId);
  for (const s of slots) if (!s.ministryId) out.skipped.push({ date: s.date, label: s.label, reason: "pelayanannya belum ada" });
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
      const seat = await prisma.eventAssignment.findFirst({ where: { eventId: ev.id, ministryId: s.ministryId!, slotNo: s.slotNo ?? 1 }, select: { id: true, personId: true } });
      if (!seat) { skip(s, "kursinya tidak ada di acara itu"); continue; }
      if (seat.personId === personId) continue;
      if (seat.personId) { skip(s, "kursi sudah diisi orang lain"); continue; }
      try {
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
