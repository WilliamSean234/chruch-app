import { ownedEventIds } from "./committee";
import { inSession } from "./rehearsalRules";
import { canWriteResultNote } from "./rehearsals";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { creatorNames } from "./creators";
import { addMinutes, localParts, zonedToUtc } from "./time";
import { can, type AuthUser } from "./rbac";
import { listMeetings, myMeetings } from "./meetings";
import { attendanceWriteBlock } from "./eventStatusFlow";
import { dedupeTwinRehearsals } from "./rehearsalRules";
import { birthdaysInRange } from "./birthdays";
import { openOnlineUrl } from "./meetingCrypto";
import { mySwapStates } from "./swaps";
import { rehearsalNumbers, rehearsalTeamLabels } from "./rehearsalNumbers";
import { swapBlock } from "./swapRules";
import { isSundayPair, seatName } from "./seatRules";
import { sundayBaseTitle } from "./rehearsalRules";
import { notDeclinedWhere, publishedSeatWhere, staffGroupOfTeam, staffPublished } from "./staffPublish";

const safeOnlineUrl = (id: string, v: string | null) => { try { return openOnlineUrl(id, v); } catch { return null; } };

/** Hanya penjadwal yang boleh melihat acara DRAFT; semua orang lain hanya melihat yang sudah diterbitkan. */
export const canSeeDrafts = (u: AuthUser) => can(u, "event.write");

/** Acara batal hanya untuk yang boleh membatalkan/mengaktifkan kembali (izin event.publish), dan hanya bila diminta lewat filter. */
export const canSeeCancelled = (u: AuthUser) => can(u, "event.publish");

export type CalendarQuery = { from: string; to: string; mine?: boolean; personId?: string; teamTypeId?: string; status?: string; cancelled?: boolean; eventId?: string };

export async function listCalendar(u: AuthUser, q: CalendarQuery) {
  // Kalender terbuka untuk semua orang yang masuk: siapa pun boleh mencari jadwal seseorang atau sebuah tim.
  // (Acara DRAFT tetap hanya terlihat oleh penjadwal.)
  const personId = q.mine ? (u.personId ?? "none") : q.personId;
  if (q.mine && !u.personId) return { items: [] as never[], rehearsals: [] as never[], meetings: [] as never[], note: "Akun ini belum dihubungkan ke data orang." };

  const drafts = canSeeDrafts(u);
  const ownIds = drafts ? [] : await ownedEventIds(u); // acara dari template yang diurus kelompok akun ini: drafnya ikut terlihat
  if (q.status === "CANCELLED" && !canSeeCancelled(u)) return { items: [] as never[], rehearsals: [] as never[], meetings: [] as never[] };
  if (q.status && !drafts && q.status !== "PUBLISHED" && !(q.status === "DRAFT" && ownIds.length)) return { items: [] as never[], rehearsals: [] as never[], meetings: [] as never[] };

  // Filter "Acara": hanya acara itu (beserta pasangannya, mis. Ibadah Minggu 1 dan 2 di hari yang sama) dan sesi latihannya, tanpa rapat dan ulang tahun.
  const eventIds = q.eventId ? await eventWithPair(u.tenantId, q.eventId) : null;

  const assignmentFilter: Prisma.EventAssignmentWhereInput = {
    ...(personId ? { personId } : {}),
    ...(q.teamTypeId ? { teamTypeId: q.teamTypeId } : {}),
    // petugas kelompok yang masih draf tidak muncul dalam pencarian per orang atau per tim bagi yang bukan pengatur; milik sendiri di Jadwal saya
    ...(!drafts && (personId || q.teamTypeId) && !(q.mine && personId === u.personId) ? publishedSeatWhere : {}),
  };
  const rows = await prisma.event.findMany({
    where: {
      tenantId: u.tenantId, deletedAt: null, kind: "IBADAH",
      ...(eventIds ? { id: { in: eventIds } } : {}),
      startsAt: { gte: zonedToUtc(q.from, "00:00"), lte: zonedToUtc(q.to, "23:59") },
      ...(q.status === "DRAFT" && !drafts ? { id: { in: eventIds ? eventIds.filter((x) => ownIds.includes(x)) : ownIds } } : {}),
      ...(!q.status && !drafts && ownIds.length ? { OR: [{ status: "PUBLISHED" }, { id: { in: ownIds }, status: { not: "CANCELLED" } }] } : { status: q.status ?? (drafts ? (q.cancelled && canSeeCancelled(u) ? undefined : { not: "CANCELLED" }) : "PUBLISHED") }),
      ...(Object.keys(assignmentFilter).length ? { assignments: { some: assignmentFilter } } : {}),
    },
    include: { room: true, teams: { include: { teamType: true } }, assignments: { include: { ministry: true } }, attendanceSummary: { select: { id: true } }, attendances: { select: { id: true }, take: 1 } },
    orderBy: { startsAt: "asc" },
    take: 500,
  });
  const creators = await creatorNames(rows.map((e) => e.createdById));

  // Sesi latihan ikut tampil di kalender (tanggalnya bisa berbeda dari acaranya)
  const rehearsalRows = await prisma.rehearsalSession.findMany({
    where: {
      tenantId: u.tenantId, deletedAt: null,
      startsAt: { gte: zonedToUtc(q.from, "00:00"), lte: zonedToUtc(q.to, "23:59") },
      ...(eventIds ? { eventId: { in: eventIds } } : {}),
      event: {
        deletedAt: null, kind: "IBADAH",
        ...(q.status === "DRAFT" && !drafts ? { id: { in: ownIds } } : {}),
        ...(!q.status && !drafts && ownIds.length ? { OR: [{ status: "PUBLISHED" }, { id: { in: ownIds }, status: { not: "CANCELLED" } }] } : { status: q.status ?? (drafts ? { not: "CANCELLED" } : "PUBLISHED") }),
        ...(Object.keys(assignmentFilter).length ? { assignments: { some: assignmentFilter } } : {}),
      },
    },
    include: { room: true, event: { include: { assignments: { select: { id: true, personId: true, teamTypeId: true } } } } },
    orderBy: { startsAt: "asc" },
    take: 500,
  });

  // Rapat kelompok: tampil untuk Penjadwal, Superadmin, anggota kelompok, dan semua orang bila rapatnya diatur "semua orang" (waktu, ruangan, kelompok;
  // judul disamarkan bagi yang bukan anggota). Rapat khusus anggota tidak dikirim ke yang lain sama sekali (dicek di listMeetings). Tidak ikut bila kalender difilter per orang/tim,
  // karena itu akan membuka siapa saja anggota sebuah kelompok. "Jadwal saya" hanya memuat rapat kelompok sendiri.
  let meetings: Awaited<ReturnType<typeof listMeetings>> = [];
  const wantsMeetings = !eventIds && !q.teamTypeId && !(q.personId && !q.mine) && (!q.status || q.status === "PUBLISHED");
  if (wantsMeetings) {
    meetings = await listMeetings(u, { from: q.from, to: q.to });
    if (q.mine) meetings = meetings.filter((m) => m.isMember);
  }

  // Daftar kelompok untuk filter "kelompok rapat" di kalender: kelompok dari rapat yang memang terlihat pada rentang ini (nama kelompok rapat khusus anggota tidak bocor).
  const meetingGroups = [...new Map(meetings.map((m) => [m.group.id, { id: m.group.id, name: m.group.name }])).values()].sort((a, b) => a.name.localeCompare(b.name, "id"));

  // Ulang tahun jemaat (hanya tanggal dan nama). Tidak ikut bila kalender difilter per tim, orang, atau status; "Jadwal saya" hanya ulang tahun sendiri.
  let birthdays: { date: string; personId: string; name: string; fullName: string; communities: string[] }[] = [];
  if (!eventIds && !q.teamTypeId && !q.personId && !q.status) {
    const people = await prisma.person.findMany({
      where: { tenantId: u.tenantId, deletedAt: null, birthDate: { not: null }, ...(q.mine ? { id: u.personId ?? "none" } : {}) },
      select: { id: true, name: true, nickname: true, birthDate: true, communities: { where: { community: { deletedAt: null } }, select: { community: { select: { name: true } } } } },
    });
    const info = new Map(people.map((p) => [p.id, { fullName: p.name, communities: p.communities.map((c) => c.community.name).sort((x, y) => x.localeCompare(y, "id")) }] as const));
    birthdays = birthdaysInRange(people.map((p) => ({ id: p.id, name: p.name, nickname: p.nickname, birthDate: p.birthDate! })), q.from, q.to)
      .map((b) => ({ ...b, ...info.get(b.personId)! }));
  }

  // latihan khusus tim tertentu: saat difilter per tim atau per orang, hanya sesi yang melibatkan mereka
  const onlyScoped = rehearsalRows.filter((r) => {
    if (q.teamTypeId && !r.event.assignments.some((a) => a.teamTypeId === q.teamTypeId && inSession(r, a.id))) return false;
    if (personId && !r.event.assignments.some((a) => a.personId === personId && inSession(r, a.id))) return false;
    return true;
  });
  const [nums, teamLabels] = await Promise.all([rehearsalNumbers(u.tenantId, onlyScoped.map((r) => r.eventId)), rehearsalTeamLabels(u.tenantId, onlyScoped)]);
  return {
    meetings,
    meetingGroups,
    birthdays,
    // latihan Ibadah Minggu 1 dan 2 yang kembar (jam dan ruangan sama) tampil sekali
    rehearsals: dedupeTwinRehearsals(onlyScoped.map((r) => ({
      id: r.id, eventId: r.eventId, eventTitle: r.event.title, eventStartsAt: r.event.startsAt.toISOString(), seq: nums.get(r.id) ?? r.seq, startsAt: r.startsAt.toISOString(), endsAt: r.endsAt.toISOString(),
      room: { id: r.room.id, name: r.room.name }, teamLabel: teamLabels.get(r.id) ?? "", rehKind: r.kind,
      mine: !!u.personId && r.event.assignments.some((a) => a.personId === u.personId && inSession(r, a.id)),
    }))),
    items: rows.map((e) => {
      const myOwn = u.personId ? e.assignments.find((a) => a.personId === u.personId) : undefined;
      return {
        id: e.id, number: e.number, title: e.title, status: e.status, attendanceMode: e.attendanceMode, colorKey: e.colorKey, marker: e.marker,
        startsAt: e.startsAt.toISOString(), endsAt: e.endsAt.toISOString(), room: { id: e.room.id, name: e.room.name }, isOnline: e.isOnline,
        teams: e.teams.map((t) => t.teamType.name),
        seatsTotal: e.assignments.length, seatsFilled: e.assignments.filter((a) => a.personId).length,
        createdBy: (e.createdById && creators.get(e.createdById)) || null,
        mySeat: myOwn ? myOwn.ministry.name : null, // supaya kalender bisa menyorot acara milik pengguna
        // tombol "Isi kehadiran" di detail acara: aturan sama dengan lib/attendance (Penjadwal bebas; lainnya hanya acara yang ditugaskan padanya)
        canAttend: canRecordAttendance(u, e) && (can(u, "event.write") || !!myOwn),
      };
    }),
  };
}

/** Boleh mencatat kehadiran acara ini? Sama dengan aturan di lib/attendance: izin, acara terbit, dan aturan tanggal (pertama hanya pada hari ibadah, ubah sampai 1 bulan). */
function canRecordAttendance(u: AuthUser, e: { kind: string; status: string; startsAt: Date; attendanceSummary?: { id: string } | null; attendances?: { id: string }[] }) {
  if (!can(u, "attendance.write") || e.kind !== "IBADAH" || e.status !== "PUBLISHED") return false;
  const hasData = !!e.attendanceSummary || (e.attendances?.length ?? 0) > 0;
  return attendanceWriteBlock(e.startsAt, hasData) === null;
}

/**
 * Acara yang dikhususkan untuk komunitas saya (mis. Fellowship Pemuda): semua anggota komunitas itu melihatnya di Jadwal saya,
 * tanpa perlu ditugaskan. Acara yang sudah ada di daftar tugas saya (`skip`) tidak diulang. Acara DRAFT hanya terlihat penjadwal.
 */
export async function myCommunityEvents(u: AuthUser, from: Date, to: Date, skip: string[]) {
  if (!u.personId) return [];
  const mine = (await prisma.personCommunity.findMany({ where: { personId: u.personId }, select: { communityId: true } })).map((c) => c.communityId);
  if (!mine.length) return [];
  const rows = await prisma.event.findMany({
    where: {
      tenantId: u.tenantId, kind: "IBADAH", deletedAt: null, status: canSeeDrafts(u) ? { not: "CANCELLED" } : "PUBLISHED",
      startsAt: { gte: from, lte: to }, audienceCommunityIds: { hasSome: mine }, ...(skip.length ? { id: { notIn: skip } } : {}),
    },
    include: { room: { select: { name: true } } },
    orderBy: { startsAt: "asc" },
    take: 300,
  });
  const names = new Map((await prisma.community.findMany({ where: { id: { in: [...new Set(rows.flatMap((e) => e.audienceCommunityIds))] }, tenantId: u.tenantId, deletedAt: null }, select: { id: true, name: true } })).map((c) => [c.id, c.name]));
  return rows.map((e) => ({
    eventId: e.id, number: e.number, title: e.title, status: e.status, colorKey: e.colorKey,
    startsAt: e.startsAt.toISOString(), endsAt: e.endsAt.toISOString(),
    room: e.isOnline ? "Online" : e.room.name, isOnline: e.isOnline,
    communities: e.audienceCommunityIds.map((id) => names.get(id)).filter((n): n is string => !!n),
  }));
}

/** "Jadwal saya": tugas dan latihan wajib milik orang yang terhubung ke akun ini. */
export async function mySchedule(u: AuthUser, range: { from?: string; to?: string }) {
  if (!u.personId) return { items: [], meetings: [] as Awaited<ReturnType<typeof myMeetings>>, communityEvents: [] as Awaited<ReturnType<typeof myCommunityEvents>>, note: "Akun ini belum dihubungkan ke data orang." };
  const from = range.from ? zonedToUtc(range.from, "00:00") : new Date();
  const to = range.to ? zonedToUtc(range.to, "23:59") : addMinutes(new Date(), 60 * 24 * 90);
  const seats = await prisma.eventAssignment.findMany({
    where: {
      tenantId: u.tenantId, personId: u.personId,
      event: { deletedAt: null, startsAt: { gte: from, lte: to }, status: canSeeDrafts(u) ? { not: "CANCELLED" } : "PUBLISHED" },
      // petugas kelompok yang masih draf tetap muncul di sini, hanya untuk orangnya sendiri (ditanya bersedia); yang sudah menolak tidak tampil lagi
      ...(canSeeDrafts(u) ? {} : notDeclinedWhere),
    },
    include: { ministry: { include: { teamType: { select: { name: true, eventId: true } } } }, event: { include: { room: true, attendanceSummary: { select: { id: true } }, attendances: { select: { id: true }, take: 1 }, rehearsals: { where: { deletedAt: null }, include: { room: true }, orderBy: { seq: "asc" } } } } },
    orderBy: { event: { startsAt: "asc" } },
  });
  const swaps = await mySwapStates(u.tenantId, u.personId, seats.map((s) => s.id));
  const nums = await rehearsalNumbers(u.tenantId, seats.map((s) => s.eventId));
  const labels = await rehearsalTeamLabels(u.tenantId, seats.flatMap((s) => s.event.rehearsals));
  const nowDate = new Date();
  return {
    meetings: await myMeetings(u, from, to), // rapat kelompok yang saya ikuti dan saya diundang
    communityEvents: await myCommunityEvents(u, from, to, seats.map((s) => s.eventId)), // acara khusus komunitas saya
    items: seats.map((s) => ({
      assignmentId: s.id,
      swap: swaps.get(s.id) ?? null,
      // petugas kelompoknya masih draf: tampil dengan keterangan Draf dan pertanyaan bersedia (hanya bila akunnya ada, yaitu pemilik jadwal ini)
      staffDraft: !staffPublished(s.event, staffGroupOfTeam(s.ministry.teamType)),
      response: (s.response as "ACCEPTED" | "DECLINED" | null) ?? null,
      // boleh menekan "Minta pengganti": kursinya sendiri, ibadah terbit yang belum selesai, dan belum ada permintaan terbuka
      canSwap: staffPublished(s.event, staffGroupOfTeam(s.ministry.teamType)) && swaps.get(s.id)?.status !== "PENDING" && swapBlock({ eventStatus: s.event.status, eventKind: s.event.kind, endsAt: s.event.endsAt, seatPersonId: s.personId, requesterPersonId: u.personId }, nowDate) === null,
      eventId: s.eventId, number: s.event.number, title: s.event.title, status: s.event.status,
      startsAt: s.event.startsAt.toISOString(), endsAt: s.event.endsAt.toISOString(), room: s.event.room.name,
      isOnline: s.event.isOnline,
      // petugas acara online selalu boleh melihat tautannya (ia ditugaskan di acara itu)
      onlineUrl: s.event.isOnline ? safeOnlineUrl(s.event.id, s.event.onlineUrl) : null,
      role: seatName(s.ministry, s.ministry.teamType),
      // wajib latihan = ikut minimal satu sesi; belum ada sesi: ikut bawaan kursi (jadwalnya belum ditetapkan)
      rehearsalRequired: s.event.rehearsals.length ? s.event.rehearsals.some((r) => inSession(r, s.id)) : s.rehearsalRequired,
      attendanceMode: s.event.attendanceMode, colorKey: s.event.colorKey, marker: s.event.marker,
      canAttend: canRecordAttendance(u, s.event),
      // hanya sesi latihan yang mewajibkan kursi ini; catatan hasil dibaca peserta, ditulis Penjadwal atau PIC tim itu
      rehearsals: s.event.rehearsals.filter((r) => inSession(r, s.id)).map((r) => ({ id: r.id, seq: nums.get(r.id) ?? r.seq, startsAt: r.startsAt.toISOString(), endsAt: r.endsAt.toISOString(), room: r.room.name, note: r.note, rehKind: r.kind, teamLabel: labels.get(r.id) ?? "", participantIds: r.participantIds, resultNote: r.resultNote, canWriteResult: canWriteResultNote(u, r, [s]) })).sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    })),
  };
}


/** Id acara + id pasangannya (Ibadah Minggu 1 dan 2 di hari yang sama memakai template berpasangan). Id yang tidak ada → daftar kosong. */
async function eventWithPair(tenantId: string, id: string): Promise<string[]> {
  const e = await prisma.event.findFirst({ where: { id, tenantId, deletedAt: null }, select: { id: true, startsAt: true, template: { select: { name: true } } } });
  if (!e) return ["none"];
  if (!e.template) return [e.id];
  const near = await prisma.event.findMany({
    where: { tenantId, deletedAt: null, kind: "IBADAH", id: { not: e.id }, templateId: { not: null }, startsAt: { gte: new Date(e.startsAt.getTime() - 86400000), lte: new Date(e.startsAt.getTime() + 86400000) } },
    select: { id: true, startsAt: true, template: { select: { name: true } } },
  });
  const same = near.filter((x) => x.template && isSundayPair(e.template!.name, x.template.name) && localDay(x.startsAt) === localDay(e.startsAt));
  return [e.id, ...same.map((x) => x.id)];
}
const localDay = (d: Date) => localParts(d).date;

export type CalendarEventOption = { id: string; startsAt: string; title: string; first: string; last: string };
export type CalendarEventGroup = { key: string; label: string; items: CalendarEventOption[] };

/**
 * Pilihan untuk filter "Acara" di kalender: acara dikelompokkan menurut judul dasarnya (Ibadah Minggu 1 dan 2 jadi satu "Ibadah Minggu"),
 * tiap kelompok berisi tanggal-tanggalnya. `first` = tanggal paling awal (acara atau latihannya), `last` = tanggal acara.
 */
export async function calendarEventOptions(u: AuthUser): Promise<CalendarEventGroup[]> {
  const drafts = canSeeDrafts(u);
  const now = Date.now();
  const rows = await prisma.event.findMany({
    where: {
      tenantId: u.tenantId, deletedAt: null, kind: "IBADAH",
      status: drafts ? { not: "CANCELLED" } : "PUBLISHED",
      startsAt: { gte: new Date(now - 60 * 86400000), lte: new Date(now + 400 * 86400000) },
    },
    select: { id: true, title: true, startsAt: true, rehearsals: { where: { deletedAt: null }, select: { startsAt: true } } },
    orderBy: { startsAt: "asc" },
    take: 800,
  });
  const groups = new Map<string, CalendarEventGroup>();
  for (const e of rows) {
    const base = sundayBaseTitle(e.title);
    const g = groups.get(base.toLowerCase()) ?? { key: base.toLowerCase(), label: base, items: [] };
    groups.set(g.key, g);
    const day = localDay(e.startsAt);
    const first = [e.startsAt, ...e.rehearsals.map((r) => r.startsAt)].reduce((a, b) => (b < a ? b : a));
    const same = g.items.find((x) => localDay(new Date(x.startsAt)) === day);
    if (same) { if (localDay(first) < same.first) same.first = localDay(first); continue; } // Minggu 1 dan 2 di hari yang sama: satu pilihan
    g.items.push({ id: e.id, startsAt: e.startsAt.toISOString(), title: e.title, first: localDay(first), last: day });
  }
  return [...groups.values()].sort((a, b) => (a.items[0]?.startsAt ?? "").localeCompare(b.items[0]?.startsAt ?? ""));
}
