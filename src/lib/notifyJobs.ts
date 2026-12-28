import { seatName } from "./seatRules";
import { adminHolderUserIds, TKI_ADMIN_KINDS } from "./groupTeamAdmin";
import { inSession } from "./rehearsalRules";
import { prisma } from "./prisma";
import { notifyUsers, userIdsForPersons } from "./notify";
import { localParts, zonedToUtc } from "./time";
import { can, teamScope, type AuthUser } from "./rbac";
import { listViolations } from "./eventViolations";
import { dayShort, hm, MONTHS } from "./ui";
import { addDaysYmd, attendanceStage, diffDaysYmd, digestSummary, limitedList, logCutoff, monthBounds, shortHash } from "./notifyText";
import type { NotifKind } from "./notificationKinds";
import { birthdayMessage, birthdaysOn } from "./birthdays";
import { activeMemberKeys } from "./groups";
import { memberKey, onlyActiveMembers } from "./groupRules";
import { findPairEvent } from "./events";
import { isLiturgos } from "./notifyAudience";
import { pairTitle } from "./announcement";
import { publishedSeatWhere } from "./staffPublish";

/**
 * Pekerjaan notifikasi terjadwal (dipanggil dari cron harian dan bulanan). Prinsip: satu pesan gabungan per orang per pekerjaan,
 * tidak ada pesan bila tidak ada isinya, dan kunci pesan (dedupeKey) membuat pekerjaan aman dijalankan ulang di hari yang sama.
 */

const dayRange = (ymd: string) => ({ gte: zonedToUtc(ymd, "00:00"), lt: zonedToUtc(addDaysYmd(ymd, 1), "00:00") });
const shortDay = (d: Date) => new Intl.DateTimeFormat("id-ID", { timeZone: process.env.APP_TIMEZONE ?? "Asia/Jakarta", day: "numeric", month: "short" }).format(d);

async function inBatches<T>(items: T[], size: number, fn: (x: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn));
}

type Lines = { at: Date; text: string };
const sorted = (lines: Lines[]) => lines.sort((a, b) => a.at.getTime() - b.at.getTime());

/** Kirim satu pesan gabungan per orang. `lines` per orang; orang tanpa akun atau tanpa baris dilewati. */
async function sendPerPerson(tenantId: string, kind: NotifKind, byPerson: Map<string, Lines[]>, make: (lines: Lines[]) => { title: string; body: string; url: string }, dedupeKey: string) {
  const accounts = await userIdsForPersons(tenantId, [...byPerson.keys()]);
  const out = { people: byPerson.size, sent: 0, skipped: 0 };
  await inBatches([...byPerson.entries()], 5, async ([personId, lines]) => {
    const userId = accounts.get(personId);
    if (!userId || lines.length === 0) { out.skipped++; return; }
    const r = await notifyUsers(tenantId, [userId], { kind, dedupeKey, ...make(sorted(lines)) });
    if (r.sent.length) out.sent++; else out.skipped++;
  });
  return out;
}

const push = (m: Map<string, Lines[]>, personId: string, line: Lines) => m.set(personId, [...(m.get(personId) ?? []), line]);

// ───────── Pengingat H-1 untuk pelayan: acara dan latihan besok ─────────
export async function remindTomorrowStaff(tenantId: string, now = new Date()) {
  const tomorrow = addDaysYmd(localParts(now).date, 1);
  const range = dayRange(tomorrow);
  const [events, rehearsals] = await Promise.all([
    prisma.event.findMany({
      where: { tenantId, deletedAt: null, kind: "IBADAH", status: "PUBLISHED", startsAt: range },
      select: { title: true, startsAt: true, isOnline: true, onlineReminder: true, assignments: { where: { personId: { not: null }, ...publishedSeatWhere }, select: { personId: true, ministry: { select: { name: true, teamType: { select: { name: true, eventId: true } } } } } } },
    }),
    prisma.rehearsalSession.findMany({
      where: { tenantId, deletedAt: null, startsAt: range, event: { deletedAt: null, kind: "IBADAH", status: "PUBLISHED" } },
      select: { startsAt: true, kind: true, participantIds: true, event: { select: { title: true, assignments: { where: { personId: { not: null }, ...publishedSeatWhere }, select: { id: true, personId: true } } } } },
    }),
  ]);
  const by = new Map<string, Lines[]>();
  for (const e of events) {
    if (e.isOnline && !e.onlineReminder) continue; // pengingat acara online dimatikan penjadwal
    const mine = new Map<string, string[]>();
    for (const a of e.assignments) mine.set(a.personId!, [...(mine.get(a.personId!) ?? []), seatName(a.ministry, a.ministry.teamType)]);
    for (const [pid, pos] of mine) push(by, pid, { at: e.startsAt, text: `${hm(e.startsAt)} ${e.title}${e.isOnline ? " · Online" : ""} (${[...new Set(pos)].join(", ")})` });
  }
  const seen = new Set<string>(); // latihan kembar (Ibadah Minggu 1 dan 2) di jam yang sama dihitung satu
  for (const r of rehearsals) {
    for (const a of r.event.assignments.filter((x) => inSession(r, x.id))) { // hanya yang diwajibkan di latihan ini
      const k = `${a.personId}|${r.startsAt.getTime()}`;
      if (seen.has(k)) continue;
      seen.add(k);
      push(by, a.personId!, { at: r.startsAt, text: `${hm(r.startsAt)} ${r.kind === "GLADI_KOTOR" ? "Gladi kotor" : r.kind === "GLADI_BERSIH" ? "Gladi bersih" : "Latihan"} ${r.event.title}` });
    }
  }
  return sendPerPerson(tenantId, "PELAYAN_H1", by, (lines) => ({ title: "Besok Anda bertugas", body: `${dayShort(range.gte)}: ${limitedList(lines.map((l) => l.text), 4)}.`, url: "/saya" }), `h1:pelayan:${tomorrow}`);
}

// ───────── Pengingat Liturgos/WL yang belum mengajukan lagu ─────────
/**
 * Liturgos/WL yang bertugas di ibadah dalam `setlistReminderDays` hari ke depan (diatur Penjadwal) dan belum mengajukan lagu diingatkan,
 * sekali per ibadah. Tidak diingatkan bila daftarnya sudah terbit atau usulannya sudah menunggu persetujuan.
 */
export async function remindSetlistProposals(tenantId: string, now = new Date()) {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { setlistReminderDays: true } });
  const days = t?.setlistReminderDays;
  if (!days || days < 1) return { sent: 0, skipped: 0 };
  const today = localParts(now).date;
  const events = await prisma.event.findMany({
    where: { tenantId, deletedAt: null, kind: "IBADAH", status: "PUBLISHED", startsAt: { gte: dayRange(addDaysYmd(today, 1)).gte, lt: dayRange(addDaysYmd(today, days)).lt } },
    select: { id: true, title: true, startsAt: true, templateId: true, assignments: { where: { personId: { not: null }, ...publishedSeatWhere }, select: { personId: true, ministry: { select: { name: true, teamType: { select: { eventId: true } } } } } } },
    orderBy: { startsAt: "asc" },
  });
  const out = { sent: 0, skipped: 0 };
  for (const e of events) {
    const persons = [...new Set(e.assignments.filter((a) => isLiturgos(a.ministry.name) && !a.ministry.teamType.eventId).map((a) => a.personId!))];
    if (persons.length === 0) continue;
    const pair = await findPairEvent(tenantId, e);
    const ids = [e.id, ...(pair ? [pair.id] : [])];
    const [live, prop] = await Promise.all([
      prisma.eventSetlist.findFirst({ where: { tenantId, eventId: { in: ids }, status: "SHARED", songs: { some: {} } }, select: { id: true } }),
      prisma.setlistProposal.findFirst({ where: { tenantId, eventId: { in: ids }, status: "SUBMITTED" }, select: { id: true } }),
    ]);
    if (live || prop) continue;
    const by = new Map<string, Lines[]>(persons.map((p) => [p, [{ at: e.startsAt, text: e.title }]]));
    const r = await sendPerPerson(tenantId, "LAGU_PENGINGAT", by, () => ({
      title: `Lagu ${pairTitle([e.title, ...(pair ? [pair.title] : [])])} belum diajukan`,
      body: `${dayShort(e.startsAt)}: Anda bertugas sebagai Liturgos/WL. Susun lagunya lalu ajukan ke Penjadwal.`, url: `/saya?acara=${encodeURIComponent(e.id)}&tab=lagu`,
    }), `lagu-ingat:${e.id}`);
    out.sent += r.sent; out.skipped += r.skipped;
  }
  return out;
}

// ───────── Pengingat H-1 rapat kelompok ─────────
export async function remindTomorrowMeetings(tenantId: string, now = new Date()) {
  const tomorrow = addDaysYmd(localParts(now).date, 1);
  const range = dayRange(tomorrow);
  const meetings = await prisma.event.findMany({
    where: { tenantId, deletedAt: null, kind: "RAPAT", status: "PUBLISHED", startsAt: range },
    select: { startsAt: true, groupId: true, isOnline: true, onlineReminder: true, group: { select: { name: true } }, room: { select: { name: true } }, participants: { where: { personId: { not: null }, status: { in: ["INVITED", "PRESENT"] } }, select: { personId: true } } },
  });
  const by = new Map<string, Lines[]>();
  const active = await activeMemberKeys(meetings.map((m) => m.groupId)); // yang sudah keluar dari kelompok tidak diingatkan lagi
  for (const m of meetings.filter((x) => !(x.isOnline && !x.onlineReminder))) for (const p of onlyActiveMembers(m.participants, m.groupId, active)) push(by, p.personId!, { at: m.startsAt, text: `${hm(m.startsAt)} ${m.group ? `Rapat ${m.group.name}` : "Rapat"} · ${m.room.name}` });
  return sendPerPerson(tenantId, "KELOMPOK_H1", by, (lines) => ({ title: "Besok ada rapat", body: `${dayShort(range.gte)}: ${limitedList(lines.map((l) => l.text), 3)}.`, url: "/rapat" }), `h1:kelompok:${tomorrow}`);
}

// ───────── Pengingat H-1 ibadah online untuk penerima tautan ─────────
/**
 * Ibadah online besok yang pengingatnya menyala. Penerima: pembicara, dan penerima tautan (semua orang yang punya akun, atau anggota komunitas yang dipilih).
 * Petugas acara itu tidak ikut di sini karena sudah mendapat pengingat tugas (PELAYAN_H1, bertanda Online). Rapat online diingatkan lewat pengingat rapat kelompok.
 * Pesan tidak memuat tautan: tautan dibuka di aplikasi, tempat hak lihatnya dicek.
 */
export async function remindTomorrowOnline(tenantId: string, now = new Date()) {
  const tomorrow = addDaysYmd(localParts(now).date, 1);
  const events = await prisma.event.findMany({
    where: { tenantId, deletedAt: null, kind: "IBADAH", status: "PUBLISHED", isOnline: true, onlineReminder: true, startsAt: dayRange(tomorrow) },
    select: { title: true, startsAt: true, speakerPersonId: true, onlineCommunityIds: true, assignments: { where: { personId: { not: null }, ...publishedSeatWhere }, select: { personId: true } } },
    orderBy: { startsAt: "asc" },
  });
  const out = { events: events.length, recipients: 0, sent: 0 };
  if (!events.length) return out;

  const everyone = events.some((e) => e.onlineCommunityIds.length === 0);
  const allUsers = everyone ? await prisma.user.findMany({ where: { tenantId, isActive: true, deletedAt: null }, select: { id: true, personId: true } }) : [];
  const commIds = [...new Set(events.flatMap((e) => e.onlineCommunityIds))];
  const commRows = commIds.length ? await prisma.personCommunity.findMany({ where: { communityId: { in: commIds }, person: { tenantId, deletedAt: null } }, select: { personId: true, communityId: true } }) : [];
  const personUser = await userIdsForPersons(tenantId, [...new Set([...commRows.map((r) => r.personId), ...events.flatMap((e) => (e.speakerPersonId ? [e.speakerPersonId] : []))])]);

  const lines = new Map<string, Lines[]>(); // userId → baris
  const add = (userId: string | undefined, line: Lines) => { if (userId) lines.set(userId, [...(lines.get(userId) ?? []), line]); };
  for (const e of events) {
    const line = { at: e.startsAt, text: `${hm(e.startsAt)} ${e.title}` };
    const staff = new Set(e.assignments.map((a) => a.personId!));
    const got = new Set<string>(); // satu orang satu baris per acara
    const give = (userId: string | undefined, personId: string | null) => {
      if (!userId || got.has(userId) || (personId && staff.has(personId))) return;
      got.add(userId); add(userId, line);
    };
    if (e.speakerPersonId) give(personUser.get(e.speakerPersonId), null); // pembicara selalu diingatkan, juga bila ia petugas (kecil kemungkinannya)
    if (e.onlineCommunityIds.length === 0) for (const u of allUsers) give(u.id, u.personId);
    else for (const r of commRows) if (e.onlineCommunityIds.includes(r.communityId)) give(personUser.get(r.personId), r.personId);
  }
  out.recipients = lines.size;

  // orang dengan isi pesan yang sama dikirim sekaligus
  const groups = new Map<string, { ids: string[]; lines: Lines[] }>();
  for (const [userId, ls] of lines) {
    const key = sorted([...ls]).map((l) => l.text).join("|");
    const g = groups.get(key) ?? { ids: [], lines: sorted([...ls]) };
    g.ids.push(userId); groups.set(key, g);
  }
  for (const g of groups.values()) {
    const r = await notifyUsers(tenantId, g.ids, {
      kind: "ONLINE_H1", dedupeKey: `h1:online:${tomorrow}`,
      title: "Besok ada ibadah online", body: `${dayShort(dayRange(tomorrow).gte)}: ${limitedList(g.lines.map((l) => l.text), 3)}. Buka aplikasi untuk tautannya.`, url: "/",
    });
    out.sent += r.sent.length;
  }
  return out;
}

// ───────── Penjadwal ─────────
/** Akun yang berperan sebagai penjadwal tanpa batas tim (Superadmin dan Penjadwal), ditambah pemegang jabatan Admin Tim Usher dan PAW di kelompok TKI. Admin Tim biasa tidak ikut karena cakupannya terbatas. */
export async function schedulerUserIds(tenantId: string): Promise<string[]> {
  const users = await prisma.user.findMany({
    where: { tenantId, isActive: true, deletedAt: null, roles: { some: {} } },
    select: { id: true, personId: true, roles: { select: { teamTypeId: true, role: { select: { code: true, isSuperadmin: true, permissions: { select: { permission: { select: { code: true } } } } } } } } },
  });
  return users.filter((u) => {
    const au: AuthUser = {
      userId: u.id, tenantId, personId: u.personId,
      roles: u.roles.map((r) => ({ code: r.role.code, isSuperadmin: r.role.isSuperadmin, teamTypeId: r.teamTypeId })),
      permissions: [...new Set(u.roles.flatMap((r) => r.role.permissions.map((p) => p.permission.code)))],
    };
    return can(au, "event.write") && teamScope(au) === null;
  }).map((u) => u.id).concat(await adminHolderUserIds(tenantId, TKI_ADMIN_KINDS)).filter((id, i, a) => a.indexOf(id) === i); // ditambah pemegang jabatan Admin Tim Usher/PAW
}

/** Penanda "sudah diberi tahu" per akun dan kunci, disimpan di log notifikasi supaya satu hal tidak diumumkan berulang. */
async function markedKeys(userId: string, keys: string[]): Promise<Set<string>> {
  if (!keys.length) return new Set();
  const rows = await prisma.notificationLog.findMany({ where: { userId, dedupeKey: { in: keys } }, select: { dedupeKey: true } });
  return new Set(rows.map((r) => r.dedupeKey));
}
const writeMarkers = (tenantId: string, userId: string, kind: NotifKind, keys: string[], label: string) =>
  keys.length ? prisma.notificationLog.createMany({ data: keys.map((dedupeKey) => ({ tenantId, userId, kind, dedupeKey, title: "Penanda pengingat", body: label.slice(0, 200), devices: 0 })), skipDuplicates: true }) : Promise.resolve();

type UnfilledEvent = { id: string; title: string; startsAt: Date };

/** Ibadah terbit 7 hari terakhir yang sudah selesai tetapi kehadirannya belum diisi sama sekali. */
async function unfilledAttendance(tenantId: string, now: Date): Promise<UnfilledEvent[]> {
  const today = localParts(now).date;
  const events = await prisma.event.findMany({
    where: { tenantId, deletedAt: null, kind: "IBADAH", status: "PUBLISHED", endsAt: { lt: now }, startsAt: { gte: zonedToUtc(addDaysYmd(today, -7), "00:00") } },
    select: { id: true, title: true, startsAt: true, attendanceSummary: { select: { id: true } }, attendances: { select: { id: true }, take: 1 } },
    orderBy: { startsAt: "asc" },
  });
  return events.filter((e) => !e.attendanceSummary && e.attendances.length === 0).map((e) => ({ id: e.id, title: e.title, startsAt: e.startsAt }));
}

/**
 * Kirim pengingat kehadiran ke satu akun untuk acara-acara ini: sekali setelah acara selesai, dan sekali lagi bila sudah 3 hari atau lebih.
 * `prefix` memisahkan penanda pengingat Penjadwal ("hadir") dari Petugas Absen ("absen"), jadi akun dengan dua peran tidak saling menutupi.
 * Mengembalikan true bila ada pesan yang terkirim.
 */
async function sendAttendanceReminder(tenantId: string, userId: string, events: UnfilledEvent[], today: string, kind: "PENJADWAL_KEHADIRAN" | "ABSEN_BELUM", prefix: "hadir" | "absen"): Promise<boolean> {
  const marked = await markedKeys(userId, events.flatMap((e) => [`${prefix}:${e.id}:1`, `${prefix}:${e.id}:2`]));
  const need: { e: UnfilledEvent; stage: 1 | 2 }[] = [];
  for (const e of events) {
    const stage = attendanceStage(diffDaysYmd(today, localParts(e.startsAt).date), { first: marked.has(`${prefix}:${e.id}:1`), second: marked.has(`${prefix}:${e.id}:2`) });
    if (stage) need.push({ e, stage });
  }
  if (!need.length) return false;
  const again = need.some((n) => n.stage === 2);
  const staff = kind === "ABSEN_BELUM";
  const r = await notifyUsers(tenantId, [userId], {
    kind, dedupeKey: `${prefix}:run:${today}`,
    title: staff ? (again ? "Kehadiran acara Anda masih kosong" : "Mohon isi kehadiran acara") : again ? "Kehadiran masih belum diisi" : "Kehadiran belum diisi",
    body: `${limitedList(need.map((n) => `${n.e.title} (${shortDay(n.e.startsAt)})`), 3)}.`,
    url: staff ? (need.length === 1 ? `/hadir/${need[0]!.e.id}` : "/saya") : "/jadwal",
  });
  if (!r.sent.length) return false;
  await writeMarkers(tenantId, userId, kind, need.flatMap((n) => (n.stage === 2 ? [`${prefix}:${n.e.id}:1`, `${prefix}:${n.e.id}:2`] : [`${prefix}:${n.e.id}:1`])), need.map((n) => n.e.title).join("; "));
  return true;
}

/** Kehadiran belum diisi, untuk Superadmin dan Penjadwal (semua acara). Acara 7 hari terakhir saja. */
export async function remindAttendance(tenantId: string, now = new Date()) {
  const today = localParts(now).date;
  const unfilled = await unfilledAttendance(tenantId, now);
  const out = { events: unfilled.length, recipients: 0, sent: 0 };
  if (!unfilled.length) return out;
  const users = await schedulerUserIds(tenantId);
  out.recipients = users.length;
  await inBatches(users, 5, async (userId) => { if (await sendAttendanceReminder(tenantId, userId, unfilled, today, "PENJADWAL_KEHADIRAN", "hadir")) out.sent++; });
  return out;
}

/** Kehadiran belum diisi, untuk Petugas Absen: hanya acara tempat ia ditugaskan (itu satu-satunya yang boleh ia isi). Penjadwal tidak ikut di sini. */
export async function remindAttendanceStaff(tenantId: string, now = new Date()) {
  const today = localParts(now).date;
  const unfilled = await unfilledAttendance(tenantId, now);
  const out = { events: unfilled.length, recipients: 0, sent: 0 };
  if (!unfilled.length) return out;
  const [users, schedulers] = await Promise.all([
    prisma.user.findMany({ where: { tenantId, isActive: true, deletedAt: null, personId: { not: null }, roles: { some: { role: { code: "PETUGAS_ABSEN" } } } }, select: { id: true, personId: true } }),
    schedulerUserIds(tenantId),
  ]);
  const skip = new Set(schedulers); // yang juga Penjadwal sudah menerima pengingat semua acara
  const staff = users.filter((u) => !skip.has(u.id));
  if (!staff.length) return out;
  const seats = await prisma.eventAssignment.findMany({ where: { tenantId, eventId: { in: unfilled.map((e) => e.id) }, personId: { in: staff.map((u) => u.personId!) }, ...publishedSeatWhere }, select: { eventId: true, personId: true } });
  const mine = new Map<string, Set<string>>();
  for (const s of seats) mine.set(s.personId!, (mine.get(s.personId!) ?? new Set()).add(s.eventId));
  out.recipients = staff.length;
  await inBatches(staff, 5, async (u) => {
    const ids = mine.get(u.personId!);
    if (!ids?.size) return;
    if (await sendAttendanceReminder(tenantId, u.id, unfilled.filter((e) => ids.has(e.id)), today, "ABSEN_BELUM", "absen")) out.sent++;
  });
  return out;
}

/** Pelanggaran aturan yang BARU muncul sejak pemeriksaan sebelumnya, satu ringkasan per penjadwal. */
export async function remindNewViolations(tenantId: string, now = new Date()) {
  const today = localParts(now).date;
  const admin: AuthUser = { userId: "cron", tenantId, personId: null, roles: [{ code: "SUPERADMIN", isSuperadmin: true, teamTypeId: null }], permissions: [] };
  const found: { key: string; text: string }[] = [];
  for (let page = 1; page <= 5; page++) {
    const r = await listViolations(admin, { page, pageSize: 100 });
    for (const ev of r.items) for (const v of ev.violations) found.push({ key: `aturan:${ev.id}:${v.code}:${shortHash(v.message)}`, text: `${ev.title} (${shortDay(new Date(ev.startsAt))}): ${v.label}` });
    if (page >= r.pages) break;
  }
  const out = { violations: found.length, recipients: 0, sent: 0 };
  if (!found.length) return out;
  const users = await schedulerUserIds(tenantId);
  out.recipients = users.length;
  await inBatches(users, 5, async (userId) => {
    const marked = await markedKeys(userId, found.map((f) => f.key));
    const fresh = found.filter((f) => !marked.has(f.key));
    if (!fresh.length) return;
    const r = await notifyUsers(tenantId, [userId], {
      kind: "PENJADWAL_ATURAN", dedupeKey: `aturan:run:${today}`,
      title: fresh.length === 1 ? "Ada 1 pelanggaran aturan baru" : `Ada ${fresh.length} pelanggaran aturan baru`,
      body: `${limitedList(fresh.map((f) => f.text), 2)}.`, url: "/jadwal/pemeriksaan",
    });
    if (!r.sent.length) return;
    out.sent++;
    await writeMarkers(tenantId, userId, "PENJADWAL_ATURAN", fresh.map((f) => f.key), fresh.map((f) => f.text).join("; "));
  });
  return out;
}

// ───────── Ringkasan awal bulan ─────────
/** Tiap akun menerima ringkasan acara, posisi, latihan, dan rapat miliknya di bulan berjalan. Tidak ada isi = tidak ada pesan. */
export async function monthlyDigest(tenantId: string, now = new Date()) {
  const mb = monthBounds(localParts(now).date);
  const range = { gte: zonedToUtc(mb.from, "00:00"), lt: zonedToUtc(mb.next, "00:00") };
  const [seats, meetings] = await Promise.all([
    prisma.eventAssignment.findMany({
      where: { tenantId, personId: { not: null }, ...publishedSeatWhere, event: { deletedAt: null, kind: "IBADAH", status: "PUBLISHED", startsAt: range } },
      select: { id: true, personId: true, ministry: { select: { name: true, teamType: { select: { name: true, eventId: true } } } }, event: { select: { id: true, title: true, startsAt: true, rehearsals: { where: { deletedAt: null }, select: { startsAt: true, participantIds: true } } } } },
    }),
    prisma.meetingParticipant.findMany({
      where: { personId: { not: null }, status: { in: ["INVITED", "PRESENT"] }, event: { tenantId, deletedAt: null, kind: "RAPAT", status: "PUBLISHED", startsAt: range } },
      select: { personId: true, event: { select: { startsAt: true, groupId: true, group: { select: { name: true } } } } },
    }),
  ]);

  type Item = Lines & { type: "acara" | "latihan" | "rapat" };
  const by = new Map<string, Item[]>();
  const add = (pid: string, it: Item) => by.set(pid, [...(by.get(pid) ?? []), it]);
  const perEvent = new Map<string, { personId: string; title: string; startsAt: Date; positions: string[] }>();
  const rehSeen = new Set<string>();
  for (const s of seats) {
    const k = `${s.personId}|${s.event.id}`;
    const cur = perEvent.get(k) ?? { personId: s.personId!, title: s.event.title, startsAt: s.event.startsAt, positions: [] };
    const pos = seatName(s.ministry, s.ministry.teamType);
    if (!cur.positions.includes(pos)) cur.positions.push(pos);
    perEvent.set(k, cur);
    for (const r of s.event.rehearsals.filter((x) => inSession(x, s.id))) {
      const rk = `${s.personId}|${r.startsAt.getTime()}`;
      if (rehSeen.has(rk)) continue; // latihan kembar dihitung satu
      rehSeen.add(rk);
      add(s.personId!, { type: "latihan", at: r.startsAt, text: `${shortDay(r.startsAt)} latihan ${s.event.title}` });
    }
  }
  for (const e of perEvent.values()) add(e.personId, { type: "acara", at: e.startsAt, text: `${shortDay(e.startsAt)} ${e.title} (${e.positions.join(", ")})` });
  const activeMeet = await activeMemberKeys(meetings.map((m) => m.event.groupId));
  for (const m of meetings.filter((x) => !x.event.groupId || activeMeet.has(memberKey(x.event.groupId, x.personId!)))) add(m.personId!, { type: "rapat", at: m.event.startsAt, text: `${shortDay(m.event.startsAt)} rapat ${m.event.group?.name ?? "kelompok"}` });

  const accounts = await userIdsForPersons(tenantId, [...by.keys()]);
  const out = { people: by.size, sent: 0, skipped: 0 };
  await inBatches([...by.entries()], 5, async ([personId, items]) => {
    const userId = accounts.get(personId);
    if (!userId || items.length === 0) { out.skipped++; return; }
    const list = items.sort((a, b) => a.at.getTime() - b.at.getTime());
    const count = (t: Item["type"]) => list.filter((i) => i.type === t).length;
    const r = await notifyUsers(tenantId, [userId], {
      kind: "PELAYAN_BULANAN", dedupeKey: `bulanan:${mb.month}`,
      title: `Jadwal Anda bulan ${MONTHS[mb.monthIndex]} ${mb.year}`,
      body: `${digestSummary({ acara: count("acara"), latihan: count("latihan"), rapat: count("rapat") })} ${limitedList(list.map((i) => i.text), 4)}.`, url: "/saya",
    });
    if (r.sent.length) out.sent++; else out.skipped++;
  });
  return out;
}

// ───────── Pengingat cadangan ─────────
/** Superadmin yang belum mengunduh cadangan dalam 25 hari terakhir diingatkan sekali sebulan. */
export async function remindBackup(tenantId: string, now = new Date()) {
  const mb = monthBounds(localParts(now).date);
  const supers = await prisma.user.findMany({ where: { tenantId, isActive: true, deletedAt: null, roles: { some: { role: { isSuperadmin: true } } } }, select: { id: true } });
  const since = new Date(now.getTime() - 25 * 86_400_000);
  const out = { sent: 0, skipped: 0 };
  for (const s of supers) {
    const recent = await prisma.auditLog.count({ where: { tenantId, userId: s.id, action: "backup.download", createdAt: { gte: since } } });
    if (recent > 0) { out.skipped++; continue; }
    const r = await notifyUsers(tenantId, [s.id], {
      kind: "CADANGAN_BULANAN", dedupeKey: `cadangan:${mb.month}`, url: "/pengaturan?tab=cadangan",
      title: "Waktunya unduh cadangan data",
      body: "Unduh cadangan Excel di Pengaturan > Cadangan, lalu simpan di tempat aman milik gereja.",
    });
    if (r.sent.length) out.sent++; else out.skipped++;
  }
  return out;
}

/**
 * Bersihkan catatan notifikasi lama supaya penyimpanan database tidak naik tanpa batas (satu baris per penerima per pesan).
 * Hanya jenis yang kuncinya terikat tanggal (satu pesan per hari atau bulan): setelah lewat, kunci itu tidak pernah dicek lagi.
 * Dibiarkan: pemberitahuan dan pembatalan yang terikat acara, serta "Penanda pengingat" (mencegah pengumuman ulang untuk hal yang masih berlaku).
 */
const DATE_BOUND_KINDS: NotifKind[] = ["PELAYAN_ALERT", "CADANGAN_BULANAN", "ULANG_TAHUN", "PELAYAN_H1", "ONLINE_H1", "KELOMPOK_H1", "PELAYAN_BULANAN", "PENJADWAL_KEHADIRAN", "PENJADWAL_ATURAN", "ABSEN_BELUM", "RUANGAN_H1", "RUANGAN_CATAT", "LAGU_PENGINGAT"];
export async function pruneNotificationLog(tenantId: string, now = new Date()) {
  const r = await prisma.notificationLog.deleteMany({
    where: { tenantId, kind: { in: DATE_BOUND_KINDS }, createdAt: { lt: logCutoff(now) }, NOT: { title: "Penanda pengingat" } },
  });
  return { dihapus: r.count };
}

/** Jalankan satu pekerjaan dengan aman: kegagalan satu pekerjaan tidak menghentikan yang lain. */
export async function safely<T>(name: string, fn: () => Promise<T>): Promise<T | { error: string }> {
  try { return await fn(); } catch (e) { console.error(`[cron] ${name}`, e); return { error: e instanceof Error ? e.message : "gagal" }; }
}

// ───────── Ulang tahun jemaat: pagi hari, ke semua akun aktif ─────────
/**
 * Satu pesan gabungan per akun berisi semua yang berulang tahun hari ini. Ulang tahun pemilik akun itu sendiri tidak diikutkan
 * di pesannya; bila hanya dia yang berulang tahun, ia tidak menerima apa pun. Pemilik yang mematikan jenis ULANG_TAHUN dilewati oleh notifyUsers.
 */
export async function remindBirthdays(tenantId: string, now = new Date()) {
  const today = localParts(now).date;
  const people = await prisma.person.findMany({
    where: { tenantId, deletedAt: null, birthDate: { not: null } },
    select: { id: true, name: true, nickname: true, birthDate: true },
  });
  const todays = birthdaysOn(people.map((p) => ({ ...p, birthDate: p.birthDate! })), today);
  const out = { birthdays: todays.length, recipients: 0, sent: 0, skipped: 0 };
  if (!todays.length) return out;

  const users = await prisma.user.findMany({ where: { tenantId, isActive: true, deletedAt: null }, select: { id: true, personId: true } });
  // akun dikelompokkan menurut daftar nama yang diterimanya (hampir semua akun menerima daftar yang sama)
  const groups = new Map<string, { names: string[]; userIds: string[] }>();
  for (const u of users) {
    const names = todays.filter((b) => b.personId !== u.personId).map((b) => b.name);
    if (!names.length) { out.skipped++; continue; }
    const key = names.join("|");
    const g = groups.get(key) ?? { names, userIds: [] };
    g.userIds.push(u.id);
    groups.set(key, g);
  }
  for (const g of groups.values()) {
    out.recipients += g.userIds.length;
    const r = await notifyUsers(tenantId, g.userIds, { kind: "ULANG_TAHUN", dedupeKey: `ultah:${today}`, ...birthdayMessage(g.names), url: "/" });
    out.sent += r.sent.length;
    out.skipped += g.userIds.length - r.sent.length;
  }
  return out;
}
