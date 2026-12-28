import { createHash } from "node:crypto";
import { sayaEventUrl } from "./notifyLinks";
import { excerpt } from "./devotionRules";
import { inSession } from "./rehearsalRules";
import { seatName } from "./seatRules";
import { prisma } from "./prisma";
import { conflict, notFound } from "./errors";
import { notifyUsers, userIdsForPersons } from "./notify";
import { mailConfigured } from "./mailer";
import { audienceLabel, audienceOptions, seatInAudience, type StaffAudience } from "./notifyAudience";
import { dayShort, hm } from "./ui";
import { buildAnnouncement, pairTitle, serviceTag, type AnnounceTeam } from "./announcement";
import { findPairEvent } from "./events";
import type { AuthUser } from "./rbac";
import type { NotifKind } from "./notificationKinds";
import { publishedSeatWhere } from "./staffPublish";

const PREFIX = (eventId: string) => `diberitahu:${eventId}:`;

async function loadEvent(tenantId: string, eventId: string) {
  const e = await prisma.event.findFirst({
    where: { id: eventId, tenantId, deletedAt: null, kind: "IBADAH" },
    include: {
      room: { select: { name: true } },
      rehearsals: { where: { deletedAt: null }, orderBy: { seq: "asc" }, select: { startsAt: true, endsAt: true, participantIds: true, room: { select: { name: true } } } },
      assignments: { where: { personId: { not: null }, ...publishedSeatWhere }, include: { person: { select: { name: true } }, ministry: { select: { name: true, teamType: { select: { name: true, eventId: true } } } } }, orderBy: { sortOrder: "asc" } },
    },
  });
  if (!e) throw notFound("Acara");
  return e;
}
type LoadedEvent = Awaited<ReturnType<typeof loadEvent>>;

/**
 * Acara ini beserta pasangannya (Ibadah Minggu 1 dan 2 di hari yang sama), urut menurut jam. Keduanya selalu berkaitan, jadi pemberitahuan
 * dan draf pengumuman memuat keduanya. `onlyPublished`: pasangan yang belum terbit tidak ikut (untuk pesan yang benar-benar dikirim).
 */
async function loadWithPair(tenantId: string, eventId: string, onlyPublished: boolean): Promise<LoadedEvent[]> {
  const e = await loadEvent(tenantId, eventId);
  const hit = await findPairEvent(tenantId, e);
  if (!hit || (onlyPublished && hit.status !== "PUBLISHED")) return [e];
  const pair = await loadEvent(tenantId, hit.id);
  return [e, pair].sort((x, y) => x.startsAt.getTime() - y.startsAt.getTime());
}

/** Tim khusus acara yang sudah ada orangnya, urut kemunculan. Tiap tim jadi satu pilihan penerima. */
function extraTeams(events: LoadedEvent[]): string[] {
  const out: string[] = [];
  for (const e of events) for (const s of e.assignments) if (s.personId && s.ministry.teamType.eventId && !out.includes(s.ministry.teamType.name)) out.push(s.ministry.teamType.name);
  return out;
}
const optionsFor = (events: LoadedEvent[]) => audienceOptions(extraTeams(events));

type RehRow = { startsAt: Date; endsAt: Date; room: { name: string } };
type PersonSeats = { parts: { event: LoadedEvent; positions: string[] }[]; rehearsals: RehRow[] };

/** Orang yang punya kursi di acara-acara ini untuk satu kelompok penerima, beserta posisinya per ibadah. */
function peopleFor(events: LoadedEvent[], audience: StaffAudience) {
  const out = new Map<string, PersonSeats>();
  for (const e of events) {
    for (const s of e.assignments) {
      if (!s.personId || !seatInAudience(audience, s.ministry.teamType.name, s.ministry.name, !!s.ministry.teamType.eventId)) continue;
      const cur = out.get(s.personId) ?? { parts: [], rehearsals: [] };
      let part = cur.parts.find((x) => x.event.id === e.id);
      if (!part) { part = { event: e, positions: [] }; cur.parts.push(part); }
      const pos = seatName(s.ministry, s.ministry.teamType);
      if (!part.positions.includes(pos)) part.positions.push(pos);
      cur.rehearsals.push(...e.rehearsals.filter((r) => inSession(r, s.id))); // hanya latihan yang mewajibkan kursi ini
      out.set(s.personId, cur);
    }
  }
  return out;
}

/**
 * Posisi satu orang sebagai teks. Posisi yang dipegang di SEMUA ibadah yang dihitung (`total`) ditulis apa adanya ("Drum"),
 * tidak diulang per ibadah; yang hanya di sebagian diberi tanda ibadahnya ("PIC (Ibadah I)").
 */
function positionsText(parts: PersonSeats["parts"], total: number): string {
  const at = new Map<string, LoadedEvent[]>();
  for (const x of parts) for (const pos of x.positions) at.set(pos, [...(at.get(pos) ?? []), x.event]);
  return [...at].map(([pos, evs]) => (total > 1 && evs.length < total ? `${pos} (${evs.map((e) => serviceTag(e.title)).join(" & ")})` : pos)).join(", ");
}

/** Latihan semua acara digabung; sesi kembar (jam dan ruangan sama) dihitung satu. */
function mergedRehearsals(events: LoadedEvent[]) { return mergeRehearsalRows(events.flatMap((e) => e.rehearsals)); }
function mergeRehearsalRows(rows: RehRow[]) {
  const seen = new Set<string>();
  const out: { startsAt: Date; endsAt: Date; room: string }[] = [];
  for (const r of rows) {
    const key = `${r.startsAt.getTime()}|${r.endsAt.getTime()}|${r.room.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ startsAt: r.startsAt, endsAt: r.endsAt, room: r.room.name });
  }
  return out.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

/** Draf pengumuman WhatsApp untuk satu kelompok penerima: petugas dikelompokkan per tim dan posisi, tiap ibadah sendiri-sendiri. */
function draftFor(events: LoadedEvent[], audience: StaffAudience): string {
  const services = events.map((e) => {
    const teams: AnnounceTeam[] = [];
    for (const s of e.assignments) {
      if (!s.personId || !s.person || !seatInAudience(audience, s.ministry.teamType.name, s.ministry.name, !!s.ministry.teamType.eventId)) continue;
      let t = teams.find((x) => x.team === s.ministry.teamType.name);
      if (!t) { t = { team: s.ministry.teamType.name, seats: [] }; teams.push(t); }
      let seat = t.seats.find((x) => x.position === s.ministry.name);
      if (!seat) { seat = { position: s.ministry.name, names: [] }; t.seats.push(seat); }
      if (!seat.names.includes(s.person.name)) seat.names.push(s.person.name);
    }
    return { title: e.title, startsAt: e.startsAt, endsAt: e.endsAt, room: e.room.name, teams };
  });
  return buildAnnouncement({
    services, rehearsals: mergedRehearsals(events), draft: events.some((e) => e.status !== "PUBLISHED"),
    audienceLabel: audience === "ALL" ? undefined : audienceLabel(audience) ?? undefined,
  });
}

const when = (e: { startsAt: Date; endsAt: Date }) => `${dayShort(e.startsAt)}, ${hm(e.startsAt)}–${hm(e.endsAt)}`;

/** Ringkasan untuk dialog: berapa orang per kelompok, berapa yang bisa dijangkau, dan kapan terakhir dikirim. */
export async function staffNotifyInfo(u: AuthUser, eventId: string) {
  const events = await loadWithPair(u.tenantId, eventId, false);
  const e = events.find((x) => x.id === eventId)!;
  const per = optionsFor(events).map((a) => ({ audience: a.value, label: a.label, hint: a.hint, people: peopleFor(events, a.value) }));
  const all = new Set(per.flatMap((p) => [...p.people.keys()]));
  const accounts = await userIdsForPersons(u.tenantId, [...all]);
  const devices = accounts.size
    ? await prisma.pushSubscription.findMany({ where: { userId: { in: [...accounts.values()] } }, select: { userId: true }, distinct: ["userId"] })
    : [];
  const withDevice = new Set(devices.map((d) => d.userId));
  const pushUsers = new Set(withDevice); // yang notifikasi HP-nya aktif
  if (mailConfigured() && accounts.size) {
    // email terverifikasi juga bisa dijangkau (cadangan bila notifikasi HP belum aktif)
    const mails = await prisma.user.findMany({ where: { id: { in: [...accounts.values()] }, emailVerifiedAt: { not: null } }, select: { id: true } });
    for (const m of mails) withDevice.add(m.id);
  }
  const reachable = (ids: string[]) => ids.filter((pid) => { const uid = accounts.get(pid); return !!uid && withDevice.has(uid); }).length;
  /** Keadaan notifikasi satu orang: HP aktif, hanya email, akun ada tetapi belum aktif, atau belum punya akun. */
  const statusOf = (pid: string): "PUSH" | "EMAIL" | "NONE" | "NOACCOUNT" => {
    const uid = accounts.get(pid);
    if (!uid) return "NOACCOUNT";
    return pushUsers.has(uid) ? "PUSH" : withDevice.has(uid) ? "EMAIL" : "NONE";
  };
  const names = new Map(events.flatMap((x) => x.assignments.flatMap((s) => (s.personId && s.person ? [[s.personId, s.person.name] as const] : []))));
  const last = await prisma.notificationLog.findFirst({
    where: { tenantId: u.tenantId, kind: "PELAYAN_DIBERITAHU", OR: events.map((x) => ({ dedupeKey: { startsWith: PREFIX(x.id) } })) },
    orderBy: { createdAt: "desc" }, select: { createdAt: true },
  });
  return {
    status: e.status,
    ended: events.every((x) => x.endsAt.getTime() < Date.now()),
    /** Ibadah yang ikut dalam pemberitahuan dan draf (Ibadah Minggu 1 dan 2 berpasangan), untuk keterangan di dialog. */
    services: events.map((x) => ({ title: x.title, status: x.status })),
    audiences: per.map((p) => ({
      audience: p.audience, label: p.label, hint: p.hint, people: p.people.size, reachable: reachable([...p.people.keys()]),
      /** Daftar nama beserta posisi dan keadaan notifikasinya (urut nama), untuk daftar yang bisa dilipat di dialog. */
      members: [...p.people.entries()]
        .map(([pid, v]) => ({ name: names.get(pid) ?? "—", positions: [positionsText(v.parts, events.length)], status: statusOf(pid) }))
        .sort((a, b) => a.name.localeCompare(b.name, "id")),
      draft: draftFor(events, p.audience),
    })),
    lastSentAt: last?.createdAt.toISOString() ?? null,
  };
}

/**
 * Kirim pemberitahuan jadwal ke pelayan di acara yang sudah terbit. Tiap orang menerima satu pesan berisi posisinya;
 * untuk Ibadah Minggu 1 dan 2 (berpasangan, dan sama-sama terbit) satu pesan memuat posisi di kedua ibadah.
 */
export async function sendStaffNotice(u: AuthUser, eventId: string, audience: StaffAudience) {
  const events = await loadWithPair(u.tenantId, eventId, true);
  const e = events.find((x) => x.id === eventId)!;
  if (e.status !== "PUBLISHED") throw conflict("Hanya acara yang sudah terbit yang bisa diberitahukan ke pelayan. Terbitkan jadwalnya dulu.");
  if (events.every((x) => x.endsAt.getTime() < Date.now())) throw conflict("Acara ini sudah selesai.");
  const people = peopleFor(events, audience);
  if (people.size === 0) throw conflict("Belum ada pelayan yang terjadwal untuk kelompok ini di acara tersebut.");

  const accounts = await userIdsForPersons(u.tenantId, [...people.keys()]);
  const stamp = Date.now();
  const out = { total: people.size, sent: 0, noAccount: 0, noDevice: 0, off: 0, failed: 0 };

  const entries = [...people.entries()];
  for (let i = 0; i < entries.length; i += 5) {
    await Promise.all(entries.slice(i, i + 5).map(async ([personId, info]) => {
      const userId = accounts.get(personId);
      if (!userId) { out.noAccount++; return; }
      const rehearsals = mergeRehearsalRows(info.rehearsals).slice(0, 3).map((r) => `${dayShort(r.startsAt)} ${hm(r.startsAt)}`).join("; ");
      const rehearsalText = rehearsals ? ` Latihan: ${rehearsals}.` : "";
      const mine = info.parts.map((x) => x.event); // ibadah tempat orang ini bertugas
      // satu ibadah: "Min, 20 Des, 08.00–10.00 · Ruang. Posisi: A." Dua ibadah: jam keduanya sekali jalan, ruangan dan posisi tidak diulang.
      const sameRoom = mine.every((x) => x.room.name === mine[0]!.room.name);
      const body = mine.length === 1
        ? `${when(mine[0]!)} · ${mine[0]!.room.name}. Posisi: ${positionsText(info.parts, 1)}.${rehearsalText}`
        : `${dayShort(mine[0]!.startsAt)}, ${mine.map((x) => `${serviceTag(x.title)} ${hm(x.startsAt)}–${hm(x.endsAt)}${sameRoom ? "" : ` ${x.room.name}`}`).join(", ")}${sameRoom ? ` · ${mine[0]!.room.name}` : ""}. Posisi: ${positionsText(info.parts, mine.length)}.${rehearsalText}`;
      const title = `Jadwal pelayanan: ${pairTitle(mine.map((x) => x.title))}`;
      const r = await notifyUsers(u.tenantId, [userId], { kind: "PELAYAN_DIBERITAHU", dedupeKey: `${PREFIX(eventId)}${stamp}`, title, body, url: sayaEventUrl(mine[0]!.id) });
      if (r.sent.length) out.sent++;
      else if (r.off.length) out.off++;
      else if (r.failed.length) out.failed++;
      else out.noDevice++;
    }));
  }
  return out;
}

type SeatRef = { personId: string; ministryId: string };

/**
 * Kabari pelayan bila kursinya di acara yang SUDAH terbit berubah: yang dilepas diberi tahu tugasnya dialihkan,
 * yang baru diberi tahu dijadwalkan. Acara draf, dibatalkan, atau sudah selesai tidak mengirim apa pun.
 */
export async function notifySeatChange(tenantId: string, eventId: string, c: { removed?: SeatRef; added?: SeatRef }) {
  const e = await prisma.event.findFirst({ where: { id: eventId, tenantId, deletedAt: null, kind: "IBADAH" }, include: { room: { select: { name: true } } } });
  if (!e || e.status !== "PUBLISHED" || e.endsAt.getTime() < Date.now()) return;
  const refs = [c.removed, c.added].filter((x): x is SeatRef => !!x);
  const [accounts, ministries] = await Promise.all([
    userIdsForPersons(tenantId, refs.map((r) => r.personId)),
    prisma.ministry.findMany({ where: { id: { in: refs.map((r) => r.ministryId) } }, select: { id: true, name: true, teamType: { select: { name: true, eventId: true } } } }),
  ]);
  const name = new Map(ministries.map((m) => [m.id, seatName(m, m.teamType)]));
  const stamp = Date.now();
  const place = `${when(e)} · ${e.room.name}`;
  if (c.removed && accounts.get(c.removed.personId)) {
    await notifyUsers(tenantId, [accounts.get(c.removed.personId)!], {
      kind: "PELAYAN_BATAL", dedupeKey: `ganti:${eventId}:keluar:${c.removed.personId}:${stamp}`,
      title: `Jadwal diganti: ${e.title}`, body: `${place}. Anda tidak lagi bertugas sebagai ${name.get(c.removed.ministryId) ?? "pelayan"}.`, url: "/saya",
    });
  }
  if (c.added && accounts.get(c.added.personId)) {
    await notifyUsers(tenantId, [accounts.get(c.added.personId)!], {
      kind: "PELAYAN_BATAL", dedupeKey: `ganti:${eventId}:masuk:${c.added.personId}:${stamp}`,
      title: `Jadwal baru: ${e.title}`, body: `Anda dijadwalkan sebagai ${name.get(c.added.ministryId) ?? "pelayan"} · ${place}.`, url: sayaEventUrl(eventId),
    });
  }
}

/** Kabari semua pelayan yang punya kursi di acara yang baru dibatalkan. Dipanggil hanya bila acaranya sudah terbit dan belum selesai. */
export async function notifyEventCancelled(tenantId: string, eventId: string) {
  const e = await loadEvent(tenantId, eventId);
  const people = peopleFor([e], "ALL");
  if (people.size === 0) return;
  const accounts = await userIdsForPersons(tenantId, [...people.keys()]);
  const stamp = Date.now();
  const entries = [...people.entries()];
  for (let i = 0; i < entries.length; i += 5) {
    await Promise.all(entries.slice(i, i + 5).map(async ([personId, info]) => {
      const userId = accounts.get(personId);
      if (!userId) return;
      await notifyUsers(tenantId, [userId], {
        kind: "PELAYAN_BATAL", dedupeKey: `batal:${eventId}:${stamp}`,
        title: `Acara dibatalkan: ${e.title}`, body: `${when(e)} · ${e.room.name} dibatalkan. Tugas Anda (${info.parts[0]?.positions.join(", ")}) tidak jadi.`, url: "/saya",
      });
    }));
  }
}


/** Siapa yang bisa dijangkau: akun dengan notifikasi HP aktif, atau (cadangan) email terverifikasi. */
async function reachableUsers(tenantId: string, personIds: string[]) {
  const accounts = await userIdsForPersons(tenantId, personIds);
  const ids = [...accounts.values()];
  const reach = new Set<string>();
  if (ids.length) {
    for (const d of await prisma.pushSubscription.findMany({ where: { userId: { in: ids } }, select: { userId: true }, distinct: ["userId"] })) reach.add(d.userId);
    if (mailConfigured()) for (const m of await prisma.user.findMany({ where: { id: { in: ids }, emailVerifiedAt: { not: null } }, select: { id: true } })) reach.add(m.id);
  }
  return { accounts, reach };
}

/**
 * Berapa orang per kelompok penerima untuk acara ini (dan pasangannya), dan berapa yang bisa dijangkau lewat notifikasi.
 * Dipakai dialog pilihan penerima setiap kali sesuatu mau dibagikan ke pelayan.
 */
export async function staffAudienceCounts(tenantId: string, eventId: string) {
  const events = await loadWithPair(tenantId, eventId, true);
  const per = optionsFor(events).map((a) => ({ audience: a.value, label: a.label, hint: a.hint, people: peopleFor(events, a.value) }));
  const { accounts, reach } = await reachableUsers(tenantId, [...new Set(per.flatMap((p) => [...p.people.keys()]))]);
  return per.map((p) => ({ audience: p.audience, label: p.label, hint: p.hint, people: p.people.size, reachable: [...p.people.keys()].filter((pid) => { const uid = accounts.get(pid); return !!uid && reach.has(uid); }).length }));
}

/**
 * Kirim satu notifikasi ke orang yang bertugas di acara ini dan pasangannya (hanya yang sudah terbit), menurut kelompok penerima.
 * `build` menyusun isi pesan per orang dari ibadah dan posisinya. Hasilnya dihitung seperti pemberitahuan jadwal.
 */
export async function notifyEventStaff(
  tenantId: string, eventId: string, audience: StaffAudience, kind: NotifKind, dedupeKey: string,
  build: (p: { mine: { id: string; title: string; startsAt: Date }[]; positions: string }) => { title: string; body: string; url?: string },
) {
  const events = await loadWithPair(tenantId, eventId, true);
  const people = peopleFor(events, audience);
  const accounts = await userIdsForPersons(tenantId, [...people.keys()]);
  const out = { total: people.size, sent: 0, noAccount: 0, noDevice: 0, off: 0, failed: 0 };
  const entries = [...people.entries()];
  for (let i = 0; i < entries.length; i += 5) {
    await Promise.all(entries.slice(i, i + 5).map(async ([personId, info]) => {
      const userId = accounts.get(personId);
      if (!userId) { out.noAccount++; return; }
      const msg = build({ mine: info.parts.map((x) => ({ id: x.event.id, title: x.event.title, startsAt: x.event.startsAt })), positions: positionsText(info.parts, events.length) });
      const r = await notifyUsers(tenantId, [userId], { kind, dedupeKey, title: msg.title, body: msg.body, url: msg.url ?? "/saya" });
      if (r.sent.length) out.sent++;
      else if (r.off.length) out.off++;
      else if (r.failed.length) out.failed++;
      else out.noDevice++;
    }));
  }
  return out;
}

/**
 * Catatan hasil latihan baru: kabari peserta sesinya (kursi yang diwajibkan di sesi itu), kecuali penulisnya.
 * Hanya acara terbit yang belum selesai. Kunci pesan memuat isi catatan, jadi menyimpan ulang catatan yang sama tidak mengirim lagi.
 */
export async function notifyRehearsalNote(tenantId: string, sessionIds: string[], writerPersonId: string | null, text: string) {
  const sessions = await prisma.rehearsalSession.findMany({
    where: { id: { in: sessionIds }, tenantId, deletedAt: null },
    select: {
      id: true, startsAt: true, participantIds: true,
      event: { select: { id: true, title: true, status: true, endsAt: true, deletedAt: true, assignments: { where: { personId: { not: null }, ...publishedSeatWhere }, select: { id: true, personId: true } } } },
    },
  });
  const per = new Map<string, { sessionId: string; eventId: string; title: string; startsAt: Date }>();
  for (const s of sessions) {
    const e = s.event;
    if (e.deletedAt || e.status !== "PUBLISHED" || e.endsAt.getTime() < Date.now()) continue;
    for (const a of e.assignments) {
      if (!a.personId || a.personId === writerPersonId || per.has(a.personId) || !inSession(s, a.id)) continue;
      per.set(a.personId, { sessionId: s.id, eventId: e.id, title: e.title, startsAt: s.startsAt });
    }
  }
  const accounts = await userIdsForPersons(tenantId, [...per.keys()]);
  const hash = createHash("sha1").update(text).digest("hex").slice(0, 10);
  const entries = [...per.entries()];
  for (let i = 0; i < entries.length; i += 5) {
    await Promise.all(entries.slice(i, i + 5).map(async ([personId, p]) => {
      const userId = accounts.get(personId);
      if (!userId) return;
      await notifyUsers(tenantId, [userId], {
        kind: "LATIHAN_CATATAN", dedupeKey: `latihan-catatan:${p.sessionId}:${hash}`,
        title: `Catatan hasil latihan: ${p.title}`, body: `Latihan ${dayShort(p.startsAt)}. ${excerpt(text, 110)}`,
        url: sayaEventUrl(p.eventId),
      });
    }));
  }
}
