import { prisma } from "./prisma";
import { afterResponse, notifyUsers, userIdsForPersons } from "./notify";
import { dayShort, hm } from "./ui";

/**
 * Pemberitahuan rapat kelompok ke peserta yang punya akun: rapat baru, jadwal berubah, dibatalkan.
 * Rapat adalah isi yang bisa tertutup, jadi pesan hanya memuat nama kelompok, hari, dan jam. Judul, topik, alasan, ruangan, dan tautan tidak ikut.
 * Pembuat rapat tidak diberi tahu tentang perbuatannya sendiri. Dijalankan setelah respons dikirim, dan kegagalan tidak menggagalkan perubahan rapat.
 */
type Meeting = { id: string; startsAt: Date; endsAt: Date };

async function recipients(tenantId: string, eventIds: string[], exceptUserId: string): Promise<string[]> {
  const rows = await prisma.meetingParticipant.findMany({ where: { eventId: { in: eventIds }, personId: { not: null } }, select: { personId: true } });
  const accounts = await userIdsForPersons(tenantId, [...new Set(rows.map((r) => r.personId!))]);
  return [...accounts.values()].filter((id) => id !== exceptUserId);
}

export const when = (m: Meeting) => `${dayShort(m.startsAt)}, ${hm(m.startsAt)}–${hm(m.endsAt)}`;

function send(tenantId: string, actorUserId: string, eventIds: string[], endsAt: Date, n: { dedupeKey: string; title: string; body: string; url: string }) {
  if (endsAt.getTime() <= Date.now()) return; // rapat yang sudah lewat tidak perlu dikabarkan
  afterResponse(async () => {
    const to = await recipients(tenantId, eventIds, actorUserId);
    if (to.length) await notifyUsers(tenantId, to, { kind: "RAPAT_KABAR", ...n });
  });
}

export function announceMeetingCreated(tenantId: string, actorUserId: string, groupName: string, m: Meeting) {
  send(tenantId, actorUserId, [m.id], m.endsAt, { dedupeKey: `rapat:${m.id}:baru`, title: "Rapat baru", body: `${groupName}: ${when(m)}.`, url: `/rapat/${m.id}` });
}

export function announceMeetingSeries(tenantId: string, actorUserId: string, groupName: string, first: Meeting, count: number) {
  send(tenantId, actorUserId, [first.id], new Date(Date.now() + 1), {
    dedupeKey: `rapat:${first.id}:seri`, title: "Rapat rutin baru", body: `${groupName}: ${count} pertemuan, mulai ${when(first)}.`, url: `/rapat/${first.id}`,
  });
}

/** Jam, tanggal, atau tempat (ruangan atau online) berubah. `placeKey` membedakan perubahan tempat supaya simpan ulang yang sama tidak mengirim dua kali. */
export function announceMeetingChanged(tenantId: string, actorUserId: string, groupName: string, m: Meeting, timeChanged: boolean, placeKey: string) {
  send(tenantId, actorUserId, [m.id], m.endsAt, {
    dedupeKey: `rapat:${m.id}:ubah:${m.startsAt.getTime()}:${m.endsAt.getTime()}:${placeKey}`,
    title: "Jadwal rapat berubah",
    body: timeChanged ? `${groupName}: kini ${when(m)}.` : `${groupName} ${dayShort(m.startsAt)}: tempat atau cara hadir berubah. Buka untuk melihatnya.`,
    url: `/rapat/${m.id}`,
  });
}

export function announceMeetingCancelled(tenantId: string, actorUserId: string, groupName: string, ms: Meeting[]) {
  const first = [...ms].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0]!;
  const last = [...ms].sort((a, b) => b.endsAt.getTime() - a.endsAt.getTime())[0]!;
  send(tenantId, actorUserId, ms.map((x) => x.id), last.endsAt, {
    dedupeKey: `rapat:${first.id}:batal:${ms.length}`,
    title: ms.length > 1 ? "Rapat dibatalkan" : "Rapat dibatalkan",
    body: ms.length > 1 ? `${groupName}: ${ms.length} rapat dibatalkan, mulai ${when(first)}.` : `${groupName}: ${when(first)} dibatalkan.`,
    url: `/rapat/${first.id}`,
  });
}
