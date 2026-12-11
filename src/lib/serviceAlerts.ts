import { z } from "zod";
import { prisma } from "./prisma";
import { badRequest, conflict, forbidden } from "./errors";
import type { AuthUser } from "./rbac";
import { notifyUsers, userIdsForPersons } from "./notify";
import { alertFireAt, alertWhen, isAlertMinutes, MAX_ALERT_MINUTES } from "./alertOptions";
import { hm } from "./ui";

/**
 * Alert pribadi pelayan: tiap pelayan memasang sampai dua alert (mis. 30 menit sebelum) untuk acara di jadwalnya sendiri.
 * Alert hanya hidup selama orangnya masih memegang kursi di acara yang terbit itu. Bila dia batal atau digantikan, alertnya dihapus
 * (assignCore), dan pengirim memeriksa kursinya lagi sebelum mengirim, jadi perubahan lewat jalur apa pun ikut membatalkannya.
 */

/** Pengirim boleh telat sampai selama ini dari waktu alert (pemicu luar biasanya tiap 5 menit). Lewat dari itu alert dibuang, tidak dikirim terlambat. */
export const ALERT_LOOKBACK_MIN = 15;

export const alertSetBody = z.object({
  slot: z.union([z.literal(1), z.literal(2)]),
  minutesBefore: z.number().int().nullable().refine((v) => v === null || isAlertMinutes(v), "Pilihan waktu alert tidak dikenal."),
});
export const alertApplyBody = z.object({ alerts: z.array(alertSetBody).min(1).max(2) });

type Mine = { event: { id: string; title: string; startsAt: Date; room: { name: string } }; positions: string[] };

/** Acara terbit yang masih akan datang dan memuat kursi milik orang ini; kosong bila bukan. */
async function myUpcomingSeat(u: AuthUser, eventId: string, now: Date): Promise<Mine | null> {
  if (!u.personId) return null;
  const ev = await prisma.event.findFirst({
    where: { id: eventId, tenantId: u.tenantId, deletedAt: null, kind: "IBADAH", status: "PUBLISHED", startsAt: { gt: now } },
    select: { id: true, title: true, startsAt: true, room: { select: { name: true } }, assignments: { where: { personId: u.personId }, select: { ministry: { select: { name: true } } } } },
  });
  if (!ev || ev.assignments.length === 0) return null;
  return { event: { id: ev.id, title: ev.title, startsAt: ev.startsAt, room: ev.room }, positions: [...new Set(ev.assignments.map((a) => a.ministry.name))] };
}

export async function getMyAlerts(u: AuthUser, eventId: string, now = new Date()) {
  const mine = await myUpcomingSeat(u, eventId, now);
  if (!mine) return { eligible: false as const, alerts: [] as { slot: number; minutesBefore: number }[] };
  const rows = await prisma.serviceAlert.findMany({ where: { personId: u.personId!, eventId }, orderBy: { slot: "asc" }, select: { slot: true, minutesBefore: true } });
  return { eligible: true as const, startsAt: mine.event.startsAt.toISOString(), alerts: rows };
}

/** Pasang, ganti, atau hapus (minutesBefore = null) satu alert di satu acara. Mengembalikan keadaan terbaru. */
export async function setMyAlert(u: AuthUser, eventId: string, body: z.infer<typeof alertSetBody>, now = new Date()) {
  if (!u.personId) throw forbidden("Akun ini belum dihubungkan ke data orang.");
  const mine = await myUpcomingSeat(u, eventId, now);
  if (!mine) throw conflict("Alert hanya bisa dipasang di acara terbit yang belum mulai dan tempat Anda bertugas.");
  if (body.minutesBefore === null) {
    await prisma.serviceAlert.deleteMany({ where: { personId: u.personId, eventId, slot: body.slot } });
  } else {
    if (alertFireAt(mine.event.startsAt, body.minutesBefore) <= now) throw conflict("Waktu alert itu sudah lewat. Pilih waktu yang lebih dekat dengan acara.");
    const other = await prisma.serviceAlert.findFirst({ where: { personId: u.personId, eventId, slot: { not: body.slot }, minutesBefore: body.minutesBefore } });
    if (other) throw conflict("Kedua alert tidak boleh sama waktunya.");
    await prisma.serviceAlert.upsert({
      where: { personId_eventId_slot: { personId: u.personId, eventId, slot: body.slot } },
      create: { tenantId: u.tenantId, personId: u.personId, eventId, slot: body.slot, minutesBefore: body.minutesBefore },
      update: { minutesBefore: body.minutesBefore },
    });
  }
  return getMyAlerts(u, eventId, now);
}

/** Terapkan susunan alert yang sama ke semua jadwal terbit saya yang akan datang. Acara yang waktu alert-nya sudah lewat dilewati. */
export async function applyAlertsToAll(u: AuthUser, body: z.infer<typeof alertApplyBody>, now = new Date()) {
  if (!u.personId) throw forbidden("Akun ini belum dihubungkan ke data orang.");
  const slots = new Set(body.alerts.map((a) => a.slot));
  if (slots.size !== body.alerts.length) throw badRequest("Satu alert hanya boleh disebut sekali.");
  const set = body.alerts.filter((a) => a.minutesBefore !== null).map((a) => a.minutesBefore as number);
  if (new Set(set).size !== set.length) throw badRequest("Kedua alert tidak boleh sama waktunya.");

  const events = await prisma.event.findMany({
    where: { tenantId: u.tenantId, deletedAt: null, kind: "IBADAH", status: "PUBLISHED", startsAt: { gt: now }, assignments: { some: { personId: u.personId } } },
    select: { id: true, startsAt: true }, orderBy: { startsAt: "asc" }, take: 300,
  });
  let touched = 0, skipped = 0;
  for (const e of events) {
    let any = false;
    for (const a of body.alerts) {
      if (a.minutesBefore === null) {
        const r = await prisma.serviceAlert.deleteMany({ where: { personId: u.personId, eventId: e.id, slot: a.slot } });
        any = any || r.count > 0;
      } else if (alertFireAt(e.startsAt, a.minutesBefore) <= now) {
        skipped++;
      } else {
        const clash = !slots.has(a.slot === 1 ? 2 : 1) && (await prisma.serviceAlert.findFirst({ where: { personId: u.personId, eventId: e.id, slot: { not: a.slot }, minutesBefore: a.minutesBefore } }));
        if (clash) { skipped++; continue; } // alert lain di acara itu sudah memakai waktu yang sama
        await prisma.serviceAlert.upsert({
          where: { personId_eventId_slot: { personId: u.personId, eventId: e.id, slot: a.slot } },
          create: { tenantId: u.tenantId, personId: u.personId, eventId: e.id, slot: a.slot, minutesBefore: a.minutesBefore },
          update: { minutesBefore: a.minutesBefore },
        });
        any = true;
      }
    }
    if (any) touched++;
  }
  return { events: events.length, touched, skipped };
}

/** Dipanggil saat kursi berpindah tangan: bila orang itu tidak lagi memegang kursi mana pun di acara itu, alertnya ikut batal. */
export async function dropAlertsIfLeft(tenantId: string, eventId: string, personId: string | null): Promise<number> {
  if (!personId) return 0;
  const still = await prisma.eventAssignment.count({ where: { tenantId, eventId, personId } });
  if (still > 0) return 0;
  const r = await prisma.serviceAlert.deleteMany({ where: { tenantId, eventId, personId } });
  return r.count;
}

/**
 * Kirim alert yang jatuh tempo (dipanggil tiap beberapa menit oleh pemicu luar). Alert dikirim bila waktunya sudah lewat tetapi belum lebih
 * dari ALERT_LOOKBACK_MIN, acaranya terbit, belum mulai (kecuali alert "saat acara dimulai"), dan orangnya masih memegang kursi di acara itu.
 * Alert tanpa kursi dibuang. Aman dijalankan berulang: kunci pesan mencegah kiriman ganda.
 */
export async function sendDueAlerts(tenantId: string, now = new Date()) {
  const lookback = ALERT_LOOKBACK_MIN * 60_000;
  const events = await prisma.event.findMany({
    where: { tenantId, deletedAt: null, kind: "IBADAH", status: "PUBLISHED", startsAt: { gte: new Date(now.getTime() - lookback), lte: new Date(now.getTime() + MAX_ALERT_MINUTES * 60_000) } },
    select: { id: true, title: true, startsAt: true, room: { select: { name: true } } },
  });
  const out = { due: 0, sent: 0, dropped: 0, skipped: 0 };
  if (!events.length) return out;
  const byId = new Map(events.map((e) => [e.id, e]));
  const alerts = await prisma.serviceAlert.findMany({ where: { tenantId, eventId: { in: events.map((e) => e.id) } } });
  const due = alerts.filter((a) => {
    const e = byId.get(a.eventId)!;
    const fire = alertFireAt(e.startsAt, a.minutesBefore).getTime();
    return fire <= now.getTime() && fire > now.getTime() - lookback && (a.minutesBefore === 0 || e.startsAt.getTime() > now.getTime());
  });
  out.due = due.length;
  if (!due.length) return out;

  const seats = await prisma.eventAssignment.findMany({
    where: { tenantId, eventId: { in: [...new Set(due.map((a) => a.eventId))] }, personId: { in: [...new Set(due.map((a) => a.personId))] } },
    select: { eventId: true, personId: true, ministry: { select: { name: true } } },
  });
  const held = new Map<string, string[]>();
  for (const s of seats) held.set(`${s.eventId}|${s.personId}`, [...(held.get(`${s.eventId}|${s.personId}`) ?? []), s.ministry.name]);

  const orphan = due.filter((a) => !held.has(`${a.eventId}|${a.personId}`));
  if (orphan.length) {
    await prisma.serviceAlert.deleteMany({ where: { id: { in: orphan.map((a) => a.id) } } });
    out.dropped = orphan.length;
  }
  const live = due.filter((a) => held.has(`${a.eventId}|${a.personId}`));
  const accounts = await userIdsForPersons(tenantId, [...new Set(live.map((a) => a.personId))]);
  for (let i = 0; i < live.length; i += 5) {
    await Promise.all(live.slice(i, i + 5).map(async (a) => {
      const userId = accounts.get(a.personId);
      if (!userId) { out.skipped++; return; }
      const e = byId.get(a.eventId)!;
      const positions = [...new Set(held.get(`${a.eventId}|${a.personId}`)!)].join(", ");
      const r = await notifyUsers(tenantId, [userId], {
        kind: "PELAYAN_ALERT", dedupeKey: `alert:${a.eventId}:${a.slot}:${e.startsAt.getTime()}`,
        title: `${e.title} ${alertWhen(a.minutesBefore)}`,
        body: `Pukul ${hm(e.startsAt)} · ${e.room.name}. Anda bertugas sebagai ${positions}.`,
        url: "/saya",
      });
      if (r.sent.length) out.sent++; else out.skipped++;
    }));
  }
  return out;
}

/** Buang alert yang acaranya sudah lewat lebih dari sehari atau sudah dihapus (dipanggil dari bersih-bersih harian). */
export async function pruneServiceAlerts(tenantId: string, now = new Date()) {
  const ids = (await prisma.serviceAlert.findMany({ where: { tenantId }, distinct: ["eventId"], select: { eventId: true } })).map((r) => r.eventId);
  if (!ids.length) return { dihapus: 0 };
  const live = await prisma.event.findMany({ where: { tenantId, id: { in: ids }, deletedAt: null, startsAt: { gte: new Date(now.getTime() - 86_400_000) } }, select: { id: true } });
  const keep = new Set(live.map((e) => e.id));
  const gone = ids.filter((id) => !keep.has(id));
  if (!gone.length) return { dihapus: 0 };
  const r = await prisma.serviceAlert.deleteMany({ where: { tenantId, eventId: { in: gone } } });
  return { dihapus: r.count };
}

