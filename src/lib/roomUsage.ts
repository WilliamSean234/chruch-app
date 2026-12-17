import { rehearsalNumbers, rehearsalTeamLabels } from "./rehearsalNumbers";
import { prisma } from "./prisma";
import { openTitleSafe } from "./meetingCrypto";
import { badRequest, notFound } from "./errors";
import { roomConflict } from "./booking";
import { DATE_RE, TIME_RE, zonedToUtc } from "./time";
import { meetingPublicTitle } from "./meetingLabel";

/** Peminjaman ruangan (dicatat Admin Ruangan). `borrowerName` dan `borrowerPersonId` hanya terisi untuk yang berhak mengelola peminjaman. */
export type UsageLoan = { id: string; roomId: string; groupName: string; purpose: string; borrowerName?: string; borrowerPersonId?: string | null };
export type UsageItem = {
  kind: "EVENT" | "REHEARSAL" | "LOAN"; eventId: string; title: string; colorKey?: string | null; teamLabel?: string; number: string; status: string; seq: number | null; startsAt: string; endsAt: string;
  /** true = rapat kelompok: judul sudah disamarkan, dan tautannya ke /rapat bukan /jadwal. */
  meeting?: boolean;
  /** true = rapat khusus anggota kelompok yang tidak boleh dilihat penanya: hanya "Ruangan terpakai", tidak bisa dibuka. */
  restricted?: boolean;
  /** Hanya untuk kind LOAN. Judulnya = acara yang dipakai; eventId = id peminjaman. */
  loan?: UsageLoan;
};

/**
 * Pemakaian semua ruangan aktif pada satu tanggal (acara dan sesi latihan), diambil dari buku pemesanan ruangan.
 * `seeDrafts` false: acara yang belum terbit tetap menandai ruangan terpakai, tetapi judulnya disembunyikan (seperti di kalender).
 * `canSeeBorrower`: nama peminjam pada peminjaman ruangan hanya untuk yang mengelola peminjaman (izin room.loan); yang lain hanya melihat acara dan kelompoknya.
 * `canSeeMeeting` (aturan lihat rapat): rapat yang tidak boleh dilihat penanya (khusus anggota kelompok) tetap menandai ruangan terpakai, tetapi nama kelompok dan topiknya tidak ditampilkan dan barisnya tidak bisa dibuka.
 */
export async function roomUsage(tenantId: string, date: string, seeDrafts = true, canSeeMeeting: (e: { groupId: string | null; calendarAudience: string; isOnline: boolean }) => boolean = () => true, canSeeBorrower = false) {
  if (!DATE_RE.test(date)) throw badRequest("Format tanggal YYYY-MM-DD.");
  const dayStart = zonedToUtc(date, "00:00");
  const dayEnd = zonedToUtc(date, "23:59");

  const [rooms, bookings] = await Promise.all([
    prisma.room.findMany({ where: { tenantId, deletedAt: null, isOnline: false, isExternal: false }, orderBy: [{ floor: { sort: "asc", nulls: "last" } }, { name: "asc" }] }),
    prisma.booking.findMany({
      where: { tenantId, resourceType: "ROOM", deletedAt: null, startsAt: { lt: dayEnd }, endsAt: { gt: dayStart } },
      orderBy: { startsAt: "asc" },
    }),
  ]);
  const evIds = bookings.filter((b) => b.sourceType === "EVENT").map((b) => b.sourceId);
  const rhIds = bookings.filter((b) => b.sourceType === "REHEARSAL").map((b) => b.sourceId);
  const loanIds = bookings.filter((b) => b.sourceType === "LOAN").map((b) => b.sourceId);
  const [events, rehearsals, loans] = await Promise.all([
    prisma.event.findMany({ where: { id: { in: evIds } }, include: { group: { select: { name: true } } } }),
    prisma.rehearsalSession.findMany({ where: { id: { in: rhIds } }, include: { event: true } }),
    loanIds.length ? prisma.roomLoan.findMany({ where: { id: { in: loanIds }, deletedAt: null } }) : Promise.resolve([]),
  ]);
  const loanById = new Map(loans.map((l) => [l.id, l]));
  const evById = new Map(events.map((e) => [e.id, e]));
  const rhById = new Map(rehearsals.map((r) => [r.id, r]));
  const [nums, labels] = await Promise.all([rehearsalNumbers(tenantId, rehearsals.map((r) => r.eventId)), rehearsalTeamLabels(tenantId, rehearsals)]);

  const hide = (it: UsageItem): UsageItem => (!seeDrafts && it.status === "DRAFT" && !it.meeting ? { ...it, title: "Acara (belum terbit)", number: "" } : it);
  const itemsFor = (roomId: string): UsageItem[] =>
    bookings.filter((b) => b.resourceId === roomId).flatMap((b): UsageItem[] => {
      if (b.sourceType === "LOAN") {
        const l = loanById.get(b.sourceId);
        if (!l) return [];
        return [{
          kind: "LOAN", eventId: l.id, title: l.purpose, number: "", status: "PUBLISHED", seq: null, startsAt: b.startsAt.toISOString(), endsAt: b.endsAt.toISOString(),
          loan: { id: l.id, roomId: l.roomId, groupName: l.groupName, purpose: l.purpose, ...(canSeeBorrower ? { borrowerName: l.borrowerName, borrowerPersonId: l.borrowerPersonId } : {}) },
        }];
      }
      if (b.sourceType === "EVENT") {
        const e = evById.get(b.sourceId);
        if (!e) return [];
        const meeting = e.kind === "RAPAT";
        const seeMeetings = !meeting || canSeeMeeting(e);
        return [{ kind: "EVENT", eventId: e.id, colorKey: meeting ? null : e.colorKey, title: meeting ? (seeMeetings ? meetingPublicTitle(e.group?.name ?? "", openTitleSafe(e.id, e.title), e.showTopic) : "Ruangan terpakai") : e.title, number: meeting && !seeMeetings ? "" : e.number, ...(meeting && !seeMeetings ? { restricted: true } : {}), status: e.status, seq: null, startsAt: b.startsAt.toISOString(), endsAt: b.endsAt.toISOString(), meeting }];
      }
      const r = rhById.get(b.sourceId);
      return r ? [{ kind: "REHEARSAL", eventId: r.eventId, teamLabel: labels.get(r.id) ?? "", title: r.event.title, number: r.event.number, status: r.event.status, seq: nums.get(r.id) ?? r.seq, startsAt: b.startsAt.toISOString(), endsAt: b.endsAt.toISOString() }] : [];
    });

  return { date, rooms: rooms.filter((r) => r.isActive || bookings.some((b) => b.resourceId === r.id)).map((r) => ({ id: r.id, name: r.name, floor: r.floor, isActive: r.isActive, items: itemsFor(r.id).map(hide) })) };
}

/** Cek apakah satu ruangan kosong pada rentang jam tertentu. */
export async function roomAvailability(tenantId: string, q: { roomId: string; date: string; start: string; end: string; excludeLoan?: string }) {
  if (!DATE_RE.test(q.date) || !TIME_RE.test(q.start) || !TIME_RE.test(q.end)) throw badRequest("Tanggal atau jam tidak valid.");
  const startsAt = zonedToUtc(q.date, q.start);
  const endsAt = zonedToUtc(q.date, q.end);
  if (endsAt <= startsAt) throw badRequest("Jam selesai harus setelah jam mulai.");
  const room = await prisma.room.findFirst({ where: { id: q.roomId, tenantId, deletedAt: null, isOnline: false, isExternal: false } });
  if (!room) throw notFound("Ruangan");
  if (!room.isActive) return { available: false, roomName: room.name, conflicts: [] as string[], inactive: true };
  const busy = await roomConflict(tenantId, room.id, startsAt, endsAt, q.excludeLoan ? { sourceType: "LOAN", sourceId: q.excludeLoan } : undefined);
  // rapat khusus anggota kelompok sudah disamarkan di label (lihat roomConflict)
  return { available: !busy, roomName: room.name, conflicts: busy ?? [], inactive: false };
}
