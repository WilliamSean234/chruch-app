/**
 * Rekap kehadiran acara untuk diekspor ke Excel: satu baris per tanggal dan acara, kolom Ibadah KU1 dan KU2.
 * - Ibadah Minggu I = KU1 dan Ibadah Minggu II = KU2 (digabung satu baris per tanggal). Acara lain: angkanya di KU1.
 * - Kehadiran mode "jumlah" memakai angka yang diisi; mode "per nama" memakai banyaknya orang yang tercatat hadir. Belum diisi = tanda "-".
 * - Penjadwal dan Superadmin: semua acara. Anggota kelompok yang boleh menjadwalkan acara: hanya acara template kelompoknya.
 */
import { prisma } from "./prisma";
import { forbidden } from "./errors";
import { can, isSuperadmin, type AuthUser } from "./rbac";
import { ownedTemplateIds } from "./committee";
import { sundayPair } from "./seatRules";
import { localParts, zonedToUtc } from "./time";
import type { Report, ReportRow, Subtotal } from "./attendanceXlsx";

export type ReportScope = { all: true } | { templateIds: string[] };

/** Siapa yang boleh mengekspor, dan acara mana saja. Null = tidak berhak. */
export async function reportScope(u: AuthUser): Promise<ReportScope | null> {
  if (isSuperadmin(u) || can(u, "event.write")) return { all: true };
  const templateIds = await ownedTemplateIds(u);
  return templateIds.length ? { templateIds } : null;
}

async function requireScope(u: AuthUser): Promise<ReportScope> {
  const s = await reportScope(u);
  if (!s) throw forbidden("Anda tidak punya akses ke rekap kehadiran.");
  return s;
}

const baseWhere = (u: AuthUser, scope: ReportScope) => ({
  tenantId: u.tenantId, deletedAt: null, kind: "IBADAH", status: "PUBLISHED",
  ...("all" in scope ? {} : { templateId: { in: scope.templateIds } }),
});

type Named = { title: string; template: { name: string } | null };
/** Nama acara di rekap: Ibadah Minggu I dan II sama-sama "Ibadah Minggu"; selain itu nama template (atau judul acara bila tanpa template). */
function labelOf(e: Named): { name: string; n: 1 | 2 | null } {
  const p = e.template ? sundayPair(e.template.name) : null;
  if (p) return { name: p.base.replace(/\b\w/g, (c) => c.toUpperCase()), n: p.n };
  return { name: e.template?.name ?? e.title, n: null };
}

/** Pilihan acara untuk dropdown: nama acara yang ada dalam cakupan pengguna ini. */
export async function reportEventNames(u: AuthUser): Promise<string[]> {
  const scope = await requireScope(u);
  const rows = await prisma.event.findMany({ where: baseWhere(u, scope), select: { title: true, template: { select: { name: true } } } });
  return [...new Set(rows.map((r) => labelOf(r).name))].sort((a, b) => a.localeCompare(b, "id"));
}

export async function attendanceReport(u: AuthUser, year: number, months: number[], names: string[]): Promise<Report> {
  const scope = await requireScope(u);
  const events = await prisma.event.findMany({
    where: { ...baseWhere(u, scope), startsAt: { gte: zonedToUtc(`${year}-01-01`, "00:00"), lte: zonedToUtc(`${year}-12-31`, "23:59") } },
    select: { id: true, title: true, startsAt: true, attendanceMode: true, template: { select: { name: true } }, attendanceSummary: { select: { total: true } }, _count: { select: { attendances: true } } },
    orderBy: { startsAt: "asc" },
  });
  const wanted = new Set(names);
  const rows: ReportRow[] = [];
  const pairs = new Map<string, ReportRow>();
  for (const e of events) {
    const date = localParts(e.startsAt).date;
    if (!months.includes(Number(date.slice(5, 7)))) continue;
    const { name, n } = labelOf(e);
    if (wanted.size && !wanted.has(name)) continue;
    const count = e.attendanceMode === "COUNT" ? (e.attendanceSummary?.total ?? null) : (e._count.attendances || null);
    if (n) {
      const key = `${date}|${name}`;
      let row = pairs.get(key);
      if (!row) { row = { date, name, ku1: null, ku2: null }; pairs.set(key, row); rows.push(row); }
      if (n === 1) row.ku1 = count; else row.ku2 = count;
    } else rows.push({ date, name, ku1: count, ku2: null });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, "id"));
  const sums = new Map<string, Subtotal>();
  for (const r of rows) {
    const s = sums.get(r.name) ?? { name: r.name, ku1: 0, ku2: 0 };
    s.ku1 += r.ku1 ?? 0; s.ku2 += r.ku2 ?? 0;
    sums.set(r.name, s);
  }
  return { rows, subtotals: [...sums.values()].sort((a, b) => a.name.localeCompare(b.name, "id")) };
}
