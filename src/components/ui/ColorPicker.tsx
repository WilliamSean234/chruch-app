"use client";

import { useState } from "react";
import { colorLabel, EVENT_COLORS, EVENT_COLOR_KEYS, isHexColor, RESERVED_COLORS } from "@/lib/ui";

const toRgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (r: number, g: number, b: number) =>
  "#" + [r, g, b].map((n) => Math.max(0, Math.min(255, Math.round(n || 0))).toString(16).padStart(2, "0")).join("").toUpperCase();
const RAINBOW = "conic-gradient(#ff3b30, #ffcc00, #34c759, #00c7be, #007aff, #af52de, #ff3b30)";
const FALLBACK = "#3037A8";

/**
 * Pemilih warna: "Otomatis", warna siap pakai, atau warna bebas (palet penuh, RGB, atau kode hex).
 * `value` kosong = otomatis; nama preset; atau kode #RRGGBB.
 */
export default function ColorPicker({ value, onChange, disabled, autoLabel = "Otomatis" }: { value: string; onChange: (v: string) => void; disabled?: boolean; autoLabel?: string }) {
  const custom = isHexColor(value);
  const [open, setOpen] = useState(custom);
  const [last, setLast] = useState(custom ? value.toUpperCase() : FALLBACK); // warna bebas terakhir, supaya tombol + tidak mengulang dari awal
  const [draft, setDraft] = useState<string | null>(null); // ketikan hex yang belum lengkap
  const base = custom ? value.toUpperCase() : last;
  const [r, g, b] = toRgb(base);

  const pick = (hex: string) => { const h = hex.toUpperCase(); setLast(h); onChange(h); };
  const setChannel = (i: number, n: number) => { const c = [r!, g!, b!]; c[i] = Math.max(0, Math.min(255, Math.round(n) || 0)); pick(toHex(c[0]!, c[1]!, c[2]!)); };
  const typeHex = (v: string) => {
    const t = ("#" + v.replace(/[^0-9a-fA-F]/g, "")).slice(0, 7);
    setDraft(t);
    if (isHexColor(t)) pick(t);
  };

  const swatch = (on: boolean) => `relative grid size-9 place-items-center rounded-full transition-transform disabled:opacity-60 ${on ? "scale-110 ring-2 ring-offset-2 ring-[var(--ink)]" : "hover:scale-105"}`;
  const check = <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m3.5 8.5 3 3 6-7" /></svg>;
  const slider = (label: string, i: number, n: number, from: string, to: string) => (
    <label className="flex items-center gap-2.5 text-[12px] font-bold text-[var(--ink-2)]">
      <span className="w-3">{label}</span>
      <input type="range" min={0} max={255} value={n} onChange={(e) => setChannel(i, Number(e.target.value))} aria-label={`Merah hijau biru: ${label}`}
        className="h-2 min-w-0 flex-1 cursor-pointer appearance-none rounded-full" style={{ background: `linear-gradient(to right, ${from}, ${to})` }} />
      <input type="number" min={0} max={255} value={n} onChange={(e) => setChannel(i, Number(e.target.value))} className="h-9 w-16 rounded-lg border border-[var(--line)] bg-white px-2 text-center text-[13px] font-bold text-[var(--ink)]" />
    </label>
  );

  return (
    <fieldset disabled={disabled} className="m-0 min-w-0 border-0 p-0">
      <div className="flex flex-wrap items-center gap-2.5 pl-1" role="radiogroup" aria-label="Warna">
        <button type="button" role="radio" aria-checked={!value} aria-label={autoLabel} title={autoLabel} className={swatch(!value)} onClick={() => { onChange(""); setOpen(false); }}
          style={{ background: `conic-gradient(${RESERVED_COLORS.map((c, i) => `${c.dot} ${(i * 100) / RESERVED_COLORS.length}% ${((i + 1) * 100) / RESERVED_COLORS.length}%`).join(",")})` }}>
          <span className="size-3.5 rounded-full bg-white" />
        </button>
        {EVENT_COLOR_KEYS.map((k) => (
          <button key={k} type="button" role="radio" aria-checked={value === k} aria-label={EVENT_COLORS[k].label} title={EVENT_COLORS[k].label} className={swatch(value === k)} onClick={() => { onChange(k); setOpen(false); }} style={{ background: EVENT_COLORS[k].dot }}>
            {value === k && check}
          </button>
        ))}
        <button type="button" role="radio" aria-checked={custom} aria-label="Warna lain" title="Warna lain (palet penuh)" className={swatch(custom)} onClick={() => { setOpen(true); if (!custom) pick(base); }} style={{ background: custom ? base : RAINBOW }}>
          {custom ? check : <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>}
        </button>
      </div>

      {open && (
        <div className="mt-3 flex flex-col gap-3 rounded-xl border border-[var(--line)] bg-white p-3.5">
          <div className="flex items-center gap-3">
            <input type="color" value={base.toLowerCase()} onChange={(e) => pick(e.target.value)} aria-label="Palet warna penuh" className="h-11 w-14 flex-none cursor-pointer rounded-lg border border-[var(--line)] bg-white p-1" />
            <label className="flex flex-col gap-1 text-[12px] font-bold text-[var(--ink-2)]">Kode hex
              <input value={draft ?? base} onChange={(e) => typeHex(e.target.value)} onBlur={() => setDraft(null)} maxLength={7} spellCheck={false} className="h-9 w-28 rounded-lg border border-[var(--line)] bg-white px-2.5 font-mono text-[13px] font-bold uppercase text-[var(--ink)]" />
            </label>
            <span className="min-w-0 flex-1 truncate text-right text-[12px] font-semibold text-[var(--ink-2)]">rgb({r}, {g}, {b})</span>
          </div>
          {slider("R", 0, r!, toHex(0, g!, b!), toHex(255, g!, b!))}
          {slider("G", 1, g!, toHex(r!, 0, b!), toHex(r!, 255, b!))}
          {slider("B", 2, b!, toHex(r!, g!, 0), toHex(r!, g!, 255))}
        </div>
      )}

      <p className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-semibold text-[var(--ink-2)]">
        <span className="text-[10.5px] uppercase tracking-[0.06em] opacity-70">Sudah terpakai</span>
        {RESERVED_COLORS.map((c) => <span key={c.label} className="inline-flex items-center gap-1"><span className="size-[7px] rounded-full" style={{ background: c.dot }} />{c.label}</span>)}
      </p>
      <span className="sr-only">{colorLabel(value)}</span>
    </fieldset>
  );
}
