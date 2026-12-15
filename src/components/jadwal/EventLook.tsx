"use client";

import { EVENT_COLORS, EVENT_COLOR_KEYS, EVENT_MARKERS, EVENT_MARKER_KEYS, RESERVED_COLORS, toneFor } from "@/lib/ui";
import { MarkerPreview } from "@/components/ui/EventMarker";

export type EventLookValue = { colorKey: string; marker: string };
export const emptyLook: EventLookValue = { colorKey: "", marker: "" };

/**
 * Pilihan warna titik dan penanda tanggal di kalender untuk satu acara (terutama acara khusus seperti Natal).
 * "Otomatis" = warna menurut jenis acara (Ibadah Minggu, Fellowship, dll.), seperti biasa.
 */
export default function EventLook({ title, value, onChange, disabled }: { title: string; value: EventLookValue; onChange: (v: EventLookValue) => void; disabled?: boolean }) {
  const auto = toneFor(title).dot;
  const shown = value.colorKey ? EVENT_COLORS[value.colorKey as keyof typeof EVENT_COLORS]?.dot ?? auto : auto;
  const chip = (on: boolean) => `inline-flex h-10 items-center gap-2 rounded-full border px-3.5 text-[13px] font-bold disabled:opacity-60 ${on ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-ink)]" : "border-[var(--line)] bg-white text-[var(--ink-2)]"}`;
  return (
    <fieldset className="flex flex-col gap-4 rounded-xl border border-[var(--line)] bg-[#FAFAFF] p-4" disabled={disabled}>
      <legend className="px-1 text-[13px] font-bold">Tampilan di kalender <span className="font-medium text-[var(--ink-2)]">(opsional)</span></legend>
      <div>
        <p className="text-[13px] font-bold">Warna titik</p>
        <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Warna titik">
          <button type="button" role="radio" aria-checked={!value.colorKey} className={chip(!value.colorKey)} onClick={() => onChange({ ...value, colorKey: "" })}>
            <span className="size-3.5 rounded-full" style={{ background: auto }} />Otomatis
          </button>
          {EVENT_COLOR_KEYS.map((k) => (
            <button key={k} type="button" role="radio" aria-checked={value.colorKey === k} className={chip(value.colorKey === k)} onClick={() => onChange({ ...value, colorKey: k })}>
              <span className="size-3.5 rounded-full" style={{ background: EVENT_COLORS[k].dot }} />{EVENT_COLORS[k].label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs font-medium text-[var(--ink-2)]">Sudah dipakai:{" "}
          {RESERVED_COLORS.map((c, i) => (
            <span key={c.label} className="whitespace-nowrap"><span className="mr-1 inline-block size-2 rounded-full align-middle" style={{ background: c.dot }} />{c.label}{i < RESERVED_COLORS.length - 1 ? ", " : "."} </span>
          ))}
          Warna pilihan di atas sengaja berbeda dari itu.
        </p>
      </div>
      <div>
        <p className="text-[13px] font-bold">Penanda di tanggal</p>
        <p className="mt-0.5 text-xs font-medium text-[var(--ink-2)]">Untuk acara khusus yang ingin tampak menonjol, mis. Natal atau Paskah.</p>
        <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Penanda di tanggal">
          <button type="button" role="radio" aria-checked={!value.marker} className={chip(!value.marker)} onClick={() => onChange({ ...value, marker: "" })}>Tanpa penanda</button>
          {EVENT_MARKER_KEYS.map((k) => (
            <button key={k} type="button" role="radio" aria-checked={value.marker === k} className={`${chip(value.marker === k)} !h-12`} onClick={() => onChange({ ...value, marker: k })}>
              <MarkerPreview marker={k} color={value.colorKey ? shown : "#C41E3A"} />{EVENT_MARKERS[k]}
            </button>
          ))}
        </div>
      </div>
    </fieldset>
  );
}
