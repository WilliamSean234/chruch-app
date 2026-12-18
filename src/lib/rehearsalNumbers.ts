import { prisma } from "./prisma";
import { localParts } from "./time";
import { isSundayPair } from "./seatRules";
import { numberRehearsals, scopeLabel } from "./rehearsalRules";

/**
 * Nomor latihan (id sesi → nomor) untuk sesi-sesi milik `eventIds`, dihitung menurut urutan waktu dan sama untuk
 * Ibadah Minggu 1 dan 2 di hari yang sama. Dipakai di semua tempat yang menampilkan "Latihan N", jadi nomor tidak
 * pernah bergantung pada urutan latihan dibuat atau dihapus.
 */
export async function rehearsalNumbers(tenantId: string, eventIds: string[]): Promise<Map<string, number>> {
  const ids = [...new Set(eventIds)];
  if (!ids.length) return new Map();
  const evs = await prisma.event.findMany({
    where: { tenantId, id: { in: ids } },
    select: { id: true, startsAt: true, templateId: true, template: { select: { name: true } } },
  });
  const withTemplate = evs.filter((e) => e.template);
  const group = new Map<string, string>(evs.map((e) => [e.id, e.id]));
  const all = new Set(ids);
  if (withTemplate.length) {
    const from = new Date(Math.min(...withTemplate.map((e) => e.startsAt.getTime())) - 36 * 3600_000);
    const to = new Date(Math.max(...withTemplate.map((e) => e.startsAt.getTime())) + 36 * 3600_000);
    const sameDays = await prisma.event.findMany({
      where: { tenantId, deletedAt: null, kind: "IBADAH", status: { not: "CANCELLED" }, templateId: { not: null }, startsAt: { gte: from, lte: to } },
      select: { id: true, startsAt: true, template: { select: { name: true } } },
    });
    for (const e of withTemplate) {
      const day = localParts(e.startsAt).date;
      const mate = sameDays.find((x) => x.id !== e.id && x.template && localParts(x.startsAt).date === day && isSundayPair(e.template!.name, x.template.name));
      if (mate) { group.set(e.id, [e.id, mate.id].sort().join("+")); group.set(mate.id, [e.id, mate.id].sort().join("+")); all.add(mate.id); }
    }
  }
  const sessions = await prisma.rehearsalSession.findMany({
    where: { tenantId, deletedAt: null, eventId: { in: [...all] } },
    select: { id: true, eventId: true, startsAt: true, endsAt: true },
  });
  return numberRehearsals(sessions, (eid) => group.get(eid) ?? eid);
}

/**
 * Label tim untuk judul latihan (id sesi → "Drama" atau "Drama & Handmime"). Hanya diisi bila sesi-sesi satu acara
 * melibatkan tim yang berbeda-beda (mis. Natal: latihan Ukulele dan latihan Drama); bila semua sesi melibatkan tim yang sama
 * (ibadah biasa), label kosong dan judulnya cukup "Latihan 1". Sesi tanpa peserta tidak diberi label.
 */
export async function rehearsalTeamLabels(tenantId: string, sessions: { id: string; eventId: string; participantIds: string[] }[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const ids = [...new Set(sessions.flatMap((s) => s.participantIds))];
  if (!ids.length) return out;
  const seats = await prisma.eventAssignment.findMany({ where: { tenantId, id: { in: ids } }, select: { id: true, teamTypeId: true, ministry: { select: { teamType: { select: { name: true } } } } } });
  const teamOf = new Map(seats.map((x) => [x.id, { id: x.teamTypeId, name: x.ministry.teamType.name }]));
  // semua sesi acara itu (bukan hanya yang diminta), supaya label tidak berubah menurut rentang tanggal yang sedang dilihat
  const all = await prisma.rehearsalSession.findMany({ where: { tenantId, deletedAt: null, eventId: { in: [...new Set(sessions.map((s) => s.eventId))] } }, select: { id: true, eventId: true, participantIds: true } });
  const extra = [...new Set(all.flatMap((s) => s.participantIds))].filter((x) => !teamOf.has(x));
  if (extra.length) for (const x of await prisma.eventAssignment.findMany({ where: { tenantId, id: { in: extra } }, select: { id: true, teamTypeId: true, ministry: { select: { teamType: { select: { name: true } } } } } })) teamOf.set(x.id, { id: x.teamTypeId, name: x.ministry.teamType.name });
  const teamsOf = (s: { participantIds: string[] }) => new Map(s.participantIds.map((x) => teamOf.get(x)).filter((t): t is { id: string; name: string } => !!t).map((t) => [t.id, t.name] as const));
  const union = new Map<string, Set<string>>(); // eventId → tim yang pernah ikut latihan mana pun
  for (const s of all) { const u = union.get(s.eventId) ?? new Set<string>(); for (const id of teamsOf(s).keys()) u.add(id); union.set(s.eventId, u); }
  for (const s of sessions) {
    const mine = teamsOf(s);
    if (!mine.size || mine.size >= (union.get(s.eventId)?.size ?? 0)) continue; // semua tim yang berlatih ikut: tanpa label
    out.set(s.id, scopeLabel([...mine.values()]));
  }
  return out;
}
