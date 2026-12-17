import { z } from "zod";
import { prisma } from "./prisma";
import { forbidden } from "./errors";
import { can, teamScope, type AuthUser } from "./rbac";
import { ebmMemberTeamIds } from "./ebmAccess";
import { pageOf, pagingQuery, resolvePaging } from "./paging";
import { localParts, zonedToUtc } from "./time";
import { sundayPair } from "./seatRules";
import { pairTitle } from "./announcement";
import { rehearsalNumbers, rehearsalTeamLabels } from "./rehearsalNumbers";
import { inScope } from "./rehearsalRules";
import { eventYears } from "./years";
import { buildXlsx } from "./xlsxWrite";
import { dateText, noteSheet, tableSheet, timeText } from "./backupSheets";
import { buildLoad, displayName, loadFileName, loadRuleText, MAX_RANGE_DAYS, rangeError, seatLabel, shiftDay, teamsText, visitRuleText, VISIT_WINDOW, type IdlePerson, type LoadSeat } from "./loadStats";
import { canEditLoadRule, getLoadRule } from "./loadRule";

export const loadQuery = z
  .object({
    from: z.string(),
    to: z.string(),
    team: z.string().uuid().optional(), // satu tim saja; kosong = semua tim yang boleh dilihat
    all: z.enum(["1"]).optional(), // "1" = semua orang di semua tim (hanya untuk orang EBM, di samping tim mereka sendiri)
    sort: z.enum(["beban", "sedikit", "nama", "tingkat"]).default("beban"),
    level: z.enum(["TINGGI", "SEDANG", "WAJAR", "BELUM"]).optional(), // saring menurut tingkat beban; hanya untuk daftar di layar
    search: z.string().trim().max(80).optional(), // cari nama; hanya untuk daftar di layar

    rehearsal: z.enum(["1"]).optional(), // "1" = latihan ikut dihitung (menentukan jarak antar hari bertugas dan jumlah latihan)
    format: z.enum(["xlsx"]).optional(),
    ...pagingQuery,
  })
  .superRefine((q, ctx) => {
    const e = rangeError(q.from, q.to);
    if (e) ctx.addIssue({ code: "custom", message: e, path: ["from"] });
  });
export type LoadQuery = z.infer<typeof loadQuery>;

/** Batas kursi yang dibaca sekali jalan (rentang paling lama 12 bulan); lewat dari ini hasilnya dipotong dan diberi tanda. */
const MAX_SEATS = 20_000;
/** Batas pencarian "terakhir bertugas sebelum periode" bagi yang belum bertugas. */
const MAX_LAST_LOOKUP = 3_000;

/**
 * Yang boleh melihat: yang boleh mengatur petugas (Superadmin, Penjadwal, Admin Tim) dan orang EBM.
 * Cakupan: tim yang diatur (Admin Tim) ditambah tim EBM sendiri; orang EBM juga boleh memilih melihat semua orang (`all`).
 */
async function accessScope(u: AuthUser, all: boolean): Promise<{ own: string[] | null; scope: string[] | null; canAll: boolean }> {
  const ebm = await ebmMemberTeamIds(u);
  const manager = can(u, "assignment.write");
  if (!manager && !ebm.length) throw forbidden();
  const base = manager ? teamScope(u) : [];
  const own = base === null ? null : [...new Set([...base, ...ebm])];
  const canAll = own !== null && ebm.length > 0;
  if (all && own !== null && !canAll) throw forbidden();
  return { own, scope: all && canAll ? null : own, canAll };
}

/** Untuk rute: boleh membuka laporan ini (pengatur petugas atau orang EBM). */
export async function canViewLoad(u: AuthUser): Promise<boolean> {
  return can(u, "assignment.write") || (await ebmMemberTeamIds(u)).length > 0;
}


type RehearsalHit = { personId: string; personName: string; sessionId: string; eventId: string; at: Date; endsAt: Date; titles: string[]; teamTypeId: string; teamName: string; scope: string[] };

/**
 * Latihan (yang belum dihapus) milik ibadah terbit di rentang waktu itu, satu baris per orang per waktu latihan.
 * Pesertanya sama dengan di jadwal latihan: semua orang yang terjadwal dan wajib latihan. Latihan Ibadah Minggu 1 dan 2 di waktu yang sama
 * (latihan kembar) menjadi satu. Admin Tim hanya melihat orang yang bertugas di timnya (`teamFilter`).
 */
async function rehearsalsOf(tenantId: string, teamFilter: string[] | null, range: { gte: Date; lt?: Date; lte?: Date }, only?: string[]): Promise<RehearsalHit[]> {
  const sessions = await prisma.rehearsalSession.findMany({
    where: {
      tenantId, deletedAt: null,
      startsAt: range,
      event: { deletedAt: null, kind: "IBADAH", status: "PUBLISHED" },
    },
    select: {
      id: true, eventId: true, startsAt: true, endsAt: true, teamTypeIds: true,
      event: {
        select: {
          title: true,
          assignments: {
            where: {
              personId: only ? { in: only } : { not: null }, rehearsalRequired: true,
              ...(teamFilter ? { teamTypeId: { in: teamFilter } } : {}),
            },
            select: { personId: true, teamTypeId: true, person: { select: { name: true, title: true } }, ministry: { select: { teamType: { select: { name: true } } } } },
            orderBy: [{ teamTypeId: "asc" }, { slotNo: "asc" }],
          },
        },
      },
    },
    orderBy: { startsAt: "asc" },
    take: MAX_SEATS,
  });
  const out = new Map<string, RehearsalHit>();
  for (const x of sessions) {
    for (const a of x.event.assignments) {
      if (!a.personId || !inScope(x.teamTypeIds, a.teamTypeId)) continue; // hanya tim yang ikut latihan ini
      const key = `${a.personId}|${x.startsAt.getTime()}`;
      const hit = out.get(key);
      if (hit) { if (!hit.titles.includes(x.event.title)) hit.titles.push(x.event.title); continue; }
      out.set(key, {
        personId: a.personId, personName: a.person ? displayName(a.person) : "Pelayan", sessionId: x.id, eventId: x.eventId, at: x.startsAt, endsAt: x.endsAt,
        titles: [x.event.title], teamTypeId: a.teamTypeId, teamName: a.ministry.teamType.name, scope: x.teamTypeIds,
      });
    }
  }
  return [...out.values()];
}

/**
 * Hitung beban semua orang untuk periode dan tim yang dipilih. Hanya ibadah yang sudah terbit dan tidak dibatalkan; rapat tidak ikut.
 * Admin Tim hanya melihat tugas di timnya sendiri (cakupan tim), termasuk pada rincian dan jumlah total.
 */
async function compute(u: AuthUser, q: LoadQuery) {
  const { own, scope, canAll } = await accessScope(u, q.all === "1");
  if (q.team && own !== null && !own.includes(q.team)) throw forbidden("Anda tidak punya akses untuk tim ini.");
  const teamFilter: string[] | null = q.team ? [q.team] : scope;
  const gte = zonedToUtc(q.from, "00:00");
  const lte = zonedToUtc(q.to, "23:59");
  const eventWhere = { deletedAt: null, kind: "IBADAH", status: "PUBLISHED" } as const;

  const [seatRows, teams, years, capable, rule] = await Promise.all([
    prisma.eventAssignment.findMany({
      where: {
        tenantId: u.tenantId, personId: { not: null },
        ...(teamFilter ? { teamTypeId: { in: teamFilter } } : {}),
        event: { ...eventWhere, startsAt: { gte, lte } },
      },
      select: {
        personId: true, eventId: true, teamTypeId: true, slotNo: true,
        person: { select: { name: true, title: true } },
        ministry: { select: { name: true, teamType: { select: { name: true } } } },
        event: { select: { startsAt: true, title: true, template: { select: { name: true } } } },
      },
      take: MAX_SEATS + 1,
    }),
    prisma.teamType.findMany({
      where: { tenantId: u.tenantId, deletedAt: null, eventId: null, ...(own ? { id: { in: own } } : {}) },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true },
    }),
    eventYears(u.tenantId, "IBADAH"),
    prisma.personMinistry.findMany({
      where: {
        person: { tenantId: u.tenantId, deletedAt: null },
        ministry: { deletedAt: null, ...(teamFilter ? { teamTypeId: { in: teamFilter } } : {}) },
      },
      select: { personId: true, person: { select: { name: true, title: true } }, ministry: { select: { name: true, sortOrder: true } } },
    }),
    getLoadRule(u.tenantId),
  ]);

  const truncated = seatRows.length > MAX_SEATS;
  const seats: LoadSeat[] = seatRows.slice(0, MAX_SEATS).map((s) => ({
    personId: s.personId!, personName: s.person ? displayName(s.person) : "Pelayan", eventId: s.eventId,
    // Ibadah Minggu 1 dan 2 di hari yang sama dihitung satu ibadah
    unit: s.event.template && sundayPair(s.event.template.name) ? `minggu:${localParts(s.event.startsAt).date}` : s.eventId,
    at: s.event.startsAt.toISOString(), day: localParts(s.event.startsAt).date,
    teamTypeId: s.teamTypeId, teamName: s.ministry.teamType.name, ministryName: s.ministry.name,
    title: s.event.title, seat: seatLabel(s.ministry.name, s.slotNo),
  }));

  // latihan (bila dipilih): ikut menentukan jarak antar hari bertugas, tapi tidak dihitung sebagai ibadah, kursi, atau posisi
  if (q.rehearsal) {
    const hits = await rehearsalsOf(u.tenantId, teamFilter, { gte, lte });
    const nums = await rehearsalNumbers(u.tenantId, [...new Set(hits.map((h) => h.eventId))]);
    const labels = await rehearsalTeamLabels(u.tenantId, hits.map((h) => ({ id: h.sessionId, teamTypeIds: h.scope })));
    for (const h of hits) {
      const n = nums.get(h.sessionId);
      const names = pairTitle([...h.titles].sort()).replace(/^ibadah\s+/i, "");
      const team = labels.get(h.sessionId);
      seats.push({
        personId: h.personId, personName: h.personName, eventId: h.eventId, unit: `latihan:${h.at.getTime()}`,
        at: h.at.toISOString(), day: localParts(h.at).date,
        teamTypeId: h.teamTypeId, teamName: h.teamName, ministryName: "Latihan",
        title: `Latihan${n ? ` ${n}` : ""}${team ? ` · ${team}` : ""} · ${names}`, seat: "", kind: "LATIHAN",
      });
    }
  }

  // calon yang bisa melayani di tim yang dilihat (untuk menampilkan yang belum bertugas)
  const byPerson = new Map<string, { name: string; ms: { name: string; order: number }[] }>();
  for (const c of capable) {
    const e = byPerson.get(c.personId) ?? { name: displayName(c.person), ms: [] };
    e.ms.push({ name: c.ministry.name, order: c.ministry.sortOrder });
    byPerson.set(c.personId, e);
  }
  const idle: IdlePerson[] = [...byPerson].map(([id, e]) => ({ id, name: e.name, ministries: e.ms.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, "id")).map((m) => m.name) }));

  // terakhir bertugas sebelum periode, hanya untuk yang belum bertugas di periode ini
  const served = new Set(seats.map((s) => s.personId));
  const idleIds = idle.filter((p) => !served.has(p.id)).map((p) => p.id);
  const lastBefore = new Map<string, string>();
  if (idleIds.length) {
    const prev = await prisma.eventAssignment.findMany({
      where: {
        tenantId: u.tenantId, personId: { in: idleIds },
        ...(teamFilter ? { teamTypeId: { in: teamFilter } } : {}),
        event: { ...eventWhere, startsAt: { lt: gte } },
      },
      select: { personId: true, event: { select: { startsAt: true } } },
      orderBy: { event: { startsAt: "desc" } },
      take: MAX_LAST_LOOKUP,
    });
    for (const r of prev) if (r.personId && !lastBefore.has(r.personId)) lastBefore.set(r.personId, r.event.startsAt.toISOString());
  }

  // hari tugas SEBELUM periode (sampai `mediumDays` hari ke belakang) bagi yang bertugas di periode ini, supaya tugas pertama di periode ikut dibandingkan
  const prior = new Map<string, string[]>();
  const priorRehearsal = new Map<string, string[]>();
  if (served.size) {
    // aturan hari ke gereja butuh paling sedikit 6 hari ke belakang
    const backFrom = zonedToUtc(shiftDay(q.from, -Math.max(rule.mediumDays, VISIT_WINDOW)), "00:00");
    const back = await prisma.eventAssignment.findMany({
      where: {
        tenantId: u.tenantId, personId: { in: [...served] },
        ...(teamFilter ? { teamTypeId: { in: teamFilter } } : {}),
        event: { ...eventWhere, startsAt: { gte: backFrom, lt: gte } },
      },
      select: { personId: true, event: { select: { startsAt: true } } },
      take: MAX_SEATS,
    });
    for (const r of back) {
      const list = prior.get(r.personId!) ?? [];
      list.push(localParts(r.event.startsAt).date);
      prior.set(r.personId!, list);
    }
    if (q.rehearsal) {
      for (const h of await rehearsalsOf(u.tenantId, teamFilter, { gte: backFrom, lt: gte }, [...served])) {
        const list = priorRehearsal.get(h.personId) ?? [];
        list.push(localParts(h.at).date);
        priorRehearsal.set(h.personId, list);
      }
    }
  }

  const { rows, summary } = buildLoad(seats, idle, lastBefore, q.sort, rule, prior, priorRehearsal, !!q.rehearsal);
  return { rows, summary, rule, teams, years, truncated, scoped: scope !== null, canAll, teamLabel: q.team ? teams.find((t) => t.id === q.team)?.name ?? "" : "" };
}

/** Daftar berhalaman untuk layar. */
export async function listLoad(u: AuthUser, q: LoadQuery) {
  const pg = resolvePaging(q);
  const d = await compute(u, q);
  const needle = q.search?.toLowerCase();
  const rows = d.rows.filter((r) => (!needle || r.name.toLowerCase().includes(needle)) && (!q.level || r.level === q.level));
  return {
    ...pageOf(rows.slice(pg.skip, pg.skip + pg.take), rows.length, pg),
    summary: d.summary,
    rule: d.rule,
    canEditRule: canEditLoadRule(u),
    scoped: d.scoped,
    canAll: d.canAll,
    truncated: d.truncated,
    options: { teams: d.teams, years: d.years },
  };
}

/** Berkas Excel: semua baris (tanpa paging) plus lembar petunjuk cara membaca angkanya. */
export async function loadWorkbook(u: AuthUser, q: LoadQuery) {
  const d = await compute(u, q);
  const LEVEL = { BELUM: "Belum bertugas", TINGGI: "Perlu jeda", SEDANG: "Jeda singkat", WAJAR: "" } as const;
  const withR = !!q.rehearsal;
  const table = tableSheet(
    "Ritme pelayanan",
    [
      { head: "Nama", width: 30 }, { head: "Posisi utama", width: 22 }, { head: "Ibadah", width: 10 }, ...(withR ? [{ head: "Latihan", width: 10 }] : []), { head: "Kursi", width: 10 },
      { head: "Rincian per tim (ibadah)", width: 40 }, { head: "Terakhir bertugas", width: 18 }, { head: "Jarak terdekat antar ibadah (hari)", width: 16 }, ...(withR ? [{ head: `Hari ke gereja terpadat (dalam ${VISIT_WINDOW} hari)`, width: 18 }] : []), { head: "Keterangan", width: 16 }, { head: withR ? "Jadwal (tanggal, jam, ibadah atau latihan, posisi)" : "Jadwal (tanggal, jam, ibadah, posisi)", width: 90 },
    ],
    d.rows.map((r) => [r.name, r.main, r.events, ...(withR ? [r.rehearsals] : []), r.seats, teamsText(r.teams), r.last ? dateText(new Date(r.last)) : "", r.closest ? r.closest.gap : "", ...(withR ? [r.busiest ? r.busiest.visits : ""] : []), LEVEL[r.level],
      r.services.map((x) => `${dateText(new Date(x.at))} ${timeText(new Date(x.at))} ${x.title}${x.seat ? ` (${x.seat})` : ""}`).join("; ")]),
  );
  const note = noteSheet("Petunjuk", [
    "# Cara membaca statistik ritme pelayanan",
    `- Periode: ${q.from} sampai ${q.to}${d.teamLabel ? ` · Tim: ${d.teamLabel}` : d.scoped ? " · Hanya tim yang menjadi tanggung jawab Anda" : " · Semua tim"}.`,
    "- Yang dihitung hanya ibadah yang sudah terbit dan tidak dibatalkan. Rapat tidak ikut. Ini angka jadwal, bukan kehadiran sebenarnya.",
    ...(withR ? [`- Latihan ikut dihitung: tiap orang yang wajib latihan dihitung hadir di latihan itu. Latihan tidak ikut aturan jarak antar ibadah (latihan Kamis dan Sabtu sebelum ibadah Minggu itu wajar), tetapi ikut aturan hari ke gereja: ${visitRuleText(d.rule)}. Hari yang sama dihitung satu kali datang. Tingkat yang tampil adalah yang terberat dari kedua aturan. Latihan tidak menambah kolom Ibadah, Kursi, atau rincian per tim. Kolom Latihan berisi jumlah latihan berbeda; latihan Ibadah Minggu 1 dan 2 di waktu yang sama dihitung satu.`] : []),
    "- Ibadah: berapa ibadah berbeda tempat orang itu bertugas. Dua posisi di ibadah yang sama dihitung satu ibadah. Ibadah Minggu 1 dan Ibadah Minggu 2 di hari yang sama juga dihitung satu ibadah.",
    "- Kursi: berapa posisi yang ia pegang. Bisa lebih besar dari Ibadah.",
    "- Rincian per tim: jumlah ibadah di tiap tim. Jumlahnya bisa lebih besar dari kolom Ibadah bila satu ibadah melibatkan orang itu di dua tim.",
    `- Tingkat jeda memakai jarak antar hari bertugas, bukan rata-rata: ${loadRuleText(d.rule)}${d.rule.isDefault ? "" : " (batas ini sudah diatur oleh Penjadwal atau Superadmin)"}. Yang dilihat tugas sebelumnya, termasuk sebelum periode. Dua ibadah di hari yang sama tidak dianggap rapat.`,
    "- Jarak terdekat (hari): jarak paling pendek antara dua hari tugasnya. Tingkat orang = yang tertinggi di antara hari-hari tugasnya.",
    "- Belum bertugas: orang yang tercatat bisa melayani di tim ini tetapi tidak dijadwalkan di periode ini. Tanggal terakhir diambil dari jadwal sebelum periode (dibatasi data yang dibaca).",
    `- Rentang paling lama ${MAX_RANGE_DAYS} hari.`,
    ...(d.truncated ? ["- Data dipotong karena terlalu banyak kursi. Persempit periodenya."] : []),
    "- Berkas ini berisi nama jemaat. Simpan di tempat yang aman dan jangan dibagikan ke grup umum.",
  ]);
  return { file: buildXlsx([table, note]), name: loadFileName(q.from, q.to), count: d.rows.length };
}
