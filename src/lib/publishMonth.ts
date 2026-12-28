import { z } from "zod";
import { prisma } from "./prisma";
import { ApiError, forbidden } from "./errors";
import { asCommittee, ownedEventIds } from "./committee";
import { zonedToUtc } from "./time";
import { isLockedByAge } from "./eventStatusFlow";
import { publishEvent } from "./eventStatus";
import { setStaffPublished } from "./staffStatus";
import { audit } from "./audit";
import { can, isSuperadmin, type AuthUser } from "./rbac";

export const monthQuery = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) });
export const publishManyBody = z.object({ ids: z.array(z.string().uuid()).min(1, "Pilih minimal satu acara").max(200), /** Sekalian terbitkan petugas TKI (EBM diterbitkan Admin Tim EBM sendiri). */ staffTki: z.boolean().optional() });

export type DraftOfMonth = { id: string; number: string; title: string; startsAt: string; seatsTotal: number; seatsFilled: number };

/** Acara ibadah berstatus draf pada satu bulan (WIB), untuk dialog "Terbitkan jadwal bulan ini". Yang sudah terkunci (lewat 2 bulan) tidak ikut. */
export async function draftsOfMonth(u: AuthUser, month: string): Promise<DraftOfMonth[]> {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  const rows = await prisma.event.findMany({
    where: { tenantId: u.tenantId, deletedAt: null, kind: "IBADAH", status: "DRAFT", startsAt: { gte: zonedToUtc(`${month}-01`, "00:00"), lt: zonedToUtc(`${next}-01`, "00:00") } },
    select: { id: true, number: true, title: true, startsAt: true, assignments: { select: { personId: true } }, template: { select: { ownerGroupId: true, schedulerCanEdit: true } } },
    orderBy: { startsAt: "asc" },
    take: 300,
  });
  // Penjadwal: semua draf kecuali acara yang diurus kelompok lain; anggota kelompok berhak: hanya acara dari template kelompoknya
  const own = new Set(await ownedEventIds(u));
  const mayPublish = (e: (typeof rows)[number]) => own.has(e.id) || (can(u, "event.publish") && (!e.template?.ownerGroupId || e.template.schedulerCanEdit || isSuperadmin(u)));
  return rows.filter((e) => mayPublish(e) && !isLockedByAge(e.startsAt)).map((e) => ({
    id: e.id, number: e.number, title: e.title, startsAt: e.startsAt.toISOString(),
    seatsTotal: e.assignments.length, seatsFilled: e.assignments.filter((a) => a.personId).length,
  }));
}

export type PublishManyResult = { published: number; staffPublished: number; failed: { id: string; title: string; message: string }[] };

/**
 * Terbitkan banyak acara sekaligus (acara draf yang dipilih). Satu per satu: yang gagal (mis. sudah terbit, terkunci) dilaporkan
 * dan tidak menggagalkan yang lain. Hanya mengubah status; pemberitahuan ke pelayan tetap lewat "Beri tahu pelayan".
 */
export async function publishMany(u: AuthUser, ids: string[], opts: { staffTki?: boolean } = {}): Promise<PublishManyResult> {
  const uniq = [...new Set(ids)];
  const titles = new Map((await prisma.event.findMany({ where: { tenantId: u.tenantId, id: { in: uniq } }, select: { id: true, title: true, startsAt: true } })).map((e) => [e.id, e.title] as const));
  const out: PublishManyResult = { published: 0, staffPublished: 0, failed: [] };
  const done: string[] = [];
  for (const id of uniq) {
    try {
      const eu = await asCommittee(u, id); // acara yang diurus kelompok lain: Penjadwal tidak boleh menerbitkan
      if (!can(eu, "event.publish")) throw forbidden("Acara ini diurus kelompok lain; kamu hanya bisa melihatnya.");
      await publishEvent(eu, id);
      out.published++;
      done.push(id);
      if (opts.staffTki) {
        try { await setStaffPublished(eu, id, "TKI", true); out.staffPublished++; }
        catch (e) { if (e instanceof ApiError) out.failed.push({ id, title: titles.get(id) ?? "Acara", message: `Acara terbit, tetapi petugas TKI belum: ${e.message}` }); else throw e; }
      }
    } catch (e) {
      if (e instanceof ApiError) out.failed.push({ id, title: titles.get(id) ?? "Acara", message: e.message });
      else throw e;
    }
  }
  if (done.length) await audit({ tenantId: u.tenantId, userId: u.userId, action: "event.publish-bulk", entity: "Event", entityId: done[0]!, payload: { count: done.length, ids: done.slice(0, 50), failed: out.failed.length } });
  return out;
}
