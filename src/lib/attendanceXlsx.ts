/** Berkas Excel rekap kehadiran (murni, tanpa akses data supaya mudah diuji). */
import { buildXlsx, type XCell } from "./xlsxWrite";

export type ReportRow = { date: string; name: string; ku1: number | null; ku2: number | null };
/** Jumlah per acara; null = belum ada kehadiran yang diisi. */
export type Subtotal = { name: string; ku1: number | null; ku2: number | null };
export type MonthBlock = { key: string; label: string; rows: ReportRow[]; subtotals: Subtotal[] };
export type Report = { count: number; months: MonthBlock[]; totals: Subtotal[] };

export const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

/** Nomor seri tanggal Excel (hari sejak 30 Des 1899). */
const serial = (ymd: string) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / 86_400_000 + 25_569;

/** Isi sel angka: angkanya, atau "-" bila belum diisi. */
const num = (r: number, c: number, v: number | null): XCell => (v === null ? { r, c, v: "-", s: "center" } : { r, c, v, s: "center" });

/**
 * Tiap bulan: baris acara, lalu subtotal per acara untuk bulan itu. Paling bawah: Grand total per acara untuk semua bulan.
 * Subtotal memakai rumus (SUMIF) supaya ikut berubah bila angkanya diedit; "-" bila tidak ada angka sama sekali.
 */
export function reportWorkbook(rep: Report): Buffer {
  const cells: XCell[] = [
    { r: 1, c: 1, v: "Tanggal", s: "head" }, { r: 1, c: 2, v: "Nama acara", s: "head" }, { r: 1, c: 3, v: "Ibadah", s: "head" }, { r: 1, c: 4, v: "", s: "head" },
    { r: 2, c: 1, v: "", s: "head" }, { r: 2, c: 2, v: "", s: "head" }, { r: 2, c: 3, v: "KU1", s: "head" }, { r: 2, c: 4, v: "KU2", s: "head" },
  ];
  let r = 3;
  const subRows = new Map<string, number[]>(); // baris subtotal tiap acara, untuk grand total
  for (const m of rep.months) {
    const first = r;
    for (const row of m.rows) {
      cells.push({ r, c: 1, v: serial(row.date), s: "date" }, { r, c: 2, v: row.name, s: "cell" }, num(r, 3, row.ku1), num(r, 4, row.ku2));
      r++;
    }
    const last = r - 1;
    for (const s of m.subtotals) {
      cells.push({ r, c: 1, v: `Subtotal ${m.label}`, s: "sub" }, { r, c: 2, v: s.name, s: "sub" });
      for (const [c, col, v] of [[3, "C", s.ku1], [4, "D", s.ku2]] as const) {
        const rng = `${col}$${first}:${col}$${last}`;
        const key = `$B$${first}:$B$${last}`;
        cells.push({ r, c, v: v === null ? "-" : v, f: `IF(COUNTIFS(${key},$B${r},${rng},">=0")=0,"-",SUMIF(${key},$B${r},${rng}))`, s: "subnum" });
      }
      subRows.set(s.name, [...(subRows.get(s.name) ?? []), r]);
      r++;
    }
    r++; // baris kosong antar bulan
  }
  if (!rep.count) cells.push({ r, c: 1, v: "Tidak ada data pada pilihan ini.", s: "note" });
  else {
    for (const g of rep.totals) {
      cells.push({ r, c: 1, v: "Grand total", s: "sub" }, { r, c: 2, v: g.name, s: "sub" });
      for (const [c, col, v] of [[3, "C", g.ku1], [4, "D", g.ku2]] as const) {
        const refs = (subRows.get(g.name) ?? []).map((x) => `${col}${x}`).join(",");
        cells.push({ r, c, v: v === null ? "-" : v, f: `IF(COUNT(${refs})=0,"-",SUM(${refs}))`, s: "subnum" });
      }
      r++;
    }
  }
  return buildXlsx([{ name: "Kehadiran", cols: [22, 30, 10, 10], cells, merges: ["A1:A2", "B1:B2", "C1:D1"], freezeRows: 2 }]);
}

/** Nama file: KEHADIRAN_2026_Okt-Des.xlsx (bulan berurutan), atau KEHADIRAN_2026_Setahun.xlsx. */
export function reportFileName(year: number, months: number[]): string {
  const ms = [...new Set(months)].sort((a, b) => a - b);
  const tag = ms.length === 12 ? "Setahun" : ms.length === 1 ? SHORT_MONTHS[ms[0]! - 1]! : `${SHORT_MONTHS[ms[0]! - 1]}-${SHORT_MONTHS[ms[ms.length - 1]! - 1]}`;
  return `KEHADIRAN_${year}_${tag}.xlsx`;
}
