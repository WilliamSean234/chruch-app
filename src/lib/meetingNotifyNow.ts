import { prisma } from "./prisma";
import { mailConfigured } from "./mailer";
import { audit } from "./audit";
import { conflict, forbidden } from "./errors";
import type { AuthUser } from "./rbac";
import { accessTo, loadMeeting } from "./meetings";
import { notifyUsers, userIdsForPersons } from "./notify";
import { when } from "./meetingNotify";
import { dayLong, hm } from "./ui";
import { openOnlineUrl } from "./meetingCrypto";

/**
 * Kirim kabar rapat sekarang (tombol Beri tahu peserta di rapat yang sudah terbit). Isi pesan sama dengan rapat baru: kelompok, hari, jam.
 * Tekan dua kali dalam 10 menit tidak mengirim ulang. Mengembalikan jumlah supaya pengirim tahu siapa yang tidak terjangkau.
 */
export async function notifyMeetingNow(u: AuthUser, id: string) {
  const cur = await loadMeeting(u, id);
  const a = await accessTo(u, cur.group.id);
  if (!a.canManage) throw forbidden("Anda tidak punya hak memberi tahu peserta rapat ini.");
  if (cur.status === "CANCELLED") throw conflict("Rapat ini sudah dibatalkan.");
  if (cur.endsAt.getTime() <= Date.now()) throw conflict("Rapat ini sudah lewat.");
  const rows = await prisma.meetingParticipant.findMany({ where: { eventId: id, personId: { not: null } }, select: { personId: true } });
  const people = [...new Set(rows.map((r) => r.personId!))].filter((p) => p !== u.personId);
  const accounts = await userIdsForPersons(u.tenantId, people);
  const m = { id, startsAt: cur.startsAt, endsAt: cur.endsAt };
  const r = await notifyUsers(u.tenantId, [...accounts.values()].filter((x) => x !== u.userId), {
    kind: "RAPAT_KABAR", dedupeKey: `rapat:${id}:manual:${Math.floor(Date.now() / 600000)}`, title: "Rapat kelompok", body: `${cur.group.name}: ${when(m)}.`, url: `/rapat/${id}`,
  });
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "meeting.notify", entity: "Event", entityId: id, payload: { people: people.length, sent: r.sent.length } });
  return { people: people.length, sent: r.sent.length, off: r.off.length, noDevice: r.noDevice.length, duplicate: r.duplicate.length, failed: r.failed.length, noAccount: people.length - accounts.size };
}

type Status = "PUSH" | "EMAIL" | "NONE" | "NOACCOUNT";

/**
 * Isi dialog Beri tahu peserta: berapa peserta kelompok yang punya akun dan sudah mengaktifkan notifikasi.
 * Nama peserta hanya dikirim ke anggota kelompok (daftar peserta adalah isi rapat); selain itu hanya jumlahnya.
 */
export async function meetingNotifyInfo(u: AuthUser, id: string) {
  const cur = await loadMeeting(u, id);
  const a = await accessTo(u, cur.group.id);
  if (!a.canManage) throw forbidden("Anda tidak punya hak memberi tahu peserta rapat ini.");
  const rows = await prisma.meetingParticipant.findMany({ where: { eventId: id, personId: { not: null } }, select: { personId: true, person: { select: { name: true } } } });
  const peopleMap = new Map(rows.filter((r) => r.personId !== u.personId).map((r) => [r.personId!, r.person?.name ?? "—"] as const));
  const accounts = await userIdsForPersons(u.tenantId, [...peopleMap.keys()]);
  const userIds = [...accounts.values()];
  const devices = userIds.length ? await prisma.pushSubscription.findMany({ where: { userId: { in: userIds } }, select: { userId: true }, distinct: ["userId"] }) : [];
  const push = new Set(devices.map((d) => d.userId));
  const reach = new Set(push);
  if (mailConfigured() && userIds.length) {
    const mails = await prisma.user.findMany({ where: { id: { in: userIds }, emailVerifiedAt: { not: null } }, select: { id: true } });
    for (const m of mails) reach.add(m.id);
  }
  const statusOf = (pid: string): Status => {
    const uid = accounts.get(pid);
    if (!uid) return "NOACCOUNT";
    return push.has(uid) ? "PUSH" : reach.has(uid) ? "EMAIL" : "NONE";
  };
  const members = [...peopleMap.entries()].map(([pid, name]) => ({ name, status: statusOf(pid) })).sort((x, y) => x.name.localeCompare(y.name, "id"));
  // Draf untuk grup WhatsApp. Topik dan tautan online hanya untuk anggota kelompok (isi rapat); pengelola yang bukan anggota hanya mendapat hari, jam, dan tempat.
  const place = cur.isOnline ? "Rapat Online" : cur.room.name;
  let link: string | null = null;
  if (cur.isOnline && cur.onlineUrl && a.caps.isMember) { try { link = openOnlineUrl(cur.id, cur.onlineUrl); } catch { link = null; } }
  const draft = [
    `*Rapat Kelompok ${cur.group.name}*`,
    `🗓 ${dayLong(cur.startsAt)}`,
    `🕖 ${hm(cur.startsAt)}–${hm(cur.endsAt)} WIB`,
    `📍 ${cur.isOnline ? "Rapat Online" : (/^ruang(an)?\b/i.test(place) ? place : `Ruang ${place}`)}${link ? `\nLink: ${link}` : ""}`,
    ...(a.caps.isMember && cur.title ? ["", `Topik Rapat : ${cur.title}`] : []),
  ].join("\n");
  const last = await prisma.notificationLog.findFirst({ where: { tenantId: u.tenantId, kind: "RAPAT_KABAR", dedupeKey: { startsWith: `rapat:${id}:` } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  return {
    groupName: cur.group.name,
    cancelled: cur.status === "CANCELLED",
    ended: cur.endsAt.getTime() <= Date.now(),
    people: members.length,
    reachable: members.filter((m) => m.status === "PUSH" || m.status === "EMAIL").length,
    members: a.caps.isMember ? members : null,
    draft,
    lastSentAt: last?.createdAt.toISOString() ?? null,
  };
}
