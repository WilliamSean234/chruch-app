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
    select: { id: true, eventId: true, startsAt: true, endsAt: true, teamTypeIds: true },
  });
  return numberRehearsals(sessions, (eid) => group.get(eid) ?? eid);
}

/**
 * Label tim untuk judul latihan (id sesi → "Drama" atau "Drama & Handmime"); sesi semua tim tidak masuk peta.
 * Dipakai bersama nomor: "Latihan 1 · Drama".
 */
export async function rehearsalTeamLabels(tenantId: string, sessions: { id: string; teamTypeIds: string[] }[]): Promise<Map<string, string>> {
  const scoped = sessions.filter((s) => s.teamTypeIds.length);
  const out = new Map<string, string>();
  if (!scoped.length) return out;
  const ids = [...new Set(scoped.flatMap((s) => s.teamTypeIds))];
  const names = new Map((await prisma.teamType.findMany({ where: { tenantId, id: { in: ids } }, select: { id: true, name: true } })).map((t) => [t.id, t.name]));
  for (const s of scoped) out.set(s.id, scopeLabel(s.teamTypeIds.map((id) => names.get(id)).filter((n): n is string => !!n)));
  return out;
}
