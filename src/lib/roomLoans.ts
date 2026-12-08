import { z } from "zod";
import { prisma } from "./prisma";
import { audit } from "./audit";
import { badRequest, notFound } from "./errors";
import { requirePermission, type AuthUser } from "./rbac";
import { assertRoomFree, assertRoomUsable, bookRoom, releaseBookings, translateOverlap } from "./booking";
import { DATE_RE, localParts, TIME_RE, zonedToUtc } from "./time";
import { displayName } from "./loadStats";
import { afterResponse } from "./notify";
import { notifyLoanChange } from "./notifyRoom";
import { LOAN_LIMITS, loanLabel, loanTimeError, tidy } from "./roomLoanRules";

/**
 * Peminjaman ruangan. Izin `room.loan` (Admin Ruangan dan Superadmin): mencatat, mengubah, dan membatalkan.
 * Jam ruangannya dikunci lewat Booking (sourceType LOAN), jadi bentrok dengan ibadah, latihan, rapat, atau peminjaman lain ditolak.
 * Peminjam boleh dipilih dari data jemaat (hanya baca: yang dipakai cuma id dan nama) atau diketik bila bukan jemaat.
 */
export const loanBody = z.object({
  roomId: z.string().uuid(),
  date: z.string().regex(DATE_RE, "Tanggal tidak valid."),
  startTime: z.string().regex(TIME_RE, "Jam mulai tidak valid."),
  endTime: z.string().regex(TIME_RE, "Jam selesai tidak valid."),
  borrowerPersonId: z.string().uuid().nullable().optional(),
  borrowerName: z.string().transform(tidy).pipe(z.string().min(2, "Isi nama peminjam.").max(LOAN_LIMITS.name)),
  groupName: z.string().transform(tidy).pipe(z.string().min(2, "Isi dari kelompok apa.").max(LOAN_LIMITS.group)),
  purpose: z.string().transform(tidy).pipe(z.string().min(2, "Isi untuk acara apa.").max(LOAN_LIMITS.purpose)),
});
export type LoanBody = z.infer<typeof loanBody>;

type Row = { id: string; roomId: string; startsAt: Date; endsAt: Date; borrowerPersonId: string | null; borrowerName: string; groupName: string; purpose: string };
export const loanDto = (r: Row) => {
  const s = localParts(r.startsAt);
  return { id: r.id, roomId: r.roomId, date: s.date, startTime: s.time, endTime: localParts(r.endsAt).time, borrowerPersonId: r.borrowerPersonId, borrowerName: r.borrowerName, groupName: r.groupName, purpose: r.purpose };
};

/** Rentang jam; galat bila selesai tidak setelah mulai atau terlalu lama. */
function range(b: LoanBody) {
  const bad = loanTimeError(b.startTime, b.endTime);
  if (bad) throw badRequest(bad);
  return { startsAt: zonedToUtc(b.date, b.startTime), endsAt: zonedToUtc(b.date, b.endTime) };
}

/** Peminjam dari data jemaat: nama diambil dari data jemaat supaya tidak beda dengan yang dipilih. Hanya membaca. */
async function borrower(tenantId: string, b: LoanBody): Promise<{ personId: string | null; name: string }> {
  if (!b.borrowerPersonId) return { personId: null, name: b.borrowerName };
  const p = await prisma.person.findFirst({ where: { id: b.borrowerPersonId, tenantId, deletedAt: null }, select: { id: true, name: true, title: true } });
  if (!p) throw notFound("Peminjam");
  return { personId: p.id, name: displayName(p) };
}

export async function createLoan(u: AuthUser, b: LoanBody) {
  requirePermission(u, "room.loan");
  const { startsAt, endsAt } = range(b);
  const room = await assertRoomUsable(u.tenantId, b.roomId);
  const who = await borrower(u.tenantId, b);
  await assertRoomFree(u.tenantId, room.id, startsAt, endsAt);
  const row = await translateOverlap(() =>
    prisma.$transaction(async (tx) => {
      const r = await tx.roomLoan.create({
        data: { tenantId: u.tenantId, roomId: room.id, startsAt, endsAt, borrowerPersonId: who.personId, borrowerName: who.name, groupName: b.groupName, purpose: b.purpose, createdById: u.userId },
      });
      await bookRoom(tx, { tenantId: u.tenantId, roomId: room.id, startsAt, endsAt, sourceType: "LOAN", sourceId: r.id });
      return r;
    }),
  "Ruangan sudah dipakai pada jam itu. Pilih ruangan atau jam lain.");
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "room.loan.create", entity: "RoomLoan", entityId: row.id, payload: { name: loanLabel(b.purpose, b.groupName), room: room.name, peminjam: who.name, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() } });
  afterResponse(() => notifyLoanChange(u.tenantId, u.userId, { action: "catat", loanId: row.id, room: room.name, startsAt, endsAt, purpose: b.purpose, groupName: b.groupName, borrower: who.name }));
  return loanDto(row);
}

async function load(tenantId: string, id: string) {
  const r = await prisma.roomLoan.findFirst({ where: { id, tenantId, deletedAt: null } });
  if (!r) throw notFound("Peminjaman");
  return r;
}

export async function updateLoan(u: AuthUser, id: string, b: LoanBody) {
  requirePermission(u, "room.loan");
  const cur = await load(u.tenantId, id);
  const { startsAt, endsAt } = range(b);
  const room = await assertRoomUsable(u.tenantId, b.roomId);
  const who = await borrower(u.tenantId, b);
  await assertRoomFree(u.tenantId, room.id, startsAt, endsAt, { sourceType: "LOAN", sourceId: id }); // tidak bentrok dengan dirinya sendiri
  const row = await translateOverlap(() =>
    prisma.$transaction(async (tx) => {
      const r = await tx.roomLoan.update({
        where: { id },
        data: { roomId: room.id, startsAt, endsAt, borrowerPersonId: who.personId, borrowerName: who.name, groupName: b.groupName, purpose: b.purpose },
      });
      await releaseBookings(tx, { sourceType: "LOAN", sourceId: id });
      await bookRoom(tx, { tenantId: u.tenantId, roomId: room.id, startsAt, endsAt, sourceType: "LOAN", sourceId: id });
      return r;
    }),
  "Ruangan sudah dipakai pada jam itu. Pilih ruangan atau jam lain.");
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "room.loan.update", entity: "RoomLoan", entityId: id, payload: { name: loanLabel(b.purpose, b.groupName), room: room.name, peminjam: who.name, dulu: loanLabel(cur.purpose, cur.groupName) } });
  afterResponse(() => notifyLoanChange(u.tenantId, u.userId, { action: "ubah", loanId: id, room: room.name, startsAt, endsAt, purpose: b.purpose, groupName: b.groupName, borrower: who.name }));
  return loanDto(row);
}

/** Batalkan peminjaman: baris ditandai dibatalkan (riwayat tetap ada di log) dan jam ruangan langsung bebas. */
export async function cancelLoan(u: AuthUser, id: string) {
  requirePermission(u, "room.loan");
  const cur = await load(u.tenantId, id);
  await prisma.$transaction(async (tx) => {
    await tx.roomLoan.update({ where: { id }, data: { deletedAt: new Date() } });
    await releaseBookings(tx, { sourceType: "LOAN", sourceId: id });
  });
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "room.loan.cancel", entity: "RoomLoan", entityId: id, payload: { name: loanLabel(cur.purpose, cur.groupName), peminjam: cur.borrowerName } });
  const roomRow = await prisma.room.findFirst({ where: { id: cur.roomId, tenantId: u.tenantId }, select: { name: true } });
  afterResponse(() => notifyLoanChange(u.tenantId, u.userId, { action: "batal", loanId: id, room: roomRow?.name ?? "Ruangan", startsAt: cur.startsAt, endsAt: cur.endsAt, purpose: cur.purpose, groupName: cur.groupName, borrower: cur.borrowerName }));
  return { ok: true };
}
