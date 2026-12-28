import { isEbmFixedTeam, requireEbmEdit } from "./ebmAccess";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { colorField, markerField } from "./eventLook";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { ApiError, badRequest, conflict, forbidden, notFound } from "./errors";
import { addMinutes, DATE_RE, localParts, TIME_RE, zonedToUtc } from "./time";
import { assertRoomFree, assertRoomUsable, bookRoom, promoteOrphanOverrides, releaseBookings, translateOverlap } from "./booking";
import { isSundayPair } from "./seatRules";
import { nextDocNumber } from "./docNumber";
import { creatorNames } from "./creators";
import { assertNotLocked, assertTransition, isEditable, isLockedByAge } from "./eventStatusFlow";
import { can, canSeeDraftEvents, requirePermission, requireTeamAccess, teamScope, type AuthUser } from "./rbac";
import { pageOf, pagingQuery, resolvePaging } from "./paging";
import { eventYears } from "./years";
import { afterResponse } from "./notify";
import { notifySeatChange } from "./eventNotify";
import { ensureExternalRoom } from "./venue";
import { ensureOnlineRoom, NOT_ONLINE, onlineFields, onlineView, prepareOnline } from "./online";
import { openOnlineUrl, openSpeaker } from "./meetingCrypto";
import { rehearsalNumbers, rehearsalTeamLabels } from "./rehearsalNumbers";
import { canReadResultNote, deleteRehearsal } from "./rehearsals";
import { audienceCommunityIds, audienceView, checkAudience } from "./audience";
import { staffGroupOfTeam, staffPublished, type StaffGroup } from "./staffPublish";
import { manageableGroups, peopleWithAccount } from "./staffAccess";

/** Teks opsional: kosong atau spasi saja = tidak ada (null). */
const optText = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));
export const THEME_MAX = 600;
export const PADUS_MAX = 200;

const seatSpec = z.object({ ministryId: z.string().uuid(), count: z.number().int().min(1).max(10).default(1), rehearsalRequired: z.boolean().optional() });

export const eventCreateBody = z.object({
  title: z.string().trim().min(1).max(120),
  date: z.string().regex(DATE_RE),
  startTime: z.string().regex(TIME_RE),
  durationMin: z.number().int().min(15).max(720).default(120),
  roomId: z.string().uuid().optional(), // wajib kecuali acara online atau di luar gereja
  venue: z.string().trim().max(80).optional(), // nama tempat bila acaranya di luar gedung gereja (tanpa roomId)
  ...onlineFields,
  audienceCommunityIds: audienceCommunityIds.optional(), // acara khusus komunitas; kosong = umum
  attendanceMode: z.enum(["COUNT", "NAMES"]).default("COUNT"),
  theme: optText(THEME_MAX), // tema ibadah (opsional)
  padus: optText(PADUS_MAX), // catatan paduan suara (opsional)
  colorKey: colorField.transform((v) => v ?? null), // warna pilihan; kosong = menurut jenis acara
  marker: markerField.transform((v) => v ?? null), // penanda tanggal untuk acara khusus; kosong = tanpa
  teamTypeIds: z.array(z.string().uuid()).default([]), // tim kosong tanpa kursi, mis. "Bagi roti & anggur"
  seats: z.array(seatSpec).default([]),
});

export const eventUpdateBody = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  date: z.string().regex(DATE_RE).optional(),
  startTime: z.string().regex(TIME_RE).optional(),
  durationMin: z.number().int().min(15).max(720).optional(),
  roomId: z.string().uuid().optional(),
  venue: z.string().trim().max(80).optional(), // pindah ke tempat di luar gereja; tidak dikirim = tidak diubah
  ...onlineFields,
  audienceCommunityIds: audienceCommunityIds.optional(), // tidak dikirim = tidak diubah; [] = jadikan acara umum
  attendanceMode: z.enum(["COUNT", "NAMES"]).optional(),
  theme: z.string().trim().max(THEME_MAX).nullish().transform((v) => (v === undefined ? undefined : v ? v : null)), // kosong = hapus tema
  padus: z.string().trim().max(PADUS_MAX).nullish().transform((v) => (v === undefined ? undefined : v ? v : null)),
  colorKey: colorField, // tidak dikirim = tidak diubah; null = kembali ke warna menurut jenis acara
  marker: markerField, // tidak dikirim = tidak diubah; null = hapus penanda
  /** true = tema dan catatan padus juga disalin ke Ibadah Minggu pasangan. Judul, waktu, dan ruangan tidak ikut. */
  alsoPair: z.boolean().optional(),
});

export const bandModeBody = z.object({ bandMode: z.enum(["BAND", "NO_BAND"]), alsoPair: z.boolean().optional() });

/** `alsoPair`: tambahkan juga di Ibadah Minggu pasangan (hari yang sama). */
export const seatBody = seatSpec.extend({ alsoPair: z.boolean().optional() });
export const teamBody = z.object({ teamTypeId: z.string().uuid(), alsoPair: z.boolean().optional() });

const include = {
  room: true,
  teams: { include: { teamType: true } },
  assignments: { include: { ministry: true, person: true }, orderBy: [{ sortOrder: "asc" }, { slotNo: "asc" }] },
  rehearsals: { where: { deletedAt: null }, include: { room: true }, orderBy: { seq: "asc" } },
} satisfies Prisma.EventInclude;
type EventFull = Prisma.EventGetPayload<{ include: typeof include }>;

export const toDto = (e: EventFull, nums: Map<string, number> = new Map(), labels: Map<string, string> = new Map(), readNote: (r: { participantIds: string[] }) => boolean = () => false) => ({
  id: e.id, number: e.number, title: e.title, status: e.status, attendanceMode: e.attendanceMode,
  isOnline: e.isOnline, theme: e.theme, padus: e.padus, colorKey: e.colorKey, marker: e.marker, bandMode: e.bandMode, locked: isLockedByAge(e.startsAt),
  startsAt: e.startsAt.toISOString(), endsAt: e.endsAt.toISOString(),
  durationMin: Math.round((e.endsAt.getTime() - e.startsAt.getTime()) / 60_000),
  room: { id: e.room.id, name: e.room.name, isExternal: e.room.isExternal },
  templateId: e.templateId,
  teams: e.teams.map((t) => ({ teamTypeId: t.teamTypeId, name: t.teamType.name, extra: !!t.teamType.eventId, committee: t.teamType.isCommittee && !t.teamType.eventId, group: staffGroupOfTeam(t.teamType) })), // extra = tim tambahan khusus acara ini; committee = tim panitia; group = kelompok yang menerbitkan petugasnya
  /** Petugas terbit per kelompok (waktu terbit; null = masih draf). Terpisah dari status acara. */
  staff: { TKI: e.staffTkiAt?.toISOString() ?? null, EBM: e.staffEbmAt?.toISOString() ?? null },
  seats: e.assignments.map((a) => ({
    id: a.id, teamTypeId: a.teamTypeId, ministryId: a.ministryId, ministryName: a.ministry.name, slotNo: a.slotNo,
    group: (staffGroupOfTeam(e.teams.find((t) => t.teamTypeId === a.teamTypeId)?.teamType ?? { name: "" })) as StaffGroup,
    response: null as "ACCEPTED" | "DECLINED" | null, hasAccount: false, // diisi getEvent bagi pengatur dan petugasnya sendiri
    label: a.slotNo > 1 || e.assignments.filter((x) => x.ministryId === a.ministryId).length > 1 ? `${a.ministry.name} ${a.slotNo}` : a.ministry.name,
    rehearsalRequired: a.rehearsalRequired, bandOnly: a.ministry.bandOnly,
    person: a.person ? { id: a.person.id, name: a.person.name, origin: a.person.origin, originChurch: a.person.originChurch } : null,
  })),
  rehearsals: e.rehearsals.map((r) => ({ id: r.id, seq: nums.get(r.id) ?? r.seq, startsAt: r.startsAt.toISOString(), endsAt: r.endsAt.toISOString(), room: { id: r.room.id, name: r.room.name, external: r.room.isExternal }, note: r.note, rehKind: r.kind, participantIds: r.participantIds, teamLabel: labels.get(r.id) ?? "", resultNote: readNote(r) ? r.resultNote : null })).sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
});

async function load(tenantId: string, id: string) {
  const e = await prisma.event.findFirst({ where: { id, tenantId, deletedAt: null, kind: "IBADAH" }, include });
  if (!e) throw notFound("Acara");
  return e;
}
/** Acara pasangan di hari yang sama (Ibadah Minggu 1 dan 2), lengkap dengan kursinya. Null bila tidak ada. */
export async function findPairEvent(tenantId: string, e: { id: string; templateId: string | null; startsAt: Date }) {
  if (!e.templateId) return null;
  const mine = await prisma.eventTemplate.findFirst({ where: { id: e.templateId, tenantId }, select: { name: true } });
  if (!mine) return null;
  const day = localParts(e.startsAt).date;
  const same = await prisma.event.findMany({
    where: { tenantId, deletedAt: null, kind: "IBADAH", status: { not: "CANCELLED" }, id: { not: e.id }, templateId: { not: null }, startsAt: { gte: zonedToUtc(day, "00:00"), lte: zonedToUtc(day, "23:59") } },
    include: { template: { select: { name: true } }, assignments: { select: { id: true, teamTypeId: true, ministryId: true, slotNo: true, personId: true } }, rehearsals: { where: { deletedAt: null }, select: { id: true } } },
    orderBy: { startsAt: "asc" },
  });
  return same.find((x) => x.template && isSundayPair(mine.name, x.template.name)) ?? null;
}
/** Untuk tombol "Isi dari ..." dan keterangan di halaman acara. */
async function pairOf(tenantId: string, e: EventFull) {
  const hit = await findPairEvent(tenantId, e);
  return hit ? { id: hit.id, number: hit.number, title: hit.title, startsAt: hit.startsAt.toISOString(), filled: hit.assignments.filter((a) => a.personId).length, sessions: hit.rehearsals.length, seats: hit.assignments.map((a) => ({ ministryId: a.ministryId, slotNo: a.slotNo, personId: a.personId })) } : null;
}

/**
 * Petugas kelompok yang masih draf hanya terlihat pengaturnya (penjadwal acara, penerbit kelompok itu) dan orang yang bertugas di kursi itu sendiri.
 * Bagi pengatur, tiap kursi juga membawa jawaban bersedia dan apakah petugasnya punya akun; bagi petugas hanya jawabannya sendiri.
 * Kursi yang ditolak petugasnya tidak lagi terlihat oleh petugas itu. Tanpa `viewer` (pemakaian internal) tidak ada yang disaring.
 */
async function viewStaff<D extends ReturnType<typeof toDto>>(e: EventFull, dto: D, viewer?: AuthUser): Promise<D & { canStaff: StaffGroup[] }> {
  if (!viewer) return { ...dto, canStaff: [] };
  const canStaff = await manageableGroups(viewer);
  const seeAll = (g: StaffGroup) => can(viewer, "event.write") || canStaff.includes(g);
  const accounts = await peopleWithAccount(e.tenantId, dto.seats.flatMap((s) => (s.person ? [s.person.id] : [])));
  const resp = new Map(e.assignments.map((a) => [a.id, a.response as "ACCEPTED" | "DECLINED" | null]));
  const seats = dto.seats.flatMap((s) => {
    const mine = !!viewer.personId && s.person?.id === viewer.personId;
    if (seeAll(s.group)) return [{ ...s, response: resp.get(s.id) ?? null, hasAccount: !!s.person && accounts.has(s.person.id) }];
    if (staffPublished(e, s.group)) return [s];
    if (mine && resp.get(s.id) !== "DECLINED") return [{ ...s, response: resp.get(s.id) ?? null }];
    return [];
  });
  return { ...dto, seats, canStaff };
}

/** `viewer` menentukan apakah tautan online ikut terisi (hanya bila ia berhak); tanpa viewer tautan kosong. */
export const getEvent = async (tenantId: string, id: string, viewer?: AuthUser) => {
  const e = await load(tenantId, id);
  const [names, pair, online, audience] = await Promise.all([creatorNames([e.createdById]), pairOf(tenantId, e), onlineView(tenantId, viewer, e, e.assignments.map((a) => a.personId)), audienceView(tenantId, e.audienceCommunityIds)]);
  const [nums, labels] = await Promise.all([rehearsalNumbers(tenantId, [e.id]), rehearsalTeamLabels(tenantId, e.rehearsals)]);
  const dto = toDto(e, nums, labels, (r) => !!viewer && canReadResultNote(viewer, r, e.assignments));
  return { ...(await viewStaff(e, dto, viewer)), online, audience, createdBy: (e.createdById && names.get(e.createdById)) || null, createdAt: e.createdAt.toISOString(), pair };
};

/** Kehadiran yang sudah tercatat untuk acara ini (null bila belum ada). Mode "jumlah": angka dan catatan; mode "per nama": jumlah yang hadir. */
export async function attendanceBrief(eventId: string) {
  const e = await prisma.event.findUnique({ where: { id: eventId }, select: { attendanceMode: true } });
  if (!e) return null;
  if (e.attendanceMode === "COUNT") {
    const s = await prisma.eventAttendanceSummary.findUnique({ where: { eventId } });
    return s ? { mode: "COUNT" as const, total: s.total, note: s.note, recordedAt: s.recordedAt.toISOString() } : null;
  }
  const count = await prisma.eventAttendance.count({ where: { eventId } });
  return count > 0 ? { mode: "NAMES" as const, total: count, note: null, recordedAt: null } : null;
}

export async function loadEditable(tenantId: string, id: string) {
  const e = await load(tenantId, id);
  if (!isEditable(e.status)) throw conflict("Acara yang sudah dibatalkan tidak bisa diubah.");
  assertNotLocked(e.startsAt);
  return e;
}

export const eventListQuery = z.object({
  from: z.string().regex(DATE_RE).optional(),
  to: z.string().regex(DATE_RE).optional(),
  status: z.enum(["DRAFT", "PUBLISHED", "CANCELLED"]).optional(),
  templateId: z.union([z.string().uuid(), z.literal("NONE")]).optional(), // NONE = acara satu kali (bukan dari template)
  roomId: z.string().uuid().optional(), // ruangan acara, atau ruangan salah satu sesi latihannya
  rehearsal: z.enum(["YES", "NO"]).optional(), // sudah / belum punya sesi latihan
  search: z.string().trim().max(80).optional(),
  order: z.enum(["asc", "desc"]).default("asc"),
  ...pagingQuery,
});

/**
 * Id acara yang usulan lagunya sedang menunggu persetujuan Penjadwal (yang akan datang, sama seperti angka di menu). Ibadah Minggu 1 dan 2
 * berbagi satu usulan, jadi keduanya ikut dihitung.
 */
async function proposalEventIds(tenantId: string): Promise<Set<string>> {
  const props = await prisma.setlistProposal.findMany({
    where: { tenantId, status: "SUBMITTED", event: { deletedAt: null, status: { not: "CANCELLED" }, endsAt: { gte: new Date() } } },
    select: { eventId: true, event: { select: { startsAt: true, template: { select: { name: true } } } } },
  });
  const ids = new Set(props.map((p) => p.eventId));
  if (!props.length) return ids;
  const days = [...new Set(props.map((p) => localParts(p.event.startsAt).date))];
  const same = await prisma.event.findMany({
    where: { tenantId, deletedAt: null, kind: "IBADAH", status: { not: "CANCELLED" }, templateId: { not: null }, OR: days.map((d) => ({ startsAt: { gte: zonedToUtc(d, "00:00"), lte: zonedToUtc(d, "23:59") } })) },
    select: { id: true, startsAt: true, template: { select: { name: true } } },
  });
  for (const p of props) {
    const day = localParts(p.event.startsAt).date;
    if (!p.event.template) continue;
    for (const e of same) if (e.template && localParts(e.startsAt).date === day && isSundayPair(p.event.template.name, e.template.name)) ids.add(e.id);
  }
  return ids;
}

/** Daftar acara ibadah berhalaman, lengkap dengan sesi latihan yang sudah dibentuk dan pilihan filter. `withProposals` (Penjadwal): tandai acara yang usulan lagunya menunggu. */
export async function listEvents(tenantId: string, q: z.infer<typeof eventListQuery>, seeDrafts = true, withProposals = false, committee?: { ids: string[]; only: boolean }) {
  const pg = resolvePaging(q);
  const draftIds = !seeDrafts ? committee?.ids ?? [] : []; // panitia melihat draf acaranya sendiri
  if (!seeDrafts && q.status === "DRAFT" && !draftIds.length) return { ...pageOf([], 0, pg), options: { templates: [], rooms: [], years: [] } }; // draf tidak untuk Admin Tim
  const and: Prisma.EventWhereInput[] = [];
  const pending = withProposals ? await proposalEventIds(tenantId) : null;
  if (committee?.only) and.push({ id: { in: committee.ids } }); // hanya panitia: acaranya saja
  if (q.roomId) and.push({ OR: [{ roomId: q.roomId }, { rehearsals: { some: { roomId: q.roomId, deletedAt: null } } }] });
  if (q.search) and.push({ OR: [{ title: { contains: q.search, mode: "insensitive" } }, { number: { contains: q.search, mode: "insensitive" } }] });
  const where: Prisma.EventWhereInput = {
    tenantId, deletedAt: null, kind: "IBADAH",
    ...(q.status === "DRAFT" && !seeDrafts ? { status: "DRAFT", id: { in: draftIds } }
      : q.status ? { status: q.status }
      : seeDrafts ? {}
      : draftIds.length ? { OR: [{ status: { not: "DRAFT" } }, { id: { in: draftIds } }] } : { status: { not: "DRAFT" } }),
    ...(q.templateId ? { templateId: q.templateId === "NONE" ? null : q.templateId } : {}),
    ...(q.rehearsal === "YES" ? { rehearsals: { some: { deletedAt: null } } } : {}),
    ...(q.rehearsal === "NO" ? { rehearsals: { none: { deletedAt: null } } } : {}),
    ...(q.from || q.to ? { startsAt: { ...(q.from ? { gte: zonedToUtc(q.from, "00:00") } : {}), ...(q.to ? { lte: zonedToUtc(q.to, "23:59") } : {}) } } : {}),
    ...(and.length ? { AND: and } : {}),
  };
  const [total, rows, templates, rooms, years] = await Promise.all([
    prisma.event.count({ where }),
    prisma.event.findMany({
      where,
      include: {
        room: true, template: { select: { name: true } }, teams: { select: { teamTypeId: true } },
        assignments: { select: { personId: true } },
        rehearsals: { where: { deletedAt: null }, include: { room: true }, orderBy: { seq: "asc" } },
      },
      orderBy: { startsAt: q.order },
      skip: pg.skip, take: pg.take,
    }),
    prisma.eventTemplate.findMany({ where: { tenantId, deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.room.findMany({ where: { tenantId, deletedAt: null, isOnline: false, isExternal: false }, orderBy: [{ floor: { sort: "asc", nulls: "last" } }, { name: "asc" }], select: { id: true, name: true, floor: true } }),
    eventYears(tenantId, "IBADAH"),
  ]);
  const [names, nums, labels] = await Promise.all([creatorNames(rows.map((e) => e.createdById)), rehearsalNumbers(tenantId, rows.map((e) => e.id)), rehearsalTeamLabels(tenantId, rows.flatMap((e) => e.rehearsals))]);
  const items = rows.map((e) => ({
    id: e.id, number: e.number, title: e.title, status: e.status, colorKey: e.colorKey, startsAt: e.startsAt.toISOString(), endsAt: e.endsAt.toISOString(),
    templateId: e.templateId, templateName: e.template?.name ?? null,
    createdBy: (e.createdById && names.get(e.createdById)) || null,
    isOnline: e.isOnline,
    songProposal: pending?.has(e.id) ?? false, // usulan lagu dari Liturgos/WL menunggu persetujuan
    teamTypeIds: e.teams.map((t) => t.teamTypeId), // dipakai daftar untuk menyembunyikan tombol buka bagi Admin Tim yang acaranya bukan untuk timnya
    room: { id: e.room.id, name: e.room.name, floor: e.room.floor },
    seatsTotal: e.assignments.length, seatsFilled: e.assignments.filter((a) => a.personId).length,
    rehearsals: e.rehearsals.map((r) => ({ id: r.id, seq: nums.get(r.id) ?? r.seq, startsAt: r.startsAt.toISOString(), endsAt: r.endsAt.toISOString(), room: { id: r.room.id, name: r.room.name, floor: r.room.floor }, note: r.note, teamLabel: labels.get(r.id) ?? "" })).sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
  }));
  return { ...pageOf(items, total, pg), options: { templates, rooms, years } };
}

async function expandSeats(tenantId: string, seats: z.infer<typeof seatSpec>[], online = false) {
  const ids = seats.map((s) => s.ministryId);
  if (new Set(ids).size !== ids.length) throw badRequest("Satu posisi cukup satu baris; pakai count untuk jumlah kursi.");
  const ms = await prisma.ministry.findMany({ where: { id: { in: ids }, tenantId, deletedAt: null } });
  if (ms.length !== ids.length) throw badRequest("Ada posisi pelayanan yang tidak valid.");
  const byId = new Map(ms.map((m) => [m.id, m]));
  return seats.flatMap((s) => {
    const m = byId.get(s.ministryId)!;
    return Array.from({ length: s.count }, (_, i) => ({ ministryId: m.id, teamTypeId: m.teamTypeId, slotNo: i + 1, rehearsalRequired: online ? false : s.rehearsalRequired ?? m.rehearsalRequiredDefault })); // acara online tanpa latihan
  });
}

/** Acara satu kali (tidak dari template). */
export async function createEvent(u: AuthUser, b: z.infer<typeof eventCreateBody>) {
  const startsAt = zonedToUtc(b.date, b.startTime);
  const endsAt = addMinutes(startsAt, b.durationMin);
  // acara online: ruangan maya, tanpa cek bentrok dan tanpa pemesanan ruangan
  const online = !!b.online;
  const external = !online && !!b.venue?.trim(); // di luar gedung gereja: tempat bernama, tanpa cek bentrok dan tanpa pemesanan
  if (!online && !external && !b.roomId) throw badRequest("Pilih ruangan.");
  const roomId = online ? await ensureOnlineRoom(prisma, u.tenantId) : external ? await ensureExternalRoom(prisma, u.tenantId, b.venue!) : b.roomId!;
  if (!online && !external) {
    await assertRoomUsable(u.tenantId, roomId);
    await assertRoomFree(u.tenantId, roomId, startsAt, endsAt);
  }
  const seats = await expandSeats(u.tenantId, b.seats, online);
  const teamIds = [...new Set([...b.teamTypeIds, ...seats.map((s) => s.teamTypeId)])];
  if (teamIds.length && (await prisma.teamType.count({ where: { id: { in: teamIds }, tenantId: u.tenantId, deletedAt: null } })) !== teamIds.length) throw badRequest("Ada tim yang tidak valid.");

  const number = await nextDocNumber(u.tenantId, "EV", startsAt);
  const id = randomUUID(); // id dibuat dulu karena tautan online disegel dengan id acara
  const onl = await prepareOnline(u.tenantId, id, b, "IBADAH");
  const audience = await checkAudience(u.tenantId, b.audienceCommunityIds ?? []);
  const created = await translateOverlap(() =>
    prisma.$transaction(async (tx) => {
      const e = await tx.event.create({
        data: {
          id, ...(onl ?? {}), audienceCommunityIds: audience,
          tenantId: u.tenantId, number, title: b.title, startsAt, endsAt, roomId, status: "DRAFT", attendanceMode: b.attendanceMode, theme: b.theme, padus: online ? null : b.padus, colorKey: b.colorKey, marker: b.marker, createdById: u.userId,
          teams: { create: teamIds.map((teamTypeId) => ({ teamTypeId })) },
          assignments: { create: seats.map((s, i) => ({ tenantId: u.tenantId, ...s, sortOrder: i })) },
        },
      });
      if (!online && !external) await bookRoom(tx, { tenantId: u.tenantId, roomId, startsAt, endsAt, sourceType: "EVENT", sourceId: e.id });
      return e;
    }),
  );
  return getEvent(u.tenantId, created.id, u);
}

/** Ubah judul, tema, catatan padus, waktu, ruangan, atau mode kehadiran. Pemakaian ruangan dan orang ikut dipindah. */
export async function updateEvent(u: AuthUser, id: string, b: z.infer<typeof eventUpdateBody>) {
  const cur = await loadEditable(u.tenantId, id);

  const was = localParts(cur.startsAt);
  const curDuration = Math.round((cur.endsAt.getTime() - cur.startsAt.getTime()) / 60_000);
  const startsAt = zonedToUtc(b.date ?? was.date, b.startTime ?? was.time);
  const endsAt = addMinutes(startsAt, b.durationMin ?? curDuration);
  // online/offline: online memakai ruangan maya tanpa pemesanan; kembali ke offline wajib memilih ruangan fisik
  const willBeOnline = b.online ?? cur.isOnline;
  if (!willBeOnline && cur.isOnline && !b.roomId && !b.venue?.trim()) throw badRequest("Acara tidak lagi online: pilih ruangannya.");
  const venueGiven = !willBeOnline && !!b.venue?.trim(); // pindah (atau tetap) di tempat luar gereja
  const roomId = willBeOnline ? await ensureOnlineRoom(prisma, u.tenantId) : venueGiven ? await ensureExternalRoom(prisma, u.tenantId, b.venue!) : (b.roomId ?? cur.roomId);
  const willBeExternal = !willBeOnline && (venueGiven || (!b.roomId && cur.room.isExternal));
  const timeChanged = startsAt.getTime() !== cur.startsAt.getTime() || endsAt.getTime() !== cur.endsAt.getTime();
  const roomChanged = roomId !== cur.roomId;
  // online baru, atau tautan/pembicara/penerima diubah: isian divalidasi dan disegel. Acara yang sudah online dan hanya diubah jamnya tidak perlu mengirim ulang.
  const onl = willBeOnline && (b.online || b.onlineUrl !== undefined || b.speakerPersonId !== undefined || b.speakerName !== undefined || b.onlineCommunityIds !== undefined || b.onlineReminder !== undefined)
    ? await prepareOnline(u.tenantId, id, {
        online: true,
        onlineUrl: b.onlineUrl !== undefined ? b.onlineUrl : cur.onlineUrl ? openOnlineUrl(id, cur.onlineUrl) : null,
        ...(b.speakerPersonId !== undefined || b.speakerName !== undefined
          ? { speakerPersonId: b.speakerPersonId ?? null, speakerName: b.speakerName ?? null }
          : { speakerPersonId: cur.speakerPersonId, speakerName: cur.speakerName ? openSpeaker(id, cur.speakerName) : null }),
        onlineCommunityIds: b.onlineCommunityIds ?? cur.onlineCommunityIds,
        onlineReminder: b.onlineReminder ?? cur.onlineReminder,
      }, "IBADAH")
    : b.online === false ? NOT_ONLINE : undefined;

  const audience = b.audienceCommunityIds !== undefined ? await checkAudience(u.tenantId, b.audienceCommunityIds) : undefined;
  if (b.attendanceMode && b.attendanceMode !== cur.attendanceMode) {
    const [names, summary] = await Promise.all([prisma.eventAttendance.count({ where: { eventId: id } }), prisma.eventAttendanceSummary.count({ where: { eventId: id } })]);
    if (names + summary > 0) throw conflict("Mode kehadiran tidak bisa diganti karena data kehadiran sudah ada.");
  }
  // acara online tanpa sesi latihan: hapus dulu sesi latihan yang sudah ada sebelum menjadikannya online
  if (willBeOnline && !cur.isOnline && (await prisma.rehearsalSession.count({ where: { eventId: id, deletedAt: null } })) > 0) throw conflict("Acara ini punya sesi latihan. Online tidak memakai latihan: hapus sesi latihannya dulu.");
  if (roomChanged && !willBeOnline && !willBeExternal) await assertRoomUsable(u.tenantId, roomId);
  if ((timeChanged || roomChanged) && !willBeOnline && !willBeExternal) await assertRoomFree(u.tenantId, roomId, startsAt, endsAt, id);

  await translateOverlap(
    () =>
      prisma.$transaction(async (tx) => {
        await tx.event.update({ where: { id }, data: { title: b.title, attendanceMode: b.attendanceMode, theme: b.theme, padus: willBeOnline ? null : b.padus, ...(b.colorKey !== undefined ? { colorKey: b.colorKey } : {}), ...(b.marker !== undefined ? { marker: b.marker } : {}), startsAt, endsAt, roomId, ...(onl ?? {}), ...(audience !== undefined ? { audienceCommunityIds: audience } : {}) } });
        if (willBeOnline && !cur.isOnline) await tx.eventAssignment.updateMany({ where: { eventId: id, rehearsalRequired: true }, data: { rehearsalRequired: false } });
        if (timeChanged || roomChanged) {
          await releaseBookings(tx, { sourceType: "EVENT", sourceId: id, resourceType: "ROOM" });
          if (!willBeOnline && !willBeExternal) await bookRoom(tx, { tenantId: u.tenantId, roomId, startsAt, endsAt, sourceType: "EVENT", sourceId: id });
        }
        if (timeChanged) {
          // orang yang sudah dijadwalkan ikut pindah jam; bila ada yang bentrok, seluruh perubahan dibatalkan
          await tx.booking.updateMany({ where: { sourceType: "EVENT", sourceId: id, resourceType: "PERSON", deletedAt: null }, data: { startsAt, endsAt } });
        }
      }),
    "Waktu baru bentrok: ada pelayan di acara ini yang sudah terjadwal di tempat lain pada jam itu, atau ruangan terpakai.",
  );
  // tema dan padus juga ke Ibadah Minggu pasangan, bila diminta dan pasangannya masih bisa diubah
  if (b.alsoPair && (b.theme !== undefined || b.padus !== undefined)) {
    const pair = await findPairEvent(u.tenantId, cur);
    if (pair && isEditable(pair.status) && !isLockedByAge(pair.startsAt)) {
      await prisma.event.update({ where: { id: pair.id }, data: { theme: b.theme, padus: b.padus } });
    }
  }
  // warna Ibadah Minggu 1 dan 2 selalu sama: ikut ke pasangannya (hanya tampilan, jadi tidak terhalang masa kunci)
  if (b.colorKey !== undefined && b.colorKey !== cur.colorKey) {
    const pair = await findPairEvent(u.tenantId, cur);
    if (pair) await prisma.event.update({ where: { id: pair.id }, data: { colorKey: b.colorKey } });
  }
  return getEvent(u.tenantId, id, u);
}

/**
 * Band atau No Band. No Band: hanya keyboard/piano/PSR dan sejenisnya, jadi kursi posisi band (bass, gitar, drum, …) dihapus dari acara
 * (orangnya dilepas). Band: kursi posisi band dipulihkan dari template acara bila ada. Mengembalikan jumlah kursi yang dihapus/dipulihkan.
 */
/**
 * Boleh mengubah Band atau No Band? Superadmin dan Penjadwal (tanpa batas tim) boleh. Admin Tim hanya bila mengurus tim pemusik di luar EBM
 * (mis. Penatalayan); Admin Tim EBM hanya mengatur petugas EBM, tidak mengubah acaranya.
 */
export async function canChangeBandMode(u: AuthUser): Promise<boolean> {
  const scope = teamScope(u);
  if (scope === null) return true;
  const rows = await prisma.ministry.findMany({ where: { tenantId: u.tenantId, bandOnly: true, deletedAt: null, teamType: { eventId: null, deletedAt: null } }, select: { teamType: { select: { id: true, name: true } } } });
  return rows.some((m) => scope.includes(m.teamType.id) && !isEbmFixedTeam({ name: m.teamType.name, eventId: null }));
}

export async function setBandMode(u: AuthUser, id: string, mode: "BAND" | "NO_BAND") {
  const e = await loadEditable(u.tenantId, id);
  if (e.status === "DRAFT" && !canSeeDraftEvents(u)) throw notFound("Acara"); // draf belum untuk Admin Tim
  if (e.bandMode === mode) return { event: await getEvent(u.tenantId, id), removed: 0, restored: 0, released: [] as string[] };

  if (!(await canChangeBandMode(u))) throw forbidden("Band atau No Band diatur Penjadwal. Admin Tim EBM hanya mengatur petugas EBM.");

  let removed = 0, restored = 0;
  const released: string[] = [];
  if (mode === "NO_BAND") {
    const seats = e.assignments.filter((a) => a.ministry.bandOnly);
    await prisma.$transaction(async (tx) => {
      if (seats.length) {
        await releaseBookings(tx, { assignmentId: { in: seats.map((s) => s.id) } });
        await tx.eventAssignment.deleteMany({ where: { id: { in: seats.map((s) => s.id) } } });
        for (const pid of new Set(seats.map((s) => s.personId).filter((x): x is string => !!x))) await promoteOrphanOverrides(tx, u.tenantId, pid, id);
      }
      await tx.event.update({ where: { id }, data: { bandMode: "NO_BAND" } });
    });
    removed = seats.length;
    released.push(...seats.filter((s) => s.person).map((s) => `${s.ministry.name}: ${s.person!.name}`));
  } else {
    const slots = e.templateId
      ? await prisma.eventTemplateSlot.findMany({ where: { templateId: e.templateId, ministry: { bandOnly: true, deletedAt: null } }, include: { ministry: true }, orderBy: [{ ministryId: "asc" }, { slotNo: "asc" }] })
      : [];
    const have = new Set(e.assignments.map((a) => `${a.ministryId}:${a.slotNo}`));
    const missing = slots.filter((sl) => !have.has(`${sl.ministryId}:${sl.slotNo}`));
    await prisma.$transaction(async (tx) => {
      if (missing.length) {
        const order = await tx.eventAssignment.aggregate({ where: { eventId: id }, _max: { sortOrder: true } });
        let o = (order._max.sortOrder ?? -1) + 1;
        for (const t of new Set(missing.map((m) => m.ministry.teamTypeId))) {
          if (!(await tx.eventTeam.count({ where: { eventId: id, teamTypeId: t } }))) await tx.eventTeam.create({ data: { eventId: id, teamTypeId: t } });
        }
        await tx.eventAssignment.createMany({
          data: missing.map((sl) => ({ tenantId: u.tenantId, eventId: id, teamTypeId: sl.ministry.teamTypeId, ministryId: sl.ministryId, slotNo: sl.slotNo, sortOrder: o++, rehearsalRequired: e.isOnline ? false : sl.rehearsalRequired })),
        });
      }
      await tx.event.update({ where: { id }, data: { bandMode: "BAND" } });
    });
    restored = missing.length;
  }
  return { event: await getEvent(u.tenantId, id), removed, restored, released };
}

/** Ibadah Minggu pasangan yang masih bisa diubah (belum dibatalkan, belum lewat masa kunci); null bila tidak ada. */
async function editablePair(tenantId: string, e: { id: string; templateId: string | null; startsAt: Date }) {
  const pair = await findPairEvent(tenantId, e);
  return pair && isEditable(pair.status) && !isLockedByAge(pair.startsAt) ? pair : null;
}

/** Jalankan perubahan yang sama di acara pasangan; penolakan aturan dilaporkan sebagai catatan, tidak menggagalkan perubahan utama. */
async function onPair(pair: { title: string }, what: string, fn: () => Promise<unknown>): Promise<string[]> {
  try { await fn(); return [`${what} juga diubah di ${pair.title}.`]; }
  catch (err) { if (err instanceof ApiError) return [`Tidak ikut diubah di ${pair.title} (${what}): ${err.message}`]; throw err; }
}

/** `alsoPair`: tim yang sama ikut ditambahkan di Ibadah Minggu pasangan. */
export async function addTeam(u: AuthUser, eventId: string, teamTypeId: string, alsoPair = false) {
  const ev = await loadEditable(u.tenantId, eventId);
  requireTeamAccess(u, teamTypeId); // Admin Tim hanya menambahkan timnya sendiri
  if (!(await prisma.teamType.count({ where: { id: teamTypeId, tenantId: u.tenantId, deletedAt: null, eventId: null } }))) throw notFound("Tim"); // tim tambahan hanya lewat "Tim khusus acara"
  if (await prisma.eventTeam.count({ where: { eventId, teamTypeId } })) throw conflict("Tim ini sudah ada di acara.");
  await prisma.eventTeam.create({ data: { eventId, teamTypeId } });
  const warnings: string[] = [];
  if (alsoPair) {
    const pair = await editablePair(u.tenantId, ev);
    if (pair && !(await prisma.eventTeam.count({ where: { eventId: pair.id, teamTypeId } }))) {
      warnings.push(...(await onPair(pair, "Tim ditambahkan", () => prisma.eventTeam.create({ data: { eventId: pair.id, teamTypeId } }))));
    }
  }
  return { ...(await getEvent(u.tenantId, eventId)), warnings };
}

/**
 * Setelah tim dilepas dari acara: sesi latihan yang khusus untuk tim itu ikut dihapus (bila tim lain masih ada di sesi, hanya tim itu yang dicabut),
 * dan tim tambahan (khusus acara ini) dihapus tuntas beserta posisinya karena tidak dipakai di mana pun lagi.
 */
async function cleanupRemovedTeam(u: AuthUser, eventId: string, teamTypeId: string) {
  const sessions = await prisma.rehearsalSession.findMany({ where: { eventId, deletedAt: null, teamTypeIds: { has: teamTypeId } }, select: { id: true, teamTypeIds: true } });
  for (const s of sessions) {
    const rest = s.teamTypeIds.filter((t) => t !== teamTypeId);
    if (rest.length) await prisma.rehearsalSession.update({ where: { id: s.id }, data: { teamTypeIds: rest } });
    else await deleteRehearsal(u, eventId, s.id); // sesi itu hanya untuk tim yang dihapus
  }
  const tt = await prisma.teamType.findFirst({ where: { id: teamTypeId, tenantId: u.tenantId }, select: { eventId: true } });
  if (tt?.eventId === eventId) {
    await prisma.ministry.deleteMany({ where: { teamTypeId } });
    await prisma.teamType.delete({ where: { id: teamTypeId } });
  }
}

/** Hapus tim dari acara beserta semua kursinya; pemakaian orang di kursi itu dilepas. */
export async function removeTeam(u: AuthUser, eventId: string, teamTypeId: string, alsoPair = false) {
  requirePermission(u, "event.write"); // menghapus seluruh tim hanya untuk Penjadwal
  const ev = await loadEditable(u.tenantId, eventId);
  const tt = await prisma.teamType.findFirst({ where: { id: teamTypeId, tenantId: u.tenantId }, select: { id: true, name: true, eventId: true } });
  if (tt) await requireEbmEdit(u, tt); // tim EBM: Penjadwal hanya melihat
  if (tt && !isEbmFixedTeam(tt)) requireTeamAccess(u, tt.id); // Admin Tim hanya menghapus timnya sendiri
  const seats = await prisma.eventAssignment.findMany({ where: { eventId, teamTypeId }, select: { id: true, ministryId: true, slotNo: true, personId: true } });
  await prisma.$transaction(async (tx) => {
    if (seats.length) await releaseBookings(tx, { assignmentId: { in: seats.map((s) => s.id) } });
    await tx.eventAssignment.deleteMany({ where: { eventId, teamTypeId } });
    await tx.eventTeam.deleteMany({ where: { eventId, teamTypeId } });
    for (const pid of new Set(seats.map((s) => s.personId).filter((x): x is string => !!x))) await promoteOrphanOverrides(tx, u.tenantId, pid, eventId);
  });
  await cleanupRemovedTeam(u, eventId, teamTypeId);
  const warnings: string[] = [];
  if (alsoPair) {
    const pair = await editablePair(u.tenantId, ev);
    if (pair) {
      // hanya dihapus bila isi tim di sana sama persis dengan yang baru dihapus di sini (posisi dan orangnya)
      const key = (a: { ministryId: string; slotNo: number; personId: string | null }) => `${a.ministryId}:${a.slotNo}:${a.personId ?? ""}`;
      const mine = seats.map(key).sort().join("|");
      const theirs = pair.assignments.filter((a) => a.teamTypeId === teamTypeId).map(key).sort().join("|");
      if (mine === theirs) warnings.push(...(await onPair(pair, "Tim dihapus", () => removeTeam(u, pair.id, teamTypeId))));
      else warnings.push(`Tim tidak dihapus di ${pair.title} karena posisi atau orangnya sudah berbeda dari di sini.`);
    }
  }
  return { ...(await getEvent(u.tenantId, eventId)), warnings };
}

/** Buat kursi baru (nomor kursi lanjut dari yang terakhir) di satu acara. Tim induknya otomatis ikut ditambahkan. */
export async function createSeats(tenantId: string, ev: { id: string; isOnline: boolean; bandMode: string }, m: { id: string; name: string; teamTypeId: string; bandOnly: boolean; rehearsalRequiredDefault: boolean }, count: number, rehearsalRequired?: boolean) {
  if (m.bandOnly && ev.bandMode === "NO_BAND") throw conflict(`Ibadah ini No Band, jadi posisi ${m.name} tidak dipakai. Ubah ke Band dulu bila perlu.`);
  await prisma.$transaction(async (tx) => {
    const last = await tx.eventAssignment.aggregate({ where: { eventId: ev.id, ministryId: m.id }, _max: { slotNo: true } });
    const order = await tx.eventAssignment.aggregate({ where: { eventId: ev.id }, _max: { sortOrder: true } });
    const start = (last._max.slotNo ?? 0) + 1;
    const o = (order._max.sortOrder ?? -1) + 1;
    if (!(await tx.eventTeam.count({ where: { eventId: ev.id, teamTypeId: m.teamTypeId } }))) await tx.eventTeam.create({ data: { eventId: ev.id, teamTypeId: m.teamTypeId } });
    await tx.eventAssignment.createMany({
      data: Array.from({ length: count }, (_, i) => ({
        tenantId, eventId: ev.id, teamTypeId: m.teamTypeId, ministryId: m.id, slotNo: start + i, sortOrder: o + i, rehearsalRequired: ev.isOnline ? false : rehearsalRequired ?? m.rehearsalRequiredDefault,
      })),
    });
    // posisi yang wajib latihan secara bawaan (mis. Soundman) langsung ikut semua sesi latihan yang sudah ada; bisa diubah per sesi
    if (!ev.isOnline) {
      const required = !!(rehearsalRequired ?? m.rehearsalRequiredDefault);
      const all = await tx.rehearsalSession.findMany({ where: { eventId: ev.id, deletedAt: null }, select: { id: true, kind: true } });
      const sessions = all.filter((x) => required || x.kind !== "LATIHAN"); // gladi: semua petugas wajib, termasuk kursi baru
      if (sessions.length) {
        const made = await tx.eventAssignment.findMany({ where: { eventId: ev.id, ministryId: m.id, slotNo: { gte: start, lt: start + count } }, select: { id: true } });
        for (const x of sessions) await tx.rehearsalSession.update({ where: { id: x.id }, data: { participantIds: { push: made.map((y) => y.id) } } });
      }
    }
  });
}

/** Tambah kursi (mis. Gitar 2). Tim induknya otomatis ikut ditambahkan ke acara. `alsoPair`: posisi yang sama ikut ditambahkan di Ibadah Minggu pasangan. */
/**
 * Menambah atau menghapus posisi di acara: Penjadwal (event.write) untuk semua tim, kecuali tim EBM yang diatur Admin Tim Petugas EBM (Penjadwal hanya melihat).
 * Tim EBM diatur Admin Tim Petugas EBM dan Superadmin; acara yang masih draf belum terlihat oleh yang bukan Penjadwal.
 */
async function requireSeatEdit(u: AuthUser, ev: { status: string }, team: { id: string; name: string; eventId: string | null }) {
  if (isEbmFixedTeam(team)) {
    await requireEbmEdit(u, team);
    if (ev.status === "DRAFT" && !canSeeDraftEvents(u)) throw notFound("Acara");
    return;
  }
  requirePermission(u, "event.write");
  requireTeamAccess(u, team.id); // Admin Tim hanya mengubah posisi di timnya sendiri
}

export async function addSeats(u: AuthUser, eventId: string, b: z.infer<typeof seatBody>) {
  const ev = await loadEditable(u.tenantId, eventId);
  const m = await prisma.ministry.findFirst({ where: { id: b.ministryId, tenantId: u.tenantId, deletedAt: null, teamType: { OR: [{ eventId: null }, { eventId }] } }, include: { teamType: true } });
  if (!m) throw notFound("Posisi pelayanan");
  await requireSeatEdit(u, ev, m.teamType);
  await createSeats(u.tenantId, ev, m, b.count, b.rehearsalRequired);
  const warnings: string[] = [];
  if (b.alsoPair) {
    const pair = await editablePair(u.tenantId, ev);
    if (pair) warnings.push(...(await onPair(pair, `Posisi ${m.name} ditambahkan`, () => createSeats(u.tenantId, pair, m, b.count, b.rehearsalRequired))));
  }
  return { ...(await getEvent(u.tenantId, eventId)), warnings };
}

/** `alsoPair`: kursi yang sama (posisi dan nomor) di Ibadah Minggu pasangan ikut dihapus, hanya bila isinya sama dengan kursi ini. */
export async function removeSeat(u: AuthUser, eventId: string, assignmentId: string, alsoPair = false) {
  const ev = await loadEditable(u.tenantId, eventId);
  const seat = await prisma.eventAssignment.findFirst({ where: { id: assignmentId, eventId, tenantId: u.tenantId }, include: { ministry: { include: { teamType: true } } } });
  if (!seat) throw notFound("Kursi");
  await requireSeatEdit(u, ev, seat.ministry.teamType);
  await prisma.$transaction(async (tx) => {
    await releaseBookings(tx, { assignmentId });
    await tx.eventAssignment.delete({ where: { id: assignmentId } });
    if (seat.personId) await promoteOrphanOverrides(tx, u.tenantId, seat.personId, eventId);
  });
  const gone = seat.personId;
  if (gone && ev.status === "PUBLISHED" && ev.endsAt.getTime() > Date.now()) afterResponse(() => notifySeatChange(u.tenantId, eventId, { removed: { personId: gone, ministryId: seat.ministryId } }));
  const warnings: string[] = [];
  if (alsoPair) {
    const pair = await editablePair(u.tenantId, ev);
    const twin = pair?.assignments.find((a) => a.ministryId === seat.ministryId && a.slotNo === seat.slotNo);
    if (pair && twin) {
      if (twin.personId === seat.personId) warnings.push(...(await onPair(pair, "Posisi dihapus", () => removeSeat(u, pair.id, twin.id))));
      else warnings.push(`Posisi tidak dihapus di ${pair.title} karena orangnya sudah berbeda dari di sini.`);
    }
  }
  return { ...(await getEvent(u.tenantId, eventId)), warnings };
}

export { assertTransition };
