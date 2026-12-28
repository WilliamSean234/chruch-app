import { seatName } from "./seatRules";
import { inSession } from "./rehearsalRules";
import { z } from "zod";
import { prisma } from "./prisma";
import { badRequest, conflict, forbidden } from "./errors";
import type { AuthUser } from "./rbac";
import { notifyUsers, userIdsForPersons } from "./notify";
import { ALERT_KINDS, alertFireAt, alertWhen, isAlertMinutes, type AlertKind } from "./alertOptions";
import { findPairEvent } from "./events";
import { pairTitle } from "./announcement";
import { meetingMemberTitle } from "./meetingLabel";
import { openTitleSafe } from "./meetingCrypto";
import { hm } from "./ui";
import { activeMemberKeys } from "./groups";
import { memberKey } from "./groupRules";
import { publishedSeatWhere } from "./staffPublish";

/**
 * Alert pribadi: tiap orang memasang sampai dua alert (mis. 30 menit sebelum) untuk jadwalnya sendiri: ibadah, latihan, rapat kelompok,
 * dan acara khusus komunitasnya. Satu "unit" = apa yang dialert bersama. Ibadah Minggu 1 dan 2 di hari yang sama satu unit, dihitung dari
 * ibadah paling pagi yang dipegang orangnya, jadi berbunyi sekali. Latihan kembar (jam dan ruangan sama) juga satu unit.
 * Alert hanya hidup selama orangnya masih ikut jadwal itu: bila dilepas atau digantikan, barisnya dihapus (atau dipindah ke ibadah pasangannya
 * yang masih dipegang), dan pengirim memeriksa lagi sebelum mengirim, jadi perubahan lewat jalur apa pun ikut membatalkannya.
 */

/** Pengirim boleh telat sampai selama ini dari waktu alert (pemicu luar biasanya tiap 5 menit). Lewat dari itu alert dibuang, tidak dikirim terlambat. */
export const ALERT_LOOKBACK_MIN = 15;
/** Selisih jam terjauh antara dua ibadah satu unit; dipakai menyaring alert yang mungkin jatuh tempo sebelum diperiksa satu per satu. */
const UNIT_SPAN_MS = 12 * 3_600_000;

const slotSchema = z.union([z.literal(1), z.literal(2)]);
const minutesSchema = z.number().int().nullable().refine((v) => v === null || isAlertMinutes(v), "Pilihan waktu alert tidak dikenal.");
export const alertTargetQuery = z.object({ kind: z.enum(ALERT_KINDS), targetId: z.string().uuid() });
export const alertSetBody = alertTargetQuery.extend({ slot: slotSchema, minutesBefore: minutesSchema });
export const alertApplyBody = z.object({ kind: z.enum(ALERT_KINDS), alerts: z.array(z.object({ slot: slotSchema, minutesBefore: minutesSchema })).min(1).max(2) });

type Member = { id: string; title: string; startsAt: Date };
export type Unit = {
  kind: AlertKind;
  /** Semua id yang tergabung di unit ini; baris alert bisa menempel di salah satunya. */
  ids: string[];
  /** Id tempat baris alert disimpan (yang paling pagi). */
  anchorId: string;
  /** Kunci untuk mencegah kiriman ganda. */
  key: string;
  startsAt: Date;
  label: string;
  room: string;
  members: Member[];
  /** Peran yang dipegang orangnya (ibadah). */
  positions: string[];
};

const byStart = (a: Member, b: Member) => a.startsAt.getTime() - b.startsAt.getTime();

/** Unit alert untuk jadwal ini milik orang ini; null bila dia tidak (lagi) ikut atau jadwalnya tidak berlaku. */
export async function resolveUnit(tenantId: string, personId: string, kind: AlertKind, targetId: string): Promise<Unit | null> {
  if (kind === "SERVICE") {
    const mine = (id: string) => prisma.event.findFirst({
      where: { id, tenantId, deletedAt: null, kind: "IBADAH", status: "PUBLISHED", assignments: { some: { personId, ...publishedSeatWhere } } },
      select: { id: true, title: true, startsAt: true, templateId: true, room: { select: { name: true } }, assignments: { where: { personId, ...publishedSeatWhere }, select: { ministry: { select: { name: true, teamType: { select: { name: true, eventId: true } } } } } } },
    });
    const ev = await mine(targetId);
    if (!ev) return null;
    const pairRaw = await findPairEvent(tenantId, ev);
    const pair = pairRaw ? await mine(pairRaw.id) : null;
    const evs = [ev, ...(pair ? [pair] : [])].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
    const members = evs.map((e) => ({ id: e.id, title: e.title, startsAt: e.startsAt }));
    return {
      kind, ids: members.map((m) => m.id), anchorId: evs[0]!.id, key: evs[0]!.id, startsAt: evs[0]!.startsAt,
      label: pairTitle(members.map((m) => m.title)), room: evs[0]!.room.name, members,
      positions: [...new Set(evs.flatMap((e) => e.assignments.map((a) => seatName(a.ministry, a.ministry.teamType))))],
    };
  }
  if (kind === "REHEARSAL") {
    const s = await prisma.rehearsalSession.findFirst({ where: { id: targetId, tenantId, deletedAt: null }, select: { id: true, roomId: true, startsAt: true, room: { select: { name: true } } } });
    if (!s) return null;
    // sesi kembar: jam dan ruangan sama, dari acara terbit yang mewajibkan saya hadir (Ibadah Minggu 1 dan 2 berbagi satu latihan)
    const twins = (await prisma.rehearsalSession.findMany({
      where: { tenantId, deletedAt: null, roomId: s.roomId, startsAt: s.startsAt, event: { deletedAt: null, status: "PUBLISHED", assignments: { some: { personId, ...publishedSeatWhere } } } },
      select: { id: true, participantIds: true, event: { select: { title: true, startsAt: true, assignments: { where: { personId, ...publishedSeatWhere }, select: { id: true } } } } },
    })).filter((t) => t.event.assignments.some((a) => inSession(t, a.id))); // hanya sesi yang mewajibkan saya
    if (!twins.length) return null;
    const evs = twins.map((t) => ({ id: t.id, title: t.event.title, startsAt: t.event.startsAt })).sort(byStart);
    const anchor = [...twins].sort((a, b) => a.id.localeCompare(b.id))[0]!; // penjangkar tetap, tidak bergantung urutan jam
    return {
      kind, ids: twins.map((t) => t.id), anchorId: anchor.id, key: `${s.roomId}:${s.startsAt.getTime()}`, startsAt: s.startsAt,
      label: `Latihan ${pairTitle(evs.map((e) => e.title))}`, room: s.room.name, members: evs, positions: [],
    };
  }
  if (kind === "MEETING") {
    const e = await prisma.event.findFirst({
      where: { id: targetId, tenantId, deletedAt: null, kind: "RAPAT", status: { not: "CANCELLED" }, participants: { some: { personId } } },
      select: { id: true, title: true, startsAt: true, isOnline: true, groupId: true, room: { select: { name: true } }, group: { select: { name: true } } },
    });
    if (!e?.group) return null;
    if (!(await activeMemberKeys([e.groupId])).has(memberKey(e.groupId!, personId))) return null; // sudah keluar dari kelompok: alert tidak berlaku lagi
    const label = meetingMemberTitle(e.group.name, openTitleSafe(e.id, e.title));
    return { kind, ids: [e.id], anchorId: e.id, key: e.id, startsAt: e.startsAt, label, room: e.isOnline ? "Online" : e.room.name, members: [{ id: e.id, title: label, startsAt: e.startsAt }], positions: [] };
  }
  // COMMUNITY: acara khusus komunitas saya (yang belum menjadi tugas saya)
  const comm = (await prisma.personCommunity.findMany({ where: { personId }, select: { communityId: true } })).map((c) => c.communityId);
  if (!comm.length) return null;
  const e = await prisma.event.findFirst({
    where: { id: targetId, tenantId, deletedAt: null, kind: "IBADAH", status: "PUBLISHED", audienceCommunityIds: { hasSome: comm } },
    select: { id: true, title: true, startsAt: true, isOnline: true, room: { select: { name: true } } },
  });
  if (!e) return null;
  return { kind, ids: [e.id], anchorId: e.id, key: e.id, startsAt: e.startsAt, label: e.title, room: e.isOnline ? "Online" : e.room.name, members: [{ id: e.id, title: e.title, startsAt: e.startsAt }], positions: [] };
}

/** Bila orang ini juga bertugas di ibadah, jadwalnya diperlakukan sebagai ibadah (tugas), bukan acara komunitas. */
async function effectiveKind(tenantId: string, personId: string, kind: AlertKind, targetId: string): Promise<AlertKind> {
  if (kind !== "COMMUNITY") return kind;
  const seat = await prisma.eventAssignment.count({ where: { tenantId, eventId: targetId, personId, ...publishedSeatWhere } });
  return seat > 0 ? "SERVICE" : kind;
}
const unitOf = async (u: AuthUser, kind: AlertKind, targetId: string) => {
  if (!u.personId) throw forbidden("Akun ini belum dihubungkan ke data orang.");
  const k = await effectiveKind(u.tenantId, u.personId, kind, targetId);
  return resolveUnit(u.tenantId, u.personId, k, targetId);
};

const rowsOf = (personId: string, unit: Unit) => prisma.serviceAlert.findMany({ where: { personId, kind: unit.kind, targetId: { in: unit.ids } }, orderBy: { slot: "asc" }, select: { slot: true, minutesBefore: true } });
const view = (unit: Unit, alerts: { slot: number; minutesBefore: number }[]) => ({
  eligible: true as const, kind: unit.kind, label: unit.label, startsAt: unit.startsAt.toISOString(),
  members: unit.members.map((m) => ({ id: m.id, title: m.title, startsAt: m.startsAt.toISOString() })), alerts,
});
const NOT_ELIGIBLE = { eligible: false as const, alerts: [] as { slot: number; minutesBefore: number }[] };

export async function getMyAlerts(u: AuthUser, kind: AlertKind, targetId: string, now = new Date()) {
  if (!u.personId) return NOT_ELIGIBLE;
  const unit = await unitOf(u, kind, targetId);
  if (!unit || unit.startsAt <= now) return NOT_ELIGIBLE;
  return view(unit, await rowsOf(u.personId, unit));
}

/** Tulis satu slot untuk satu unit: hapus yang lama di seluruh unit, lalu simpan satu baris di penjangkar. */
async function writeSlot(tenantId: string, personId: string, unit: Unit, slot: number, minutes: number | null) {
  await prisma.serviceAlert.deleteMany({ where: { personId, kind: unit.kind, targetId: { in: unit.ids }, slot } });
  if (minutes !== null) await prisma.serviceAlert.create({ data: { tenantId, personId, kind: unit.kind, targetId: unit.anchorId, slot, minutesBefore: minutes } });
}

/** Pasang, ganti, atau hapus (minutesBefore = null) satu alert di satu jadwal. Mengembalikan keadaan terbaru. */
export async function setMyAlert(u: AuthUser, body: z.infer<typeof alertSetBody>, now = new Date()) {
  const unit = await unitOf(u, body.kind, body.targetId);
  if (!unit || unit.startsAt <= now) throw conflict("Alert hanya bisa dipasang di jadwal Anda yang belum mulai.");
  const personId = u.personId!;
  if (body.minutesBefore !== null) {
    if (alertFireAt(unit.startsAt, body.minutesBefore) <= now) throw conflict("Waktu alert itu sudah lewat. Pilih waktu yang lebih dekat dengan jadwalnya.");
    const other = (await rowsOf(personId, unit)).find((r) => r.slot !== body.slot && r.minutesBefore === body.minutesBefore);
    if (other) throw conflict("Kedua alert tidak boleh sama waktunya.");
  }
  await writeSlot(u.tenantId, personId, unit, body.slot, body.minutesBefore);
  return view(unit, await rowsOf(personId, unit));
}

/** Id jadwal mendatang milik orang ini menurut jenisnya (untuk "Terapkan ke semua"). */
async function upcomingTargets(tenantId: string, personId: string, kind: AlertKind, now: Date): Promise<string[]> {
  const take = 150;
  if (kind === "SERVICE") {
    const r = await prisma.event.findMany({ where: { tenantId, deletedAt: null, kind: "IBADAH", status: "PUBLISHED", startsAt: { gt: now }, assignments: { some: { personId, ...publishedSeatWhere } } }, select: { id: true }, orderBy: { startsAt: "asc" }, take });
    return r.map((x) => x.id);
  }
  if (kind === "REHEARSAL") {
    const r = await prisma.rehearsalSession.findMany({ where: { tenantId, deletedAt: null, startsAt: { gt: now }, event: { deletedAt: null, status: "PUBLISHED", assignments: { some: { personId, ...publishedSeatWhere } } } }, select: { id: true, participantIds: true, event: { select: { assignments: { where: { personId, ...publishedSeatWhere }, select: { id: true } } } } }, orderBy: { startsAt: "asc" }, take });
    return r.filter((x) => x.event.assignments.some((a) => inSession(x, a.id))).map((x) => x.id);
  }
  if (kind === "MEETING") {
    const r = await prisma.event.findMany({ where: { tenantId, deletedAt: null, kind: "RAPAT", status: { not: "CANCELLED" }, startsAt: { gt: now }, participants: { some: { personId } } }, select: { id: true, groupId: true }, orderBy: { startsAt: "asc" }, take });
    const active = await activeMemberKeys(r.map((x) => x.groupId));
    return r.filter((x) => !x.groupId || active.has(memberKey(x.groupId, personId))).map((x) => x.id);
  }
  const comm = (await prisma.personCommunity.findMany({ where: { personId }, select: { communityId: true } })).map((c) => c.communityId);
  if (!comm.length) return [];
  const r = await prisma.event.findMany({ where: { tenantId, deletedAt: null, kind: "IBADAH", status: "PUBLISHED", startsAt: { gt: now }, audienceCommunityIds: { hasSome: comm }, assignments: { none: { personId } } }, select: { id: true }, orderBy: { startsAt: "asc" }, take });
  return r.map((x) => x.id);
}

/** Terapkan susunan alert yang sama ke semua jadwal mendatang sejenis. Jadwal yang waktu alert-nya sudah lewat dilewati. */
export async function applyAlertsToAll(u: AuthUser, body: z.infer<typeof alertApplyBody>, now = new Date()) {
  if (!u.personId) throw forbidden("Akun ini belum dihubungkan ke data orang.");
  const slots = body.alerts.map((a) => a.slot);
  if (new Set(slots).size !== slots.length) throw badRequest("Satu alert hanya boleh disebut sekali.");
  const set = body.alerts.filter((a) => a.minutesBefore !== null).map((a) => a.minutesBefore as number);
  if (new Set(set).size !== set.length) throw badRequest("Kedua alert tidak boleh sama waktunya.");

  const ids = await upcomingTargets(u.tenantId, u.personId, body.kind, now);
  const done = new Set<string>();
  let units = 0, touched = 0, skipped = 0;
  for (const id of ids) {
    if (done.has(id)) continue;
    const unit = await resolveUnit(u.tenantId, u.personId, body.kind, id);
    if (!unit) continue;
    unit.ids.forEach((x) => done.add(x));
    units++;
    let any = false;
    for (const a of body.alerts) {
      if (a.minutesBefore !== null && alertFireAt(unit.startsAt, a.minutesBefore) <= now) { skipped++; continue; }
      await writeSlot(u.tenantId, u.personId, unit, a.slot, a.minutesBefore);
      any = true;
    }
    if (any) touched++;
  }
  return { events: units, touched, skipped };
}

/**
 * Dipanggil saat kursi berpindah tangan. Alert orang yang dilepas ikut batal; bila dia masih memegang ibadah pasangannya di hari itu,
 * alertnya pindah ke sana (dihitung dari ibadah yang masih dipegang). Alert latihan orang itu diperiksa ulang.
 */
export async function dropAlertsIfLeft(tenantId: string, eventId: string, personId: string | null): Promise<number> {
  if (!personId) return 0;
  const still = await prisma.eventAssignment.count({ where: { tenantId, eventId, personId } });
  if (still > 0) return 0;
  let changed = 0;
  const svc = await prisma.serviceAlert.findMany({ where: { tenantId, personId, kind: "SERVICE", targetId: eventId } });
  if (svc.length) {
    const ev = await prisma.event.findFirst({ where: { id: eventId, tenantId }, select: { id: true, templateId: true, startsAt: true } });
    const pair = ev ? await findPairEvent(tenantId, ev) : null;
    const keeps = pair && pair.status === "PUBLISHED" && (await prisma.eventAssignment.count({ where: { tenantId, eventId: pair.id, personId } })) > 0;
    for (const a of svc) {
      const clash = keeps ? await prisma.serviceAlert.findFirst({ where: { personId, kind: "SERVICE", targetId: pair!.id, slot: a.slot } }) : null;
      if (keeps && !clash) await prisma.serviceAlert.update({ where: { id: a.id }, data: { targetId: pair!.id } });
      else await prisma.serviceAlert.delete({ where: { id: a.id } });
      changed++;
    }
  }
  const sessions = (await prisma.rehearsalSession.findMany({ where: { tenantId, eventId }, select: { id: true } })).map((s) => s.id);
  if (sessions.length) {
    const reh = await prisma.serviceAlert.findMany({ where: { tenantId, personId, kind: "REHEARSAL", targetId: { in: sessions } } });
    for (const a of reh) {
      if (!(await resolveUnit(tenantId, personId, "REHEARSAL", a.targetId))) { await prisma.serviceAlert.delete({ where: { id: a.id } }); changed++; }
    }
  }
  return changed;
}

const bodyOf = (unit: Unit): string => {
  const at = (d: Date) => hm(d);
  if (unit.kind === "SERVICE") {
    const when = unit.members.length > 1 ? unit.members.map((m) => `${m.title} ${at(m.startsAt)}`).join(" · ") : `Pukul ${at(unit.startsAt)}`;
    return `${when} · ${unit.room}. Anda bertugas sebagai ${unit.positions.join(", ")}.`;
  }
  if (unit.kind === "REHEARSAL") return `Pukul ${at(unit.startsAt)} · ${unit.room}. Latihan wajib untuk ${unit.members.map((m) => m.title).join(" & ")}.`;
  return `Pukul ${at(unit.startsAt)} · ${unit.room}.`;
};

/**
 * Kirim alert yang jatuh tempo (dipanggil tiap beberapa menit oleh pemicu luar). Alert dikirim bila waktunya sudah lewat tetapi belum lebih
 * dari ALERT_LOOKBACK_MIN, jadwalnya belum mulai, dan orangnya masih ikut jadwal itu. Alert yang orangnya tidak lagi ikut dibuang.
 * Aman dijalankan berulang: kunci pesan mencegah kiriman ganda.
 */
export async function sendDueAlerts(tenantId: string, now = new Date()) {
  const lookback = ALERT_LOOKBACK_MIN * 60_000;
  const out = { due: 0, sent: 0, dropped: 0, skipped: 0 };
  const rows = await prisma.serviceAlert.findMany({ where: { tenantId } });
  if (!rows.length) return out;

  // saring kasar menurut jam jadwal itu sendiri; pemeriksaan sebenarnya memakai ibadah paling pagi di unitnya
  const [evs, sess] = await Promise.all([
    prisma.event.findMany({ where: { id: { in: rows.filter((r) => r.kind !== "REHEARSAL").map((r) => r.targetId) } }, select: { id: true, startsAt: true } }),
    prisma.rehearsalSession.findMany({ where: { id: { in: rows.filter((r) => r.kind === "REHEARSAL").map((r) => r.targetId) } }, select: { id: true, startsAt: true } }),
  ]);
  const own = new Map<string, Date>([...evs, ...sess].map((x) => [x.id, x.startsAt]));
  const cand = rows.filter((r) => {
    const s = own.get(r.targetId);
    if (!s) return false;
    const fire = alertFireAt(s, r.minutesBefore).getTime();
    return fire > now.getTime() - lookback && fire <= now.getTime() + UNIT_SPAN_MS;
  });

  const live: { r: (typeof rows)[number]; unit: Unit }[] = [];
  const seen = new Set<string>();
  for (const r of cand) {
    const unit = await resolveUnit(tenantId, r.personId, r.kind as AlertKind, r.targetId);
    if (!unit) { await prisma.serviceAlert.delete({ where: { id: r.id } }); out.dropped++; continue; }
    const fire = alertFireAt(unit.startsAt, r.minutesBefore).getTime();
    if (!(fire <= now.getTime() && fire > now.getTime() - lookback && unit.startsAt.getTime() > now.getTime())) continue;
    const dedupe = `alert:${r.kind}:${unit.key}:${unit.startsAt.getTime()}:${r.slot}`;
    const personal = `${r.personId}|${dedupe}`;
    if (seen.has(personal)) continue;
    seen.add(personal);
    out.due++;
    live.push({ r, unit });
  }
  if (!live.length) return out;

  const accounts = await userIdsForPersons(tenantId, [...new Set(live.map((x) => x.r.personId))]);
  for (let i = 0; i < live.length; i += 5) {
    await Promise.all(live.slice(i, i + 5).map(async ({ r, unit }) => {
      const userId = accounts.get(r.personId);
      if (!userId) { out.skipped++; return; }
      const sent = await notifyUsers(tenantId, [userId], {
        kind: "PELAYAN_ALERT", dedupeKey: `alert:${r.kind}:${unit.key}:${unit.startsAt.getTime()}:${r.slot}`,
        title: `${unit.label} ${alertWhen(r.minutesBefore)}`,
        body: bodyOf(unit),
        url: "/saya",
      });
      if (sent.sent.length) out.sent++; else out.skipped++;
    }));
  }
  return out;
}

/** Buang alert yang jadwalnya sudah lewat lebih dari sehari atau sudah dihapus (dipanggil dari bersih-bersih harian). */
export async function pruneServiceAlerts(tenantId: string, now = new Date()) {
  const rows = await prisma.serviceAlert.findMany({ where: { tenantId }, select: { id: true, kind: true, targetId: true } });
  if (!rows.length) return { dihapus: 0 };
  const cutoff = new Date(now.getTime() - 86_400_000);
  const [evs, sess] = await Promise.all([
    prisma.event.findMany({ where: { id: { in: rows.filter((r) => r.kind !== "REHEARSAL").map((r) => r.targetId) }, deletedAt: null, startsAt: { gte: cutoff } }, select: { id: true } }),
    prisma.rehearsalSession.findMany({ where: { id: { in: rows.filter((r) => r.kind === "REHEARSAL").map((r) => r.targetId) }, deletedAt: null, startsAt: { gte: cutoff } }, select: { id: true } }),
  ]);
  const keep = new Set([...evs, ...sess].map((x) => x.id));
  const gone = rows.filter((r) => !keep.has(r.targetId)).map((r) => r.id);
  if (!gone.length) return { dihapus: 0 };
  const r = await prisma.serviceAlert.deleteMany({ where: { id: { in: gone } } });
  return { dihapus: r.count };
}
