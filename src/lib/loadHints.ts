import { prisma } from "./prisma";
import { teamScope, type AuthUser } from "./rbac";
import { localParts, zonedToUtc } from "./time";
import { loadHint, seatLabel, shiftDay, type HintService, type LoadHint, type LoadRuleInfo } from "./loadStats";
import { getLoadRule } from "./loadRule";

/**
 * Petunjuk beban untuk orang-orang yang dijadwalkan pada satu acara: apakah mereka melayani dalam beberapa hari SEBELUM atau SESUDAH acara ini
 * (tinggi = dalam `highDays` hari, sedang = dalam `mediumDays` hari). Jadi mengedit acara yang lebih awal pun melihat tugas minggu-minggu berikutnya. Dipakai editor acara dan pemilih orang, supaya Penjadwal tidak perlu
 * membuka halaman Beban dulu. Acara yang masih draf IKUT dihitung (jadwal sedang disusun), yang dibatalkan tidak. Tugas di hari acara yang
 * sama (mis. Ibadah Minggu 1 dan 2) tidak dihitung. Admin Tim hanya melihat tugas di timnya sendiri, seperti di halaman Beban.
 */
export async function loadHintsFor(u: AuthUser, ev: { id: string; startsAt: Date }, personIds: string[], rule?: LoadRuleInfo): Promise<{ rule: LoadRuleInfo; hints: Map<string, LoadHint> }> {
  const r = rule ?? (await getLoadRule(u.tenantId));
  const hints = new Map<string, LoadHint>();
  if (personIds.length === 0) return { rule: r, hints };
  const day = localParts(ev.startsAt).date;
  const scope = teamScope(u);
  const rows = await prisma.eventAssignment.findMany({
    where: {
      tenantId: u.tenantId, personId: { in: personIds },
      ...(scope ? { teamTypeId: { in: scope } } : {}),
      event: { deletedAt: null, kind: "IBADAH", status: { not: "CANCELLED" }, id: { not: ev.id }, startsAt: { gte: zonedToUtc(shiftDay(day, -r.mediumDays), "00:00"), lt: zonedToUtc(shiftDay(day, r.mediumDays + 1), "00:00") } },
    },
    select: { personId: true, slotNo: true, ministry: { select: { name: true } }, event: { select: { startsAt: true, title: true, status: true } } },
    take: 5_000,
  });
  const by = new Map<string, HintService[]>();
  for (const x of rows) {
    const list = by.get(x.personId!) ?? [];
    list.push({ day: localParts(x.event.startsAt).date, title: x.event.title, seat: seatLabel(x.ministry.name, x.slotNo), draft: x.event.status === "DRAFT" });
    by.set(x.personId!, list);
  }
  for (const id of personIds) hints.set(id, loadHint(day, by.get(id) ?? [], r));
  return { rule: r, hints };
}

/** Untuk layar: peta id orang → petunjuk. */
export async function eventLoadHints(u: AuthUser, eventId: string, canSeeDraft: boolean) {
  const e = await prisma.event.findFirst({
    where: { id: eventId, tenantId: u.tenantId, deletedAt: null, kind: "IBADAH" },
    select: { id: true, startsAt: true, status: true, assignments: { where: { personId: { not: null } }, select: { personId: true } } },
  });
  if (!e || (e.status === "DRAFT" && !canSeeDraft)) return null;
  const ids = [...new Set(e.assignments.map((a) => a.personId!))];
  const { rule, hints } = await loadHintsFor(u, e, ids);
  return { rule, hints: Object.fromEntries(hints) };
}
