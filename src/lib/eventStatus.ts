import { z } from "zod";
import { prisma } from "./prisma";
import { ApiError, conflict, notFound } from "./errors";
import { assertNotLocked, assertTransition } from "./eventStatusFlow";
import { assertRoomFree, assertRoomUsable, bookRoom, personConflicts, releaseBookings, translateOverlap } from "./booking";
import { findPairEvent, getEvent } from "./events";
import { copyPersonnel } from "./assignments";
import { twinInfo } from "./rehearsals";
import { afterResponse } from "./notify";
import { notifyEventCancelled } from "./eventNotify";
import { localParts } from "./time";
import type { AuthUser } from "./rbac";

export const cancelBody = z.object({ reason: z.string().trim().min(3, "Alasan pembatalan wajib diisi").max(300) });

async function load(tenantId: string, id: string) {
  const e = await prisma.event.findFirst({ where: { id, tenantId, deletedAt: null, kind: "IBADAH" } });
  if (!e) throw notFound("Acara");
  assertNotLocked(e.startsAt);
  return e;
}

export const publishBody = z.object({
  /** Terbitkan juga Ibadah Minggu pasangannya (bila masih draf). */
  alsoPair: z.boolean().optional(),
  /** Samakan dulu pasangannya dari acara ini (tambah posisi yang kurang, isi kursi kosong), lalu terbitkan keduanya. */
  syncPair: z.boolean().optional(),
});

/** DRAFT → PUBLISHED. Kursi kosong tidak menghalangi, tapi dilaporkan. Ibadah Minggu pasangan bisa ikut diterbitkan. */
export async function publishEvent(u: AuthUser, id: string, opts: z.infer<typeof publishBody> = {}): Promise<{ event: Awaited<ReturnType<typeof getEvent>>; warnings: string[]; pairPublished: boolean }> {
  const e = await load(u.tenantId, id);
  assertTransition(e.status, "PUBLISHED");
  const warnings: string[] = [];
  const pair = opts.alsoPair || opts.syncPair ? await findPairEvent(u.tenantId, e) : null;
  if (pair && pair.status === "DRAFT" && opts.syncPair) {
    try {
      const r = await copyPersonnel(u, pair.id, id);
      warnings.push(`${pair.title} disamakan dulu: ${r.seatsAdded} posisi ditambahkan, ${r.filled} kursi diisi.`, ...r.notes);
    } catch (err) {
      if (err instanceof ApiError) warnings.push(`${pair.title} tidak bisa disamakan (${err.message}).`);
      else throw err;
    }
  }
  const empty = await prisma.eventAssignment.count({ where: { eventId: id, personId: null } });
  await prisma.event.update({ where: { id }, data: { status: "PUBLISHED", publishedAt: new Date() } });
  if (empty) warnings.push(`Masih ada ${empty} kursi yang belum terisi.`);
  let pairPublished = false;
  if (pair) {
    if (pair.status !== "DRAFT") warnings.push(`${pair.title} tidak ikut diterbitkan karena statusnya bukan draf.`);
    else {
      try {
        const r = await publishEvent(u, pair.id);
        pairPublished = true;
        warnings.push(`${pair.title} juga diterbitkan.`, ...r.warnings.map((w) => `${pair.title}: ${w}`));
      } catch (err) {
        if (err instanceof ApiError) warnings.push(`${pair.title} tidak ikut diterbitkan: ${err.message}`);
        else throw err;
      }
    }
  }
  return { event: await getEvent(u.tenantId, id, u), warnings, pairPublished };
}

const seatName = (a: { slotNo: number; ministryId: string; ministry: { name: string } }, all: { ministryId: string }[]) =>
  a.slotNo > 1 || all.filter((x) => x.ministryId === a.ministryId).length > 1 ? `${a.ministry.name} ${a.slotNo}` : a.ministry.name;

/**
 * Bahan dialog "Terbitkan": bila acara ini Ibadah Minggu yang pasangannya (hari yang sama) masih draf, kembalikan pasangannya
 * beserta daftar perbedaan susunan kedua ibadah. `pair: null` bila tidak ada yang perlu ditanyakan.
 */
export async function publishPreview(u: AuthUser, id: string) {
  const e = await load(u.tenantId, id);
  if (e.status !== "DRAFT") return { pair: null };
  const hit = await findPairEvent(u.tenantId, e);
  if (!hit || hit.status !== "DRAFT") return { pair: null };
  const seats = (eventId: string) => prisma.eventAssignment.findMany({ where: { eventId }, include: { ministry: { select: { name: true } }, person: { select: { name: true } } }, orderBy: [{ sortOrder: "asc" }, { slotNo: "asc" }] });
  const [mine, theirs, pairEv, myRehearsals, theirRehearsals] = await Promise.all([
    seats(id), seats(hit.id),
    prisma.event.findFirst({ where: { id: hit.id }, select: { theme: true, padus: true, bandMode: true } }),
    prisma.rehearsalSession.count({ where: { eventId: id, deletedAt: null } }),
    prisma.rehearsalSession.count({ where: { eventId: hit.id, deletedAt: null } }),
  ]);
  const key = (a: { ministryId: string; slotNo: number }) => `${a.ministryId}:${a.slotNo}`;
  const theirMap = new Map(theirs.map((a) => [key(a), a]));
  const myMap = new Map(mine.map((a) => [key(a), a]));
  const diffs: { kind: "POSISI" | "ORANG" | "KOSONG" | "INFO"; text: string }[] = [];
  for (const a of mine) {
    const t = theirMap.get(key(a));
    const name = seatName(a, mine);
    if (!t) { diffs.push({ kind: "POSISI", text: `${name} hanya ada di ${e.title}` }); continue; }
    const x = a.person?.name ?? null, y = t.person?.name ?? null;
    if (x === y) continue;
    if (!x || !y) diffs.push({ kind: "KOSONG", text: `${name}: ${x ? `${x} di sini, kosong di ${hit.title}` : `kosong di sini, ${y} di ${hit.title}`}` });
    else diffs.push({ kind: "ORANG", text: `${name}: ${x} di sini, ${y} di ${hit.title}` });
  }
  for (const t of theirs) if (!myMap.has(key(t))) diffs.push({ kind: "POSISI", text: `${seatName(t, theirs)} hanya ada di ${hit.title}` });
  const same = (a: string | null | undefined, b: string | null | undefined) => (a ?? "").trim() === (b ?? "").trim();
  if (pairEv) {
    if (e.bandMode !== pairEv.bandMode) diffs.push({ kind: "INFO", text: `Mode band berbeda (${e.bandMode === "NO_BAND" ? "No Band" : "Band"} di sini, ${pairEv.bandMode === "NO_BAND" ? "No Band" : "Band"} di ${hit.title})` });
    if (!same(e.theme, pairEv.theme)) diffs.push({ kind: "INFO", text: "Tema berbeda" });
    if (!same(e.padus, pairEv.padus)) diffs.push({ kind: "INFO", text: "Catatan padus berbeda" });
  }
  if (myRehearsals !== theirRehearsals) diffs.push({ kind: "INFO", text: `Jumlah sesi latihan berbeda (${myRehearsals} di sini, ${theirRehearsals} di ${hit.title})` });
  return {
    pair: { id: hit.id, title: hit.title, number: hit.number },
    thisTitle: e.title,
    emptyHere: mine.filter((a) => !a.personId).length,
    emptyThere: theirs.filter((a) => !a.personId).length,
    differences: diffs,
  };
}

/** PUBLISHED → DRAFT (ditarik untuk diubah). Ditolak bila kehadiran sudah tercatat. */
export async function unpublishEvent(u: AuthUser, id: string) {
  const e = await load(u.tenantId, id);
  assertTransition(e.status, "DRAFT");
  const [names, summary] = await Promise.all([prisma.eventAttendance.count({ where: { eventId: id } }), prisma.eventAttendanceSummary.count({ where: { eventId: id } })]);
  if (names + summary > 0) throw conflict("Acara tidak bisa ditarik karena kehadiran sudah dicatat.");
  await prisma.event.update({ where: { id }, data: { status: "DRAFT", publishedAt: null } });
  return getEvent(u.tenantId, id, u);
}

/** Batalkan acara: ruangan, orang, dan latihannya dilepas sehingga bisa dipakai acara lain. Status akhir. */
export async function cancelEvent(u: AuthUser, id: string, reason: string) {
  const e = await load(u.tenantId, id);
  assertTransition(e.status, "CANCELLED");
  const tellStaff = e.status === "PUBLISHED" && e.endsAt.getTime() > Date.now(); // hanya acara terbit yang belum selesai
  const rehearsals = await prisma.rehearsalSession.findMany({ where: { eventId: id, deletedAt: null } });
  // latihan yang sama di acara pasangan (Ibadah Minggu 1/2) tetap jalan; ruangannya hanya dipesan oleh satu sesi, jadi pesanan itu dipindah ke kembarannya
  const tw = rehearsals.length ? await twinInfo(u.tenantId, e) : { pairId: null, twins: new Map<string, string>() };
  const handOver = rehearsals.filter((r) => tw.twins.has(r.id));
  await prisma.$transaction(async (tx) => {
    await releaseBookings(tx, { sourceType: "EVENT", sourceId: id });
    if (rehearsals.length) {
      await releaseBookings(tx, { sourceType: "REHEARSAL", sourceId: { in: rehearsals.map((r) => r.id) } });
      for (const r of handOver) {
        await releaseBookings(tx, { sourceType: "REHEARSAL", sourceId: tw.twins.get(r.id)!, resourceType: "ROOM" });
        await bookRoom(tx, { tenantId: u.tenantId, roomId: r.roomId, startsAt: r.startsAt, endsAt: r.endsAt, sourceType: "REHEARSAL", sourceId: tw.twins.get(r.id)! });
      }
      await tx.rehearsalSession.updateMany({ where: { eventId: id, deletedAt: null }, data: { deletedAt: new Date() } });
    }
    await tx.event.update({ where: { id }, data: { status: "CANCELLED", cancelReason: reason } });
  });
  if (tellStaff) afterResponse(() => notifyEventCancelled(u.tenantId, id));
  return getEvent(u.tenantId, id, u);
}

/**
 * Aktifkan kembali acara yang dibatalkan: kembali ke DRAFT. Ruangan dipesan lagi (ditolak bila sudah dipakai acara lain).
 * Orang di kursinya dipesan lagi; yang sudah terjadwal di tempat lain pada jam itu dikosongkan dari kursinya dan dilaporkan,
 * supaya pengaktifan tidak menimpa jadwal orang lain. Sesi latihan yang ikut terhapus saat pembatalan tidak dipulihkan.
 */
export async function reopenEvent(u: AuthUser, id: string) {
  const e = await load(u.tenantId, id);
  assertTransition(e.status, "DRAFT");
  if (e.status !== "CANCELLED") throw conflict("Acara ini tidak sedang dibatalkan.");

  await assertRoomUsable(u.tenantId, e.roomId);
  await assertRoomFree(u.tenantId, e.roomId, e.startsAt, e.endsAt);

  const seats = await prisma.eventAssignment.findMany({ where: { eventId: id, personId: { not: null } }, include: { ministry: true, person: { select: { name: true } } }, orderBy: { sortOrder: "asc" } });
  const range = { startsAt: e.startsAt, endsAt: e.endsAt };
  const warnings: string[] = [];
  const keep: { seatId: string; personId: string; override: boolean }[] = [];
  const free: string[] = [];
  const claimed = new Set<string>(); // orang yang sudah dipakai kursi lain di acara ini (merangkap sesama acara)
  for (const s of seats) {
    const pid = s.personId!;
    const found = ((await personConflicts(u.tenantId, [pid], [range], { excludeAssignmentId: s.id, currentEventId: id })).get(pid) ?? []).filter((c) => !c.sameEvent);
    if (found.length) {
      free.push(s.id);
      warnings.push(`${s.person?.name ?? "Seseorang"} dikosongkan dari ${s.ministry.name} karena sudah terjadwal di ${found.map((c) => c.label).join("; ")}.`);
    } else {
      keep.push({ seatId: s.id, personId: pid, override: claimed.has(pid) });
      claimed.add(pid);
    }
  }

  await translateOverlap(() =>
    prisma.$transaction(async (tx) => {
      await bookRoom(tx, { tenantId: u.tenantId, roomId: e.roomId, startsAt: e.startsAt, endsAt: e.endsAt, sourceType: "EVENT", sourceId: id });
      if (free.length) await tx.eventAssignment.updateMany({ where: { id: { in: free } }, data: { personId: null, response: null, respondedAt: null } });
      if (keep.length) {
        await tx.booking.createMany({
          data: keep.map((k) => ({
            tenantId: u.tenantId, resourceType: "PERSON", resourceId: k.personId, startsAt: e.startsAt, endsAt: e.endsAt,
            sourceType: "EVENT", sourceId: id, assignmentId: k.seatId, isOverride: k.override,
          })),
        });
      }
      await tx.event.update({ where: { id }, data: { status: "DRAFT", cancelReason: null, publishedAt: null } });
    }),
  );

  const lost = await prisma.rehearsalSession.count({ where: { eventId: id, deletedAt: { not: null } } });
  if (lost) warnings.push(`Sesi latihan (${lost}) yang terhapus saat pembatalan tidak dipulihkan. Tambahkan lagi bila perlu.`);
  warnings.push(`Acara kembali berstatus draf pada ${localParts(e.startsAt).date}. Terbitkan bila sudah siap.`);
  return { event: await getEvent(u.tenantId, id, u), warnings };
}
