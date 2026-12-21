import { prisma } from "./prisma";
import { notifyUsers } from "./notify";
import { localParts, zonedToUtc } from "./time";
import { hm, MONTHS } from "./ui";
import { addDaysYmd, limitedList, monthBounds } from "./notifyText";
import { MAX_NUDGE_DATE, nudgeDue, weekdayOf } from "./nudgeRules";
import { schedulerUserIds } from "./notifyJobs";
import { ownedTemplateIds } from "./committee";
import type { AuthUser } from "./rbac";

/**
 * Pengingat jam tetap. Dipanggil tiap beberapa menit oleh pemicu luar (/api/cron/alert); tiap pengingat hanya jalan pada hari dan jam yang diatur
 * (dengan jendela 3 jam bila pemanggilan terlambat), dan kunci pesan (dedupeKey) membuatnya terkirim sekali saja.
 */

/** Kehadiran hari ini belum diisi: Penjadwal dan Superadmin, pada hari dan jam yang diatur Superadmin. Tidak ada pesan bila semua sudah terisi. */
export async function nudgeAttendance(tenantId: string, now = new Date()) {
  const out = { due: false, events: 0, sent: 0 };
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { attendanceNudgeOn: true, attendanceNudgeDay: true, attendanceNudgeTime: true } });
  if (!t?.attendanceNudgeOn) return out;
  const { date, time } = localParts(now);
  if (weekdayOf(date) !== t.attendanceNudgeDay || !nudgeDue(time, t.attendanceNudgeTime)) return out;
  out.due = true;
  const events = await prisma.event.findMany({
    where: { tenantId, deletedAt: null, kind: "IBADAH", status: "PUBLISHED", startsAt: { gte: zonedToUtc(date, "00:00"), lte: now } }, // yang sudah dimulai hari ini
    select: { title: true, startsAt: true, attendanceSummary: { select: { id: true } }, attendances: { select: { id: true }, take: 1 } },
    orderBy: { startsAt: "asc" },
  });
  const open = events.filter((e) => !e.attendanceSummary && e.attendances.length === 0);
  out.events = open.length;
  if (!open.length) return out;
  const users = await schedulerUserIds(tenantId);
  const r = await notifyUsers(tenantId, users, {
    kind: "KEHADIRAN_JAM", dedupeKey: `hadir-jam:${date}`,
    title: "Kehadiran hari ini belum diisi",
    body: `${limitedList(open.map((e) => `${e.title} (${hm(e.startsAt)})`), 3)}.`,
    url: "/jadwal",
  });
  out.sent = r.sent.length;
  return out;
}

/** Acara kelompok bulan ini yang masih draf: tiap anggota berhak menjadwalkan acara yang menyalakannya, pada tanggal dan jam pilihannya sendiri. */
export async function nudgeDrafts(tenantId: string, now = new Date()) {
  const out = { people: 0, sent: 0 };
  const { date, time } = localParts(now);
  const day = Number(date.slice(8));
  if (day > MAX_NUDGE_DATE) return out; // pengingat dibatasi sampai tanggal 28
  const users = await prisma.user.findMany({
    where: { tenantId, isActive: true, deletedAt: null, personId: { not: null }, draftNudgeOn: true, draftNudgeDay: day },
    select: { id: true, personId: true, draftNudgeTime: true },
  });
  const due = users.filter((u) => nudgeDue(time, u.draftNudgeTime));
  if (!due.length) return out;
  const m = monthBounds(date);
  const range = { gte: zonedToUtc(m.from, "00:00"), lt: zonedToUtc(m.next, "00:00") };
  for (const u of due) {
    const me: AuthUser = { userId: u.id, tenantId, personId: u.personId, roles: [], permissions: [] };
    const templateIds = await ownedTemplateIds(me);
    if (!templateIds.length) continue;
    const drafts = await prisma.event.findMany({
      where: { tenantId, deletedAt: null, status: "DRAFT", templateId: { in: templateIds }, startsAt: range },
      select: { title: true, template: { select: { name: true } } },
    });
    if (!drafts.length) continue;
    out.people++;
    const byName = new Map<string, number>();
    for (const e of drafts) { const k = e.template?.name ?? e.title; byName.set(k, (byName.get(k) ?? 0) + 1); }
    const r = await notifyUsers(tenantId, [u.id], {
      kind: "ACARA_BELUM_TERBIT", dedupeKey: `draf:${m.month}`,
      title: "Acara belum diterbitkan",
      body: `${limitedList([...byName].map(([n, c]) => `${n}: ${c} acara`), 3)} masih draf di bulan ${MONTHS[m.monthIndex]}.`,
      url: "/jadwal",
    });
    out.sent += r.sent.length;
  }
  return out;
}
