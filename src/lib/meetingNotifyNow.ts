import { prisma } from "./prisma";
import { audit } from "./audit";
import { conflict, forbidden } from "./errors";
import type { AuthUser } from "./rbac";
import { accessTo, loadMeeting } from "./meetings";
import { notifyUsers, userIdsForPersons } from "./notify";
import { when } from "./meetingNotify";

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
