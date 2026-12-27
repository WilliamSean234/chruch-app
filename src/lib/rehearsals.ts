import { ensureExternalRoom } from "./venue";
import { requireSeatTeam } from "./ebmAccess";
import { z } from "zod";
import { rehearsalNumbers } from "./rehearsalNumbers";
import { prisma } from "./prisma";
import { ApiError, badRequest, conflict, notFound } from "./errors";
import { addMinutes, DATE_RE, localParts, TIME_RE, zonedToUtc } from "./time";
import { assertRoomFree, assertRoomUsable, bookRoom, personConflicts, promoteOrphanOverrides, rangesOverlap, releaseBookings, translateOverlap, type PersonConflict, type Range } from "./booking";
import { assertNotLocked, isEditable, isLockedByAge } from "./eventStatusFlow";
import { findPairEvent } from "./events";
import { inSession, isTwinSlot, rehearsalLimit, rehearsalTimingError } from "./rehearsalRules";
import { rehearsalTeamLabels } from "./rehearsalNumbers";
import { audit } from "./audit";
import { afterResponse } from "./notify";
import { isPic } from "./seatRules";
import { can, canSeeDraftEvents, requirePermission, teamScope, type AuthUser } from "./rbac";

const overrideSchema = z.object({ reason: z.string().trim().min(5, "Alasan override minimal 5 karakter").max(300) }).optional();

export const rehearsalBody = z.object({
  date: z.string().regex(DATE_RE),
  startTime: z.string().regex(TIME_RE),
  durationMin: z.number().int().min(15).max(480).default(120),
  roomId: z.string().uuid().optional(), // ruangan gereja; kosong bila memakai `venue`
  venue: z.string().trim().max(80).optional(), // nama tempat bila latihan di luar gedung gereja (tanpa roomId)
  note: z.string().trim().max(200).nullish(),
  kind: z.enum(["LATIHAN", "GLADI_KOTOR", "GLADI_BERSIH"]).optional(), // jenis sesi; gladi = semua petugas wajib ikut. Tidak dikirim = latihan (saat membuat) atau tidak diubah
  /** Kursi (peserta) yang wajib hadir di sesi ini. Saat membuat: tidak dikirim = kursi bawaan "wajib latihan" (mis. Soundman). Saat mengubah: tidak dikirim = tidak diubah. */
  assignmentIds: z.array(z.string().uuid()).max(300).optional(),
  override: overrideSchema,
});
export const resultNoteBody = z.object({ note: z.string().trim().max(1000).nullish() });
export const rehearsalPatch = rehearsalBody.partial({ date: true, startTime: true, durationMin: true, roomId: true });

/** Ruangan latihan: tempat di luar gereja (venue, dibuat bila belum ada) atau ruangan gereja. Di luar gereja tidak dicek bentrok dan tidak dipesan. */
async function pickRoom(tenantId: string, b: { roomId?: string; venue?: string }, fallbackRoomId?: string): Promise<{ roomId: string; external: boolean }> {
  if (b.venue?.trim()) return { roomId: await ensureExternalRoom(prisma, tenantId, b.venue), external: true };
  const id = b.roomId ?? fallbackRoomId;
  if (!id) throw badRequest("Pilih ruangan.");
  const room = await prisma.room.findFirst({ where: { id, tenantId }, select: { isExternal: true } });
  return { roomId: id, external: !!room?.isExternal };
}

async function loadEvent(tenantId: string, eventId: string) {
  const e = await prisma.event.findFirst({ where: { id: eventId, tenantId, deletedAt: null, kind: "IBADAH" } });
  if (!e) throw notFound("Acara");
  if (!isEditable(e.status)) throw conflict("Acara yang sudah dibatalkan tidak bisa diubah.");
  if (e.isOnline) throw conflict("Acara online tidak memakai sesi latihan.");
  assertNotLocked(e.startsAt);
  return e;
}

const fmtLocal = (d: Date) =>
  new Intl.DateTimeFormat("id-ID", { timeZone: process.env.APP_TIMEZONE ?? "Asia/Jakarta", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);

type EvLite = { id: string; templateId: string | null; startsAt: Date };

/**
 * Ibadah Minggu 1 dan 2 di hari yang sama memakai latihan yang sama, jadi satu sesi latihan dibuat sekali dan otomatis ada di keduanya
 * ("kembar": jam dan ruangan sama). Ruangan hanya dipesan oleh satu sesi; peserta wajib dari kedua acara dikunci jamnya.
 * `usable` = acara pasangan masih bisa diubah (tidak batal dan belum terkunci); bila tidak, latihannya tidak disentuh.
 */
async function pairFor(tenantId: string, ev: EvLite) {
  const pair = await findPairEvent(tenantId, ev);
  if (!pair) return null;
  const usable = isEditable(pair.status) && !isLockedByAge(pair.startsAt);
  const sessions = await prisma.rehearsalSession.findMany({ where: { eventId: pair.id, deletedAt: null }, orderBy: { seq: "asc" } });
  return { id: pair.id, title: pair.title, startsAt: pair.startsAt, usable, sessions };
}

/** Sesi latihan acara ini yang punya kembaran di acara pasangan: id sesi → id kembarannya. Dipakai agar latihan yang sama tidak dianggap bentrok. */
export async function twinInfo(tenantId: string, ev: EvLite, seatId?: string): Promise<{ pairId: string | null; twins: Map<string, string> }> {
  const pair = await pairFor(tenantId, ev);
  const twins = new Map<string, string>();
  if (!pair) return { pairId: null, twins };
  // `seatId`: hanya sesi yang mewajibkan kursi itu (kursi yang tidak wajib tidak ikut sesi tersebut)
  const mine = (await prisma.rehearsalSession.findMany({ where: { eventId: ev.id, deletedAt: null } })).filter((m) => !seatId || inSession(m, seatId));
  for (const m of mine) { const t = pair.sessions.find((x) => isTwinSlot(m, x)); if (t) twins.set(m.id, t.id); }
  return { pairId: pair.id, twins };
}

const seatLabel = (s: { ministry: { name: string }; slotNo: number }, all: { ministryId: string }[], id: string) =>
  all.filter((x) => x.ministryId === id).length > 1 ? `${s.ministry.name} ${s.slotNo}` : s.ministry.name;

/** Sesi latihan dan daftar peserta. Peserta = semua yang terjadwal di acara; siapa yang wajib hadir ditentukan per sesi (`participantIds`). */
export async function listRehearsals(tenantId: string, eventId: string, viewer?: AuthUser) {
  const ev = await prisma.event.findFirst({ where: { id: eventId, tenantId, deletedAt: null, kind: "IBADAH" } });
  if (!ev) throw notFound("Acara");
  const [sessions, seats] = await Promise.all([
    prisma.rehearsalSession.findMany({ where: { eventId, deletedAt: null }, include: { room: true }, orderBy: { seq: "asc" } }),
    prisma.eventAssignment.findMany({ where: { eventId }, include: { ministry: true, person: true }, orderBy: [{ sortOrder: "asc" }, { slotNo: "asc" }] }),
  ]);
  const tw = sessions.length ? await twinInfo(tenantId, ev) : { pairId: null, twins: new Map<string, string>() };
  const [nums, labels] = await Promise.all([rehearsalNumbers(tenantId, [eventId]), rehearsalTeamLabels(tenantId, sessions)]);
  const seatIds = new Set(seats.map((x) => x.id));
  const writers = new Set(viewer ? sessions.filter((r) => canWriteResultNote(viewer, r, seats)).map((r) => r.id) : []);
  return {
    sessions: sessions.map((r) => ({
      id: r.id, seq: nums.get(r.id) ?? r.seq, startsAt: r.startsAt.toISOString(), endsAt: r.endsAt.toISOString(), room: { id: r.room.id, name: r.room.name, external: r.room.isExternal }, note: r.note, kind: r.kind, shared: tw.twins.has(r.id),
      participantIds: r.participantIds.filter((x) => seatIds.has(x)), teamLabel: labels.get(r.id) ?? "", resultNote: viewer && canReadResultNote(viewer, r, seats) ? r.resultNote : null, resultNoteAt: r.resultNoteAt?.toISOString() ?? null, canWriteResult: writers.has(r.id),
    })).sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    participants: seats.filter((s) => s.person).map((s) => ({
      assignmentId: s.id, teamTypeId: s.teamTypeId, ministryId: s.ministryId, label: seatLabel(s, seats, s.ministryId),
      person: { id: s.person!.id, name: s.person!.name }, rehearsalRequired: s.rehearsalRequired,
    })),
  };
}

type SeatForPick = { id: string; ministryId: string; slotNo: number; personId: string | null; rehearsalRequired: boolean; teamTypeId: string; ministry: { name: string; teamType: { name: string; eventId: string | null } } };

/** Kursi acara ini beserta pilihan peserta yang sah (id harus kursi acara ini). `base` = kursi bawaan wajib latihan (mis. Soundman). */
async function seatsOf(eventId: string) {
  return prisma.eventAssignment.findMany({
    where: { eventId }, orderBy: [{ sortOrder: "asc" }, { slotNo: "asc" }],
    select: { id: true, ministryId: true, slotNo: true, personId: true, rehearsalRequired: true, teamTypeId: true, ministry: { select: { name: true, teamType: { select: { name: true, eventId: true } } } } },
  });
}

/**
 * Daftar peserta wajib sebuah sesi. Kursi yang dipilih harus milik acara ini. Kursi yang masih kosong tidak tampil di form, jadi statusnya
 * dibawa dari `before` (bawaan atau nilai lama) supaya tidak hilang diam-diam; kursi itu langsung ikut begitu ada orangnya.
 */
function pickParticipants(seats: SeatForPick[], chosen: readonly string[] | undefined, before: readonly string[]): string[] {
  if (chosen === undefined) return [...before];
  const valid = new Set(seats.map((x) => x.id));
  if (chosen.some((x) => !valid.has(x))) throw badRequest("Ada posisi yang tidak valid.");
  const empty = new Set(seats.filter((x) => !x.personId).map((x) => x.id));
  return [...new Set([...chosen, ...before.filter((x) => empty.has(x))])];
}

/** Siapa yang boleh mengubah kursi-kursi yang berubah statusnya: tiap tim dicek (tim EBM oleh Admin Tim Petugas EBM, Admin Tim hanya timnya). */
async function requireParticipantEdit(u: AuthUser, seats: SeatForPick[], before: readonly string[], after: readonly string[]) {
  const changed = new Set([...before.filter((x) => !after.includes(x)), ...after.filter((x) => !before.includes(x))]);
  const teams = new Map<string, { id: string; name: string; eventId: string | null }>();
  for (const x of seats) if (changed.has(x.id)) teams.set(x.teamTypeId, { id: x.teamTypeId, name: x.ministry.teamType.name, eventId: x.ministry.teamType.eventId });
  for (const t of teams.values()) await requireSeatTeam(u, t, "rehearsal.write");
}

/** Gladi (kotor atau bersih): semua petugas acara wajib ikut. */
export const isGladi = (kind: string | null | undefined) => kind === "GLADI_KOTOR" || kind === "GLADI_BERSIH";

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Kursi acara ini → kursi acara pasangan (posisi dan nomor urut sama). Kursi yang tidak ada padanannya dilewati. */
export async function mapSeatIds(fromEventId: string, toEventId: string, ids: readonly string[]): Promise<string[]> {
  if (!ids.length) return [];
  const [from, to] = await Promise.all([
    prisma.eventAssignment.findMany({ where: { eventId: fromEventId, id: { in: [...ids] } }, select: { ministryId: true, slotNo: true } }),
    prisma.eventAssignment.findMany({ where: { eventId: toEventId }, select: { id: true, ministryId: true, slotNo: true } }),
  ]);
  const key = (x: { ministryId: string; slotNo: number }) => `${x.ministryId}:${x.slotNo}`;
  const byKey = new Map(to.map((x) => [key(x), x.id]));
  return from.map((x) => byKey.get(key(x))).filter((x): x is string => !!x);
}

/** Kursi kembar di acara pasangan ikut sesi latihan yang sama dengan kursi sumbernya (sesi kembar: jam dan ruangan sama). */
export async function joinTwinSessions(tenantId: string, sourceEventId: string, sourceSeatId: string, pairEventId: string, pairSeatId: string) {
  const [src, pairSessions] = await Promise.all([
    prisma.rehearsalSession.findMany({ where: { tenantId, eventId: sourceEventId, deletedAt: null, participantIds: { has: sourceSeatId } } }),
    prisma.rehearsalSession.findMany({ where: { tenantId, eventId: pairEventId, deletedAt: null } }),
  ]);
  for (const x of src) {
    const t = pairSessions.find((p) => isTwinSlot(x, p));
    if (t && !t.participantIds.includes(pairSeatId)) await prisma.rehearsalSession.update({ where: { id: t.id }, data: { participantIds: { push: pairSeatId } } });
  }
}

/** Peserta wajib sebuah sesi: orang di kursi-kursi `ids` yang sudah terisi. */
async function requiredPeople(eventId: string, ids: readonly string[]) {
  if (!ids.length) return [];
  const seats = await prisma.eventAssignment.findMany({ where: { eventId, id: { in: [...ids] }, personId: { not: null } }, include: { person: true, ministry: true }, orderBy: [{ sortOrder: "asc" }, { slotNo: "asc" }] });
  // Orang yang merangkap dua kursi (mis. PIC dan Usher) hanya satu baris biasa; baris kursi berikutnya ditandai override supaya tidak bentrok dengan dirinya.
  const seen = new Set<string>();
  return seats.map((s) => {
    const dup = seen.has(s.personId!);
    seen.add(s.personId!);
    return { assignmentId: s.id, personId: s.personId!, name: s.person!.name, ministry: s.ministry.name, dup };
  });
}

function conflictError(people: { personId: string; name: string }[], map: Map<string, PersonConflict[]>, u: AuthUser, what: string) {
  const lines = people.filter((p) => map.has(p.personId)).map((p) => `${p.name}: ${map.get(p.personId)!.map((c) => c.label).join(", ")}`);
  return new ApiError(409, "REHEARSAL_CONFLICT", `${what} bentrok untuk peserta wajib: ${lines.join(" | ")}.`, {
    people: people.filter((p) => map.has(p.personId)).map((p) => ({ personId: p.personId, name: p.name, conflicts: map.get(p.personId)!.map((c) => c.label) })),
    canOverride: can(u, "booking.override"),
  });
}

/**
 * Sesi latihan berlaku untuk seluruh acara (semua tim). Penjadwal dan Superadmin bebas; Admin Tim hanya bila acara itu punya posisi dari timnya,
 * dan tidak untuk acara yang masih draf (belum untuk Admin Tim).
 */
async function requireRehearsalAccess(u: AuthUser, ev: { id: string; status: string }) {
  const scope = teamScope(u);
  if (scope === null) return;
  if (ev.status === "DRAFT" && !canSeeDraftEvents(u)) throw notFound("Acara");
  const mine = await prisma.eventAssignment.count({ where: { eventId: ev.id, tenantId: u.tenantId, teamTypeId: { in: scope } } });
  if (!mine) throw new ApiError(403, "FORBIDDEN_TEAM", "Sesi latihan hanya bisa diatur untuk acara yang punya posisi dari tim Anda.");
}

/**
 * Tambah sesi latihan. Ruangan dan semua peserta wajib dikunci; bentrok = ditolak (kecuali override Superadmin).
 * Latihan harus dimulai sebelum ibadah. Bila ada Ibadah Minggu 1/2 pasangan di hari yang sama, latihan yang sama otomatis dibuat di keduanya.
 */
export async function createRehearsal(u: AuthUser, eventId: string, b: z.infer<typeof rehearsalBody>) {
  const ev = await loadEvent(u.tenantId, eventId);
  await requireRehearsalAccess(u, ev);
  const startsAt = zonedToUtc(b.date, b.startTime);
  const endsAt = addMinutes(startsAt, b.durationMin);
  const pair = await pairFor(u.tenantId, ev);
  const limit = rehearsalLimit(ev.startsAt, pair?.startsAt);
  const timing = rehearsalTimingError(startsAt, limit, fmtLocal(limit));
  if (timing) throw badRequest(timing);
  const { roomId: newRoomId, external } = await pickRoom(u.tenantId, b);
  if (!external) {
    await assertRoomUsable(u.tenantId, newRoomId);
    await assertRoomFree(u.tenantId, newRoomId, startsAt, endsAt);
  }

  const slot = { startsAt, endsAt, roomId: newRoomId };
  const mirror = pair && pair.usable && !pair.sessions.some((x) => isTwinSlot(slot, x)) ? pair : null; // sudah ada latihan yang sama di pasangan: tidak dobel
  const seatRows = await seatsOf(eventId);
  const base = seatRows.filter((x) => x.rehearsalRequired).map((x) => x.id);
  const kind = b.kind ?? "LATIHAN";
  const pids = isGladi(kind) ? seatRows.map((x) => x.id) : pickParticipants(seatRows, b.assignmentIds, base); // gladi: semua petugas wajib
  await requireParticipantEdit(u, seatRows, base, pids);
  const pairPids = mirror ? await mapSeatIds(eventId, mirror.id, pids) : [];
  const people = await requiredPeople(eventId, pids);
  const pairPeople = mirror ? await requiredPeople(mirror.id, pairPids) : [];
  const everyone = [...people, ...pairPeople.filter((p) => !people.some((x) => x.personId === p.personId))];
  const conf = await personConflicts(u.tenantId, everyone.map((p) => p.personId), [{ startsAt, endsAt }], { currentEventId: eventId });
  if (conf.size) {
    if (!b.override) throw conflictError(everyone, conf, u, "Jadwal latihan");
    requirePermission(u, "booking.override");
  }

  const last = await prisma.rehearsalSession.aggregate({ where: { eventId }, _max: { seq: true } }); // termasuk yang sudah dihapus (unique eventId+seq)
  const seq = (last._max.seq ?? 0) + 1;
  const lastPair = mirror ? await prisma.rehearsalSession.aggregate({ where: { eventId: mirror.id }, _max: { seq: true } }) : null;
  const created = await translateOverlap(
    () =>
      prisma.$transaction(async (tx) => {
        const r = await tx.rehearsalSession.create({ data: { tenantId: u.tenantId, eventId, seq, startsAt, endsAt, roomId: newRoomId, note: b.note ?? null, kind, participantIds: pids } });
        if (!external) await bookRoom(tx, { tenantId: u.tenantId, roomId: newRoomId, startsAt, endsAt, sourceType: "REHEARSAL", sourceId: r.id });
        if (people.length) {
          await tx.booking.createMany({
            data: people.map((p) => ({
              tenantId: u.tenantId, resourceType: "PERSON", resourceId: p.personId, startsAt, endsAt, sourceType: "REHEARSAL", sourceId: r.id, assignmentId: p.assignmentId, isOverride: conf.has(p.personId) || p.dup,
            })),
          });
        }
        if (mirror) {
          // kembaran di acara pasangan: tanpa pemesanan ruangan kedua (ruangannya sama dan sudah dipesan); jam orang yang sudah terkunci di atas ditandai override
          const t = await tx.rehearsalSession.create({ data: { tenantId: u.tenantId, eventId: mirror.id, seq: (lastPair!._max.seq ?? 0) + 1, startsAt, endsAt, roomId: newRoomId, note: b.note ?? null, kind, participantIds: pairPids } });
          const taken = new Set(people.map((p) => p.personId));
          if (pairPeople.length) {
            await tx.booking.createMany({
              data: pairPeople.map((p) => ({
                tenantId: u.tenantId, resourceType: "PERSON", resourceId: p.personId, startsAt, endsAt, sourceType: "REHEARSAL", sourceId: t.id, assignmentId: p.assignmentId, isOverride: conf.has(p.personId) || p.dup || taken.has(p.personId),
              })),
            });
          }
        }
        return r;
      }),
    "Latihan bentrok: ruangan atau salah satu peserta wajib baru saja terpakai. Muat ulang lalu coba lagi.",
  );
  if (conf.size && b.override) {
    await audit({
      tenantId: u.tenantId, userId: u.userId, action: "booking.override", entity: "RehearsalSession", entityId: created.id, reason: b.override.reason,
      payload: { eventId: ev.id, people: everyone.filter((p) => conf.has(p.personId)).map((p) => p.name) },
    });
  }
  return { id: created.id, mirroredTo: mirror ? mirror.title : null, ...(await listRehearsals(u.tenantId, eventId, u)) };
}

export async function updateRehearsal(u: AuthUser, eventId: string, rid: string, b: z.infer<typeof rehearsalPatch>) {
  const ev = await loadEvent(u.tenantId, eventId);
  await requireRehearsalAccess(u, ev);
  const cur = await prisma.rehearsalSession.findFirst({ where: { id: rid, eventId, tenantId: u.tenantId, deletedAt: null } });
  if (!cur) throw notFound("Sesi latihan");

  const was = localParts(cur.startsAt);
  const curDur = Math.round((cur.endsAt.getTime() - cur.startsAt.getTime()) / 60_000);
  const startsAt = zonedToUtc(b.date ?? was.date, b.startTime ?? was.time);
  const endsAt = addMinutes(startsAt, b.durationMin ?? curDur);
  const { roomId, external } = await pickRoom(u.tenantId, b, cur.roomId);
  const timeChanged = startsAt.getTime() !== cur.startsAt.getTime() || endsAt.getTime() !== cur.endsAt.getTime();
  const roomChanged = roomId !== cur.roomId;
  const seatRows = await seatsOf(eventId);
  const alive = new Set(seatRows.map((x) => x.id));
  const curIds = cur.participantIds.filter((x) => alive.has(x)); // kursi yang sudah dihapus tidak dihitung
  const kind = b.kind ?? cur.kind;
  const pids = isGladi(kind) ? seatRows.map((x) => x.id) : pickParticipants(seatRows, b.assignmentIds, curIds); // gladi: semua petugas wajib
  const scopeChanged = !sameSet(pids, curIds); // peserta wajib berubah
  if (scopeChanged) await requireParticipantEdit(u, seatRows, curIds, pids);

  // kembaran di acara pasangan ikut berubah (selama masih sama dengan sesi ini sebelum diubah)
  const pair = await pairFor(u.tenantId, ev);
  const twin = pair?.usable ? pair.sessions.find((x) => isTwinSlot(cur, x)) ?? null : null;
  const ids = [rid, ...(twin ? [twin.id] : [])];
  const selfSources = ids.map((id) => ({ sourceType: "REHEARSAL", sourceId: id }));

  if (timeChanged) {
    const limit = rehearsalLimit(ev.startsAt, pair?.startsAt);
    const timing = rehearsalTimingError(startsAt, limit, fmtLocal(limit));
    if (timing) throw badRequest(timing);
  }
  if (roomChanged && !external) await assertRoomUsable(u.tenantId, roomId);
  if ((timeChanged || roomChanged) && !external) await assertRoomFree(u.tenantId, roomId, startsAt, endsAt, selfSources);

  let conf = new Map<string, PersonConflict[]>();
  const twinPids = twin ? (scopeChanged ? await mapSeatIds(eventId, pair!.id, pids) : twin.participantIds) : [];
  const people = await requiredPeople(eventId, pids);
  const pairPeople = twin ? await requiredPeople(pair!.id, twinPids) : [];
  const everyone = [...people, ...pairPeople.filter((p) => !people.some((x) => x.personId === p.personId))];
  // orang yang tadinya ikut sesi ini tetapi tidak lagi setelah peserta diubah: tanda override milik orang lain atas jam mereka perlu dihitung ulang
  const wasIn = scopeChanged ? [...new Set([...(await requiredPeople(eventId, curIds)), ...(twin ? await requiredPeople(pair!.id, twin.participantIds) : [])].map((p) => p.personId))] : [];
  if (timeChanged || scopeChanged) {
    conf = await personConflicts(u.tenantId, everyone.map((p) => p.personId), [{ startsAt, endsAt }], { currentEventId: eventId, excludeSource: selfSources });
    if (conf.size) {
      if (!b.override) throw conflictError(everyone, conf, u, "Waktu latihan baru");
      requirePermission(u, "booking.override");
    }
  }

  await translateOverlap(
    () =>
      prisma.$transaction(async (tx) => {
        const data = { startsAt, endsAt, roomId, kind, note: b.note === undefined ? undefined : b.note };
        await tx.rehearsalSession.update({ where: { id: rid }, data: { ...data, ...(scopeChanged ? { participantIds: pids } : {}) } });
        if (twin) await tx.rehearsalSession.update({ where: { id: twin.id }, data: { ...data, ...(scopeChanged ? { participantIds: twinPids } : {}) } });
        if (timeChanged || roomChanged) {
          await releaseBookings(tx, { sourceType: "REHEARSAL", sourceId: { in: ids }, resourceType: "ROOM" });
          if (!external) await bookRoom(tx, { tenantId: u.tenantId, roomId, startsAt, endsAt, sourceType: "REHEARSAL", sourceId: rid });
        }
        if (scopeChanged) {
          // peserta berubah: jam orang dikunci ulang sesuai tim yang ikut (jam, ruangan, dan peserta lama dilepas dulu)
          await releaseBookings(tx, { sourceType: "REHEARSAL", sourceId: { in: ids }, resourceType: "PERSON" });
          const rows = (sid: string, list: typeof people, taken: Set<string>) => list.map((p) => ({
            tenantId: u.tenantId, resourceType: "PERSON", resourceId: p.personId, startsAt, endsAt, sourceType: "REHEARSAL", sourceId: sid, assignmentId: p.assignmentId, isOverride: conf.has(p.personId) || p.dup || taken.has(p.personId),
          }));
          if (people.length) await tx.booking.createMany({ data: rows(rid, people, new Set()) });
          if (twin && pairPeople.length) await tx.booking.createMany({ data: rows(twin.id, pairPeople, new Set(people.map((p) => p.personId))) });
          const stillThere = new Set([...people, ...pairPeople].map((p) => p.personId));
          for (const gone of wasIn) if (!stillThere.has(gone)) await promoteOrphanOverrides(tx, u.tenantId, gone, twin ? [eventId, pair!.id] : eventId);
        } else if (timeChanged) {
          await tx.booking.updateMany({ where: { sourceType: "REHEARSAL", sourceId: { in: ids }, resourceType: "PERSON", deletedAt: null }, data: { startsAt, endsAt } });
          if (conf.size) await tx.booking.updateMany({ where: { sourceType: "REHEARSAL", sourceId: { in: ids }, resourceType: "PERSON", deletedAt: null, resourceId: { in: [...conf.keys()] } }, data: { isOverride: true } });
        }
      }),
    "Waktu baru bentrok untuk ruangan atau peserta wajib.",
  );
  if (conf.size && b.override) {
    await audit({ tenantId: u.tenantId, userId: u.userId, action: "booking.override", entity: "RehearsalSession", entityId: rid, reason: b.override.reason, payload: { eventId } });
  }
  return listRehearsals(u.tenantId, eventId, u);
}

export async function deleteRehearsal(u: AuthUser, eventId: string, rid: string) {
  const ev = await loadEvent(u.tenantId, eventId);
  await requireRehearsalAccess(u, ev);
  const cur = await prisma.rehearsalSession.findFirst({ where: { id: rid, eventId, tenantId: u.tenantId, deletedAt: null } });
  if (!cur) throw notFound("Sesi latihan");
  const pair = await pairFor(u.tenantId, ev);
  const twin = pair?.usable ? pair.sessions.find((x) => isTwinSlot(cur, x)) ?? null : null; // latihan yang sama di pasangan ikut dihapus
  const ids = [rid, ...(twin ? [twin.id] : [])];
  await prisma.$transaction(async (tx) => {
    await releaseBookings(tx, { sourceType: "REHEARSAL", sourceId: { in: ids } });
    await tx.rehearsalSession.updateMany({ where: { id: { in: ids } }, data: { deletedAt: new Date() } });
  });
  return listRehearsals(u.tenantId, eventId, u);
}

/**
 * Samakan sesi latihan acara ini dengan acara sumber (pasangannya di hari yang sama): sesi sumber yang belum punya kembaran di sini
 * dibuat dengan jam dan ruangan yang sama. Ruangan tidak dipesan lagi (sudah dipesan sesi sumber); jam peserta wajib di acara ini
 * dikunci, dan yang sudah terkunci lewat kembarannya ditandai override seperti pada latihan kembar biasa.
 * Sesi yang akan membuat peserta wajib bentrok dengan hal lain dilewati dan dilaporkan; sisanya tetap dibuat.
 */
export async function mirrorSessionsFrom(u: AuthUser, targetEventId: string, sourceEventId: string) {
  const [source, mine] = await Promise.all([
    prisma.rehearsalSession.findMany({ where: { eventId: sourceEventId, tenantId: u.tenantId, deletedAt: null }, orderBy: { seq: "asc" } }),
    prisma.rehearsalSession.findMany({ where: { eventId: targetEventId, tenantId: u.tenantId, deletedAt: null } }),
  ]);
  const missing = source.filter((s) => !mine.some((m) => isTwinSlot(m, s)));
  const out = { added: 0, skipped: [] as string[] };
  if (!missing.length) return out;
  const last = await prisma.rehearsalSession.aggregate({ where: { eventId: targetEventId }, _max: { seq: true } }); // termasuk yang sudah dihapus (unique eventId+seq)
  let seq = last._max.seq ?? 0;
  for (const s of missing) {
    const pids = await mapSeatIds(sourceEventId, targetEventId, s.participantIds); // posisi yang sama di acara ini
    const people = await requiredPeople(targetEventId, pids);
    const conf = await personConflicts(u.tenantId, people.map((p) => p.personId), [{ startsAt: s.startsAt, endsAt: s.endsAt }], { currentEventId: targetEventId, excludeSource: { sourceType: "REHEARSAL", sourceId: s.id } });
    if (conf.size) {
      out.skipped.push(`Latihan ${fmtLocal(s.startsAt)} tidak dibuat: ${people.filter((p) => conf.has(p.personId)).map((p) => `${p.name} bentrok (${conf.get(p.personId)!.map((c) => c.label).join(", ")})`).join("; ")}.`);
      continue;
    }
    const booked = new Set((await prisma.booking.findMany({ where: { tenantId: u.tenantId, resourceType: "PERSON", sourceType: "REHEARSAL", sourceId: s.id, deletedAt: null }, select: { resourceId: true } })).map((b) => b.resourceId));
    seq += 1;
    await translateOverlap(
      () =>
        prisma.$transaction(async (tx) => {
          const t = await tx.rehearsalSession.create({ data: { tenantId: u.tenantId, eventId: targetEventId, seq, startsAt: s.startsAt, endsAt: s.endsAt, roomId: s.roomId, note: s.note, kind: s.kind, participantIds: pids } });
          if (people.length) {
            await tx.booking.createMany({
              data: people.map((p) => ({
                tenantId: u.tenantId, resourceType: "PERSON", resourceId: p.personId, startsAt: s.startsAt, endsAt: s.endsAt, sourceType: "REHEARSAL", sourceId: t.id, assignmentId: p.assignmentId, isOverride: p.dup || booked.has(p.personId),
              })),
            });
          }
        }),
      "Latihan bentrok: salah satu peserta wajib baru saja terpakai. Muat ulang lalu coba lagi.",
    );
    out.added++;
  }
  return out;
}

type SeatLite = { id: string; personId: string | null; teamTypeId: string; ministry: { name: string } };
/** Tim-tim yang pesertanya ikut sesi ini. */
const sessionTeams = (session: { participantIds: string[] }, seats: SeatLite[]) => new Set(seats.filter((s) => inSession(session, s.id)).map((s) => s.teamTypeId));
/**
 * Boleh menulis catatan hasil latihan sesi ini? Penjadwal (izin event.write), atau PIC dari tim yang ikut sesi itu
 * (punya peserta wajib di sesi itu). Peserta lain hanya membaca.
 */
export function canWriteResultNote(u: AuthUser, session: { participantIds: string[] }, seats: SeatLite[]): boolean {
  if (can(u, "event.write")) return true;
  if (!u.personId) return false;
  const teams = sessionTeams(session, seats);
  return seats.some((s) => s.personId === u.personId && isPic(s.ministry.name) && teams.has(s.teamTypeId));
}

/** Boleh membaca catatan hasil latihan? Yang boleh menulisnya, atau peserta sesi itu (kursi yang diwajibkan di sesi). Orang lain tidak melihatnya. */
export function canReadResultNote(u: AuthUser, session: { participantIds: string[] }, seats: SeatLite[]): boolean {
  if (canWriteResultNote(u, session, seats)) return true;
  return !!u.personId && seats.some((s) => s.personId === u.personId && inSession(session, s.id));
}

/** Tulis atau hapus catatan hasil latihan (mis. "tempo drum masih kabur"). Kosong = hapus. Sesi kembar di acara pasangan ikut sama. */
export async function setResultNote(u: AuthUser, rid: string, note: string | null | undefined) {
  const cur = await prisma.rehearsalSession.findFirst({ where: { id: rid, tenantId: u.tenantId, deletedAt: null }, include: { event: { select: { status: true, deletedAt: true, templateId: true, startsAt: true } } } });
  if (!cur || cur.event.deletedAt) throw notFound("Sesi latihan");
  if (cur.event.status === "DRAFT" && !canSeeDraftEvents(u)) throw notFound("Sesi latihan");
  const seats = await prisma.eventAssignment.findMany({ where: { eventId: cur.eventId }, select: { id: true, personId: true, teamTypeId: true, ministry: { select: { name: true } } } });
  if (!canWriteResultNote(u, cur, seats)) throw new ApiError(403, "FORBIDDEN", "Catatan hasil latihan hanya bisa ditulis Penjadwal atau PIC tim yang berlatih.");
  const text = note?.trim() ? note.trim() : null;
  const pair = await findPairEvent(u.tenantId, { id: cur.eventId, templateId: cur.event.templateId, startsAt: cur.event.startsAt });
  const twins = pair ? await prisma.rehearsalSession.findMany({ where: { eventId: pair.id, deletedAt: null, startsAt: cur.startsAt, endsAt: cur.endsAt, roomId: cur.roomId }, select: { id: true } }) : [];
  await prisma.rehearsalSession.updateMany({
    where: { id: { in: [rid, ...twins.map((t) => t.id)] } },
    data: { resultNote: text, resultNoteById: text ? u.userId : null, resultNoteAt: text ? new Date() : null },
  });
  // catatan baru atau yang diubah: kabari peserta latihannya, setelah respons terkirim
  if (text && text !== cur.resultNote) {
    const ids = [rid, ...twins.map((t) => t.id)], writer = u.personId;
    afterResponse(async () => (await import("./eventNotify")).notifyRehearsalNote(u.tenantId, ids, writer, text));
  }
  return { id: rid, resultNote: text };
}
