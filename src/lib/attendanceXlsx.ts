/** Berkas Excel rekap kehadiran (murni, tanpa akses data supaya mudah diuji). */
import { buildXlsx, type XCell } from "./xlsxWrite";

export type ReportRow = { date: string; name: string; ku1: number | null; ku2: number | null };
export type Subtotal = { name: string; ku1: number; ku2: number };
export type Report = { rows: ReportRow[]; subtotals: Subtotal[] };

export const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

/** Nomor seri tanggal Excel (hari sejak 30 Des 1899). */
const serial = (ymd: string) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / 86_400_000 + 25_569;

export function reportWorkbook(rep: Report): Buffer {
  const cells: XCell[] = [
    { r: 1, c: 1, v: "Tanggal", s: "head" }, { r: 1, c: 2, v: "Nama acara", s: "head" }, { r: 1, c: 3, v: "Ibadah", s: "head" }, { r: 1, c: 4, v: "", s: "head" },
    { r: 2, c: 1, v: "", s: "head" }, { r: 2, c: 2, v: "", s: "head" }, { r: 2, c: 3, v: "KU1", s: "head" }, { r: 2, c: 4, v: "KU2", s: "head" },
  ];
  let r = 3;
  const first = r;
  for (const row of rep.rows) {
    cells.push({ r, c: 1, v: serial(row.date), s: "date" }, { r, c: 2, v: row.name, s: "cell" });
    cells.push(row.ku1 === null ? { r, c: 3, v: "-", s: "center" } : { r, c: 3, v: row.ku1, s: "center" });
    cells.push(row.ku2 === null ? { r, c: 4, v: "-", s: "center" } : { r, c: 4, v: row.ku2, s: "center" });
    r++;
  }
  const last = r - 1;
  if (!rep.rows.length) cells.push({ r, c: 1, v: "Tidak ada data pada pilihan ini.", s: "note" });
  else {
    r++;
    cells.push({ r, c: 1, v: "Subtotal", s: "head" }, { r, c: 2, v: "Nama acara", s: "head" }, { r, c: 3, v: "KU1", s: "head" }, { r, c: 4, v: "KU2", s: "head" });
    r++;
    for (const s of rep.subtotals) {
      cells.push({ r, c: 1, v: "Subtotal", s: "sub" }, { r, c: 2, v: s.name, s: "sub" });
      cells.push({ r, c: 3, v: s.ku1, f: `SUMIF($B$${first}:$B$${last},$B${r},C$${first}:C$${last})`, s: "subnum" });
      cells.push({ r, c: 4, v: s.ku2, f: `SUMIF($B$${first}:$B$${last},$B${r},D$${first}:D$${last})`, s: "subnum" });
      r++;
    }
  }
  return buildXlsx([{ name: "Kehadiran", cols: [16, 30, 10, 10], cells, merges: ["A1:A2", "B1:B2", "C1:D1"], freezeRows: 2 }]);
}

/** Nama file: KEHADIRAN_2026_Okt-Des.xlsx (bulan berurutan), atau KEHADIRAN_2026_Setahun.xlsx. */
export function reportFileName(year: number, months: number[]): string {
  const ms = [...new Set(months)].sort((a, b) => a - b);
  const tag = ms.length === 12 ? "Setahun" : ms.length === 1 ? SHORT_MONTHS[ms[0]! - 1]! : `${SHORT_MONTHS[ms[0]! - 1]}-${SHORT_MONTHS[ms[ms.length - 1]! - 1]}`;
  return `KEHADIRAN_${year}_${tag}.xlsx`;
}
