"use client";

import { AddButton } from "@/components/ui/Actions";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { callApi, errMsg } from "@/components/jadwal/api";
import { dayShort } from "@/lib/ui";
import type { LibraryDetail, UsageSummary } from "@/lib/songLibrary";
import { CATEGORIES, CATEGORY_LABEL, KEY_ROOTS, KEYS, LIMIT, MAX_ARRANGEMENT, SECTIONS, asCategory, nextStepName, type SongCategory } from "@/lib/setlistRules";

const DAY = 86400000;

/** "hari ini", "kemarin", "5 hari lalu", "3 minggu lalu", "4 bulan lalu". */
export function agoId(iso: string): string {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / DAY);
  if (d <= 0) return "hari ini";
  if (d === 1) return "kemarin";
  if (d < 14) return `${d} hari lalu`;
  if (d < 60) return `${Math.round(d / 7)} minggu lalu`;
  return `${Math.round(d / 30)} bulan lalu`;
}
const inDays = (iso: string): string => {
  const d = Math.ceil((new Date(iso).getTime() - Date.now()) / DAY);
  return d <= 0 ? "hari ini" : d === 1 ? "besok" : `${d} hari lagi`;
};

/** Pilihan nada dasar: kosong = tidak diisi. Nilai lama di luar daftar tetap tampil. */
export function KeySelect({ value, onChange, emptyLabel = "Tanpa nada dasar", className = "", label = "Nada dasar" }: { value: string; onChange: (v: string) => void; emptyLabel?: string; className?: string; label?: string }) {
  const known = (KEYS as readonly string[]).includes(value);
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={`h-11 w-full rounded-xl border border-[var(--line)] bg-white px-3 text-sm font-semibold outline-none focus:border-[var(--primary)] ${className}`}>
      <option value="">{emptyLabel}</option>
      {value && !known && <option value={value}>{value}</option>}
      <optgroup label="Mayor">{KEY_ROOTS.map((k) => <option key={k} value={k}>{k}</option>)}</optgroup>
      <optgroup label="Minor">{KEY_ROOTS.map((k) => <option key={`${k}m`} value={`${k}m`}>{k}m</option>)}</optgroup>
    </select>
  );
}

/** Tahan sebentar sebelum chip bisa digeser di layar sentuh (sebelum itu, geser jari = menggulir dialog). */
const HOLD_MS = 220;

/**
 * Alur lagu: urutan bagian sebagai chip, tombol bagian umum, dan isian bagian lain.
 * Chip diurutkan dengan drag & drop: mouse langsung digeser, layar sentuh ditahan sebentar lalu digeser. ✕ menghapus; di keyboard fokus ke chip lalu ← →.
 */
export function ArrangementEditor({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [custom, setCustom] = useState("");
  const add = (name: string) => { const v = name.trim().slice(0, LIMIT.step); if (v && value.length < MAX_ARRANGEMENT) onChange([...value, nextStepName(value, v)]); };

  const [drag, setDrag] = useState<{ from: number; x: number; y: number; label: string } | null>(null);
  const cells = useRef<(HTMLLIElement | null)[]>([]);
  const press = useRef<{ idx: number; sx: number; sy: number; touch: boolean; timer: number | null; active: boolean } | null>(null);
  const live = useRef({ value, onChange });
  live.current = { value, onChange };

  const finish = () => {
    const p = press.current;
    if (p?.timer) window.clearTimeout(p.timer);
    press.current = null;
    document.body.style.userSelect = "";
    setDrag(null);
  };
  const activate = (x: number, y: number) => {
    const p = press.current;
    if (!p || p.active) return;
    p.active = true;
    p.timer = null;
    document.body.style.userSelect = "none"; // geser dengan mouse jangan ikut menyeleksi teks
    try { navigator.vibrate?.(8); } catch { /* tidak didukung */ }
    setDrag({ from: p.idx, x, y, label: live.current.value[p.idx] ?? "" });
  };
  const moveTo = (to: number) => {
    const p = press.current;
    if (!p || to === p.idx) return;
    const v = [...live.current.value];
    const [m] = v.splice(p.idx, 1);
    v.splice(to, 0, m!);
    p.idx = to;
    live.current.onChange(v);
  };

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const p = press.current;
      if (!p) return;
      if (!p.active) {
        const dist = Math.hypot(e.clientX - p.sx, e.clientY - p.sy);
        if (p.touch) { if (dist > 10) finish(); return; } // jari bergeser sebelum cukup lama ditahan: itu menggulir
        if (dist < 4) return;
        activate(e.clientX, e.clientY);
      }
      setDrag((d) => (d ? { ...d, from: p.idx, x: e.clientX, y: e.clientY } : d));
      // pindah ke chip yang dilewati setelah melewati tengahnya, supaya tidak bolak-balik
      for (let j = 0; j < live.current.value.length; j++) {
        if (j === p.idx) continue;
        const r = cells.current[j]?.getBoundingClientRect();
        if (!r || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) continue;
        const mid = r.left + r.width / 2;
        if ((j > p.idx && e.clientX > mid) || (j < p.idx && e.clientX < mid)) moveTo(j);
        break;
      }
    };
    const onTouchMove = (e: TouchEvent) => { if (press.current?.active && e.cancelable) e.preventDefault(); }; // selama menggeser chip, layar jangan ikut menggulir
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      window.removeEventListener("touchmove", onTouchMove);
      finish();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onDown = (e: React.PointerEvent, k: number) => {
    if (e.button !== 0 || press.current) return;
    const touch = e.pointerType !== "mouse";
    const x = e.clientX, y = e.clientY;
    press.current = { idx: k, sx: x, sy: y, touch, timer: touch ? window.setTimeout(() => activate(x, y), HOLD_MS) : null, active: false };
  };
  const onKey = (e: React.KeyboardEvent, k: number) => {
    const to = e.key === "ArrowLeft" ? k - 1 : e.key === "ArrowRight" ? k + 1 : -1;
    if (to < 0 || to >= value.length) return;
    e.preventDefault();
    const v = [...value];
    const [m] = v.splice(k, 1);
    v.splice(to, 0, m!);
    onChange(v);
    setTimeout(() => cells.current[to]?.querySelector<HTMLElement>("[data-grip]")?.focus(), 0);
  };

  return (
    <div className="flex flex-col gap-2">
      <span className="text-[12px] font-bold text-[var(--ink-2)]">Alur lagu <span className="font-medium">({value.length > 1 ? "ketuk bagian untuk menambah · tahan lalu geser untuk mengurutkan" : "ketuk bagian untuk menambah ke urutan"})</span></span>
      {value.length > 0 && (
        <ol className="m-0 flex list-none flex-wrap items-center gap-1.5 p-0">
          {value.map((a, k) => (
            <li key={k} ref={(el) => { cells.current[k] = el; }} className="flex items-center gap-1" style={{ opacity: drag && drag.from === k ? 0.35 : 1 }}>
              {k > 0 && <span aria-hidden="true" className="text-xs text-[var(--ink-2)]">›</span>}
              <span className="flex h-8 items-center rounded-lg bg-[var(--primary-soft)] text-[13px] font-extrabold text-[var(--primary-ink)]">
                <span data-grip tabIndex={0} role="button" aria-label={`${a}, urutan ${k + 1} dari ${value.length}. Tahan dan geser, atau tombol panah kiri dan kanan, untuk memindah`}
                  onPointerDown={(e) => onDown(e, k)} onKeyDown={(e) => onKey(e, k)} onContextMenu={(e) => e.preventDefault()}
                  className="flex h-8 cursor-grab select-none items-center rounded-l-lg pl-2.5 pr-1 [-webkit-touch-callout:none] active:cursor-grabbing">{a}</span>
                <button type="button" onClick={() => onChange(value.filter((_, j) => j !== k))} aria-label={`Hapus ${a} dari alur`}
                  className="grid h-8 w-7 place-items-center rounded-r-lg text-[11px] opacity-60 hover:opacity-100"><span aria-hidden="true">✕</span></button>
              </span>
            </li>
          ))}
        </ol>
      )}
      {drag && typeof document !== "undefined" && createPortal(
        <div className="pointer-events-none fixed z-[90] flex h-8 items-center rounded-lg bg-[var(--primary)] px-3 text-[13px] font-extrabold text-white shadow-lg" style={{ left: drag.x, top: drag.y, transform: "translate(-50%, -140%)" }}>{drag.label}</div>,
        document.body,
      )}
      <div className="flex flex-wrap gap-1.5">
        {SECTIONS.map((x) => <AddButton key={x} variant="chip" label={x} onClick={() => add(x)} />)}
      </div>
      <div className="flex gap-2">
        <input className="h-9 w-full rounded-xl border border-[var(--line)] bg-white px-3 text-sm font-semibold outline-none focus:border-[var(--primary)]" value={custom} maxLength={LIMIT.step} onChange={(e) => setCustom(e.target.value)} placeholder="Bagian lain, mis. Coda 2x"
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(custom); setCustom(""); } }} aria-label="Tambah bagian lain" />
        <AddButton variant="soft" label="Tambah" className="!h-9" disabled={!custom.trim()} onClick={() => { add(custom); setCustom(""); }} />
      </div>
    </div>
  );
}

/** Keterangan pemakaian: "Dipakai 2x dalam 4 bulan terakhir". Bisa diketuk untuk melihat acara apa saja bila `onClick` ada. */
export function UsageChip({ usage, open, onClick }: { usage: UsageSummary; open?: boolean; onClick?: () => void }) {
  const used = usage.count > 0;
  const text = used ? `Dipakai ${usage.count}x dalam ${usage.months} bulan terakhir`
    : usage.lastAt ? `Tidak dipakai dalam ${usage.months} bulan terakhir` : "Belum pernah dipakai";
  const extra = [usage.lastAt ? `terakhir ${agoId(usage.lastAt)}` : "", usage.nextAt ? `dijadwalkan ${inDays(usage.nextAt)}` : ""].filter(Boolean).join(" · ");
  const clickable = !!onClick && (!!usage.lastAt || !!usage.nextAt);
  const cls = `inline-flex min-h-7 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-bold ${used ? "bg-[#FBEFD6] text-[#6F4304]" : "bg-[var(--bg)] text-[var(--ink-2)]"}`;
  const body = <>{text}{extra && <span className="font-semibold opacity-80">· {extra}</span>}{clickable && <span aria-hidden="true" className={`text-[10px] transition-transform ${open ? "rotate-180" : ""}`}>▾</span>}</>;
  return clickable
    ? <button type="button" aria-expanded={!!open} onClick={onClick} className={cls}>{body}</button>
    : <span className={cls}>{body}</span>;
}

/** Acara yang memakai lagu ini (dimuat saat dibuka). */
export function UsageList({ songId }: { songId: string }) {
  const [d, setD] = useState<LibraryDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void callApi("GET", `/api/v1/library/songs/${songId}`).then((r) => { if (!live) return; if (r.ok) setD(r.data as LibraryDetail); else setErr(errMsg(r.data)); });
    return () => { live = false; };
  }, [songId]);
  if (err) return <p className="m-0 text-xs font-semibold text-[#9B1C1C]">{err}</p>;
  if (!d) return <p className="m-0 text-xs font-semibold text-[var(--ink-2)]">Memuat…</p>;
  if (!d.uses.length) return <p className="m-0 text-xs font-semibold text-[var(--ink-2)]">Belum dipakai di acara mana pun yang sudah dibagikan.</p>;
  return (
    <ul className="m-0 flex list-none flex-col gap-1 rounded-xl bg-[var(--bg)] p-2.5 text-[12.5px]">
      {d.uses.map((x) => (
        <li key={x.eventId} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <b className="min-w-[88px]">{dayShort(x.startsAt)}</b>
          <span className="font-semibold">{x.title}</span>
          {x.songKey && <span className="rounded-md bg-white px-1.5 text-[11px] font-bold text-[var(--primary-ink)]">Nada {x.songKey}</span>}
          {x.upcoming && <span className="text-[11px] font-bold text-[var(--primary-ink)]">akan datang</span>}
          {!x.upcoming && !x.inWindow && <span className="text-[11px] font-semibold text-[var(--ink-2)]">lebih dari {d.song.usage.months} bulan lalu</span>}
        </li>
      ))}
    </ul>
  );
}

/** Pilihan kategori lagu: Hymn atau Non-hymn. */
export function CategoryToggle({ value, onChange, className = "" }: { value: SongCategory | undefined; onChange: (v: SongCategory) => void; className?: string }) {
  const cur = asCategory(value);
  return (
    <div role="radiogroup" aria-label="Kategori lagu" className={`flex h-11 overflow-hidden rounded-xl border border-[var(--line)] bg-white ${className}`}>
      {CATEGORIES.map((c) => (
        <button key={c} type="button" role="radio" aria-checked={cur === c} onClick={() => onChange(c)}
          className={`flex-1 px-3 text-[13px] font-bold ${cur === c ? "bg-[var(--primary)] text-white" : "text-[var(--ink-2)] hover:bg-[var(--bg)]"}`}>{CATEGORY_LABEL[c]}</button>
      ))}
    </div>
  );
}

/** Label kecil kategori lagu. Lagu Hymn yang punya kode (mis. "KPPK 326") menampilkannya di label yang sama, terpisah dari judul. */
export function CategoryChip({ value, code }: { value: SongCategory | undefined; code?: string }) {
  const hymn = asCategory(value) === "HYMN";
  const c = hymn ? (code ?? "").trim() : "";
  return <span className={`whitespace-nowrap rounded-md px-1.5 py-px text-[11px] font-extrabold ${hymn ? "bg-[var(--gold-soft)] text-[#6F4304]" : "bg-[var(--bg)] text-[var(--ink-2)]"}`}>{hymn ? "HYMN" : "NON-HYMN"}{c && ` · ${c}`}</span>;
}

/** Kolom kode hymn (opsional), hanya muncul bila kategorinya Hymn. */
export function HymnCodeField({ category, value, onChange }: { category: SongCategory | undefined; value: string; onChange: (v: string) => void }) {
  if (asCategory(category) !== "HYMN") return null;
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[12px] font-bold text-[var(--ink-2)]">Kode hymn (opsional)</span>
      <input value={value} maxLength={LIMIT.hymnCode} onChange={(e) => onChange(e.target.value)} placeholder="mis. KPPK 326 atau IJK 12" autoCapitalize="characters"
        className="h-11 w-full rounded-xl border border-[var(--line)] bg-white px-3 text-sm font-semibold outline-none focus:border-[var(--primary)] sm:max-w-[300px]" />
    </label>
  );
}

/** Pilihan satu dari beberapa, tersambung dalam satu pita, dengan judul kecil di atasnya. Dipakai untuk saringan daftar. */
export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-[12px] font-bold text-[var(--ink-2)]">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex max-w-full overflow-hidden rounded-xl border border-[var(--line)] bg-white">
        {options.map(([k, t], n) => (
          <button key={k} type="button" role="radio" aria-checked={value === k} onClick={() => onChange(k)}
            className={`h-10 flex-1 whitespace-nowrap px-3 text-[13px] font-bold ${n > 0 ? "border-l border-[var(--line)]" : ""} ${value === k ? "bg-[var(--primary-soft)] text-[var(--primary-ink)]" : "text-[var(--ink-2)] hover:bg-[var(--bg)]"}`}>{t}</button>
        ))}
      </div>
    </div>
  );
}

/** Saringan kategori untuk daftar lagu: Semua, Hymn, Non-hymn. */
export type CategoryFilter = "all" | SongCategory;
export function CategoryFilterBar({ value, onChange }: { value: CategoryFilter; onChange: (v: CategoryFilter) => void }) {
  return <Segmented label="Kategori" value={value} onChange={onChange} options={[["all", "Semua"], ["HYMN", "Hymn"], ["NON_HYMN", "Non-hymn"]]} />;
}
