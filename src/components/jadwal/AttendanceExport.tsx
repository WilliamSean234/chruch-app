"use client";

import { useEffect, useRef, useState } from "react";
import { btnGhost, btnPrimary, callApi, card, errMsg, inputCls } from "@/components/jadwal/api";
import { showToast } from "@/components/ui/Toast";
import type { Report } from "@/lib/attendanceXlsx";

const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const dayText = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return `${d} ${SHORT[m! - 1]} ${y}`; };
const chip = (on: boolean) => `h-11 rounded-xl border text-sm font-bold ${on ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-ink)]" : "border-[var(--line)] bg-white text-[var(--ink-2)] hover:bg-[var(--bg)]"}`;

/** Dropdown pilih banyak: bila tidak ada yang dicentang artinya semua. */
function MultiSelect({ label, options, value, onChange }: { label: string; options: string[]; value: Set<string>; onChange: (v: Set<string>) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const all = value.size === options.length;
  const summary = value.size === 0 ? "Pilih acara" : all ? "Semua acara" : value.size <= 2 ? [...value].join(", ") : `${value.size} acara dipilih`;
  const flip = (o: string) => { const n = new Set(value); if (n.has(o)) n.delete(o); else n.add(o); onChange(n); };
  const row = "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 text-sm font-semibold hover:bg-[var(--bg)]";
  return (
    <div ref={ref} className="relative max-w-md">
      <span className="mb-1 block text-[13px] font-bold text-[var(--ink-2)]">{label}</span>
      <button type="button" aria-expanded={open} aria-haspopup="listbox" onClick={() => setOpen((o) => !o)} className={`${inputCls} flex items-center justify-between gap-2 text-left`}>
        <span className="min-w-0 truncate">{summary}</span><span aria-hidden="true" className="text-xs text-[var(--ink-2)]">▾</span>
      </button>
      {open && (
        <div role="listbox" aria-multiselectable="true" className="absolute left-0 right-0 z-20 mt-1.5 max-h-72 overflow-y-auto rounded-xl border border-[var(--line)] bg-white p-1.5 shadow-lg">
          <label className={`${row} font-extrabold`}><input type="checkbox" className="size-4" checked={all} onChange={() => onChange(all ? new Set() : new Set(options))} />Pilih semua</label>
          {options.map((o) => <label key={o} className={row}><input type="checkbox" className="size-4" checked={value.has(o)} onChange={() => flip(o)} />{o}</label>)}
        </div>
      )}
    </div>
  );
}

/** Sel angka: "-" bila belum diisi. */
const Num = ({ v, bold }: { v: number | null; bold?: boolean }) => <td className={`px-3 py-2 text-center ${bold ? "font-extrabold" : "font-bold"}`}>{v ?? <span className="text-[var(--ink-2)]">-</span>}</td>;

export default function AttendanceExport({ events }: { events: string[] }) {
  const now = new Date();
  const thisYear = now.getFullYear();
  const [year, setYear] = useState(thisYear);
  const [months, setMonths] = useState<Set<number>>(new Set([now.getMonth() + 1]));
  const [picked, setPicked] = useState<Set<string>>(new Set(events));
  const [rep, setRep] = useState<Report | null>(null);
  const [busy, setBusy] = useState<"" | "load" | "file">("");
  const [fail, setFail] = useState("");

  const query = () => {
    const q = new URLSearchParams({ year: String(year), months: [...months].sort((a, b) => a - b).join(",") });
    if (picked.size !== events.length) for (const e of picked) q.append("event", e);
    return q;
  };
  const change = <T,>(set: (v: T) => void) => (v: T) => { setRep(null); setFail(""); set(v); };
  const toggle = (m: number) => { setRep(null); setMonths((s) => { const n = new Set(s); if (n.has(m)) n.delete(m); else n.add(m); return n; }); };

  const load = async () => {
    setBusy("load"); setFail("");
    const r = await callApi("GET", `/api/v1/attendance-report?${query()}`);
    setBusy("");
    if (!r.ok) { setFail(errMsg(r.data)); return; }
    setRep(r.data as Report);
  };
  const download = async () => {
    setBusy("file");
    try {
      const q = query(); q.set("as", "xlsx");
      const r = await fetch(`/api/v1/attendance-report?${q}`, { cache: "no-store" });
      if (!r.ok) { let d: unknown = null; try { d = await r.json(); } catch { /* bukan JSON */ } setFail(errMsg(d)); return; }
      const name = /filename="([^"]+)"/.exec(r.headers.get("Content-Disposition") ?? "")?.[1] ?? "KEHADIRAN.xlsx";
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await r.blob()); a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      showToast("File Excel diunduh.");
    } catch { setFail("Gagal mengunduh. Periksa koneksi lalu coba lagi."); }
    finally { setBusy(""); }
  };

  return (
    <div className="flex flex-col gap-5">
      <section className={card}>
        <h2 className="text-lg font-extrabold">1. Pilih periode dan acara</h2>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-[13px] font-bold text-[var(--ink-2)]">Tahun
            <select value={year} onChange={(e) => change(setYear)(Number(e.target.value))} className={`${inputCls} w-28`}>
              {[thisYear - 2, thisYear - 1, thisYear, thisYear + 1].map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
          <button type="button" className={btnGhost} onClick={() => { setRep(null); setMonths(months.size === 12 ? new Set() : new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])); }}>{months.size === 12 ? "Kosongkan" : "Setahun penuh"}</button>
          <button type="button" className={btnGhost} onClick={() => { setRep(null); setYear(thisYear); setMonths(new Set([now.getMonth() + 1])); }}>Bulan ini</button>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
          {MONTHS.map((m, i) => <button key={m} type="button" aria-pressed={months.has(i + 1)} onClick={() => toggle(i + 1)} className={chip(months.has(i + 1))}>{m}</button>)}
        </div>
        <div className="mt-4"><MultiSelect label="Acara" options={events} value={picked} onChange={change(setPicked)} /></div>
        <div className="mt-4">
          <button type="button" className={btnPrimary} disabled={!months.size || !picked.size || busy === "load"} onClick={() => void load()}>{busy === "load" ? "Memuat…" : "Tampilkan rekap"}</button>
        </div>
        {fail && <p role="alert" className="mt-3 rounded-xl bg-[#fdecec] px-3.5 py-2.5 text-sm font-semibold text-[#a12b2b]">{fail}</p>}
      </section>

      {rep && (
        <section className={card}>
          <h2 className="text-lg font-extrabold">2. Unduh Excel</h2>
          {rep.count === 0 ? (
            <p className="mt-2 text-sm font-medium text-[var(--ink-2)]">Tidak ada acara terbit pada pilihan ini.</p>
          ) : (
            <>
              <p className="mt-1 text-sm font-medium text-[var(--ink-2)]">{rep.count} baris. Tanda “-” berarti kehadiran belum diisi. Acara selain Ibadah Minggu ditulis di kolom KU1.</p>
              <div className="mt-3 overflow-x-auto rounded-xl border border-[var(--line)]">
                <table className="w-full min-w-[420px] border-collapse text-sm">
                  <thead className="bg-[var(--bg)] text-left text-[13px] font-extrabold">
                    <tr><th rowSpan={2} className="px-3 py-2 align-bottom">Tanggal</th><th rowSpan={2} className="px-3 py-2 align-bottom">Nama acara</th><th colSpan={2} className="border-b border-[var(--line)] px-3 py-1.5 text-center">Ibadah</th></tr>
                    <tr><th className="px-3 py-1.5 text-center">KU1</th><th className="px-3 py-1.5 text-center">KU2</th></tr>
                  </thead>
                  {rep.months.map((m) => (
                    <tbody key={m.key} className="border-t-2 border-[var(--line)]">
                      {m.rows.map((r, i) => (
                        <tr key={i} className="border-t border-[var(--line)]">
                          <td className="whitespace-nowrap px-3 py-2 font-semibold">{dayText(r.date)}</td>
                          <td className="px-3 py-2 font-semibold">{r.name}</td>
                          <Num v={r.ku1} /><Num v={r.ku2} />
                        </tr>
                      ))}
                      {m.subtotals.map((x) => (
                        <tr key={x.name} className="border-t border-[var(--line)] bg-[var(--gold-soft)]">
                          <td className="whitespace-nowrap px-3 py-2 text-[13px] font-bold text-[var(--ink-2)]">Subtotal {m.label}</td><td className="px-3 py-2 font-extrabold">{x.name}</td>
                          <Num v={x.ku1} bold /><Num v={x.ku2} bold />
                        </tr>
                      ))}
                    </tbody>
                  ))}
                  <tfoot className="border-t-2 border-[var(--line)]">
                    {rep.totals.map((x) => (
                      <tr key={x.name} className="border-t border-[var(--line)] bg-[var(--primary-soft)]">
                        <td className="whitespace-nowrap px-3 py-2 text-[13px] font-extrabold">Grand total</td><td className="px-3 py-2 font-extrabold">{x.name}</td>
                        <Num v={x.ku1} bold /><Num v={x.ku2} bold />
                      </tr>
                    ))}
                  </tfoot>
                </table>
              </div>
              <div className="mt-3"><button type="button" className={btnPrimary} disabled={busy === "file"} onClick={() => void download()}>{busy === "file" ? "Menyiapkan file…" : "Unduh Excel"}</button></div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
