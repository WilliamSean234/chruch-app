"use client";

import { colorLabel, EVENT_MARKERS, EVENT_MARKER_KEYS, toneFor } from "@/lib/ui";
import ColorPicker from "@/components/ui/ColorPicker";
import { MarkerPreview, MarkerRing, MarkerSticker } from "@/components/ui/EventMarker";

export type EventLookValue = { colorKey: string; marker: string };
export const emptyLook: EventLookValue = { colorKey: "", marker: "" };

const MARK_RED = "#C41E3A";

/**
 * Pilihan warna titik dan penanda tanggal di kalender untuk satu acara (terutama acara khusus seperti Natal).
 * "Otomatis" = warna menurut jenis acara (Ibadah Minggu, Fellowship, dll.), seperti biasa.
 * Di kiri ada pratinjau tanggal yang langsung berubah mengikuti pilihan.
 */
export default function EventLook({ title, value, onChange, disabled, showMarker = true }: { title: string; value: EventLookValue; onChange: (v: EventLookValue) => void; disabled?: boolean; /** Penanda tanggal hanya relevan untuk acara khusus; ibadah rutin tidak menampilkannya (kecuali sudah terpasang). */ showMarker?: boolean }) {
  const tone = toneFor(title, value.colorKey || undefined);
  const colorName = colorLabel(value.colorKey);
  const tile = (on: boolean) => `flex h-[68px] flex-col items-center justify-center gap-1 rounded-xl border text-[11.5px] font-bold disabled:opacity-60 ${on ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-ink)] shadow-[0_0_0_1px_var(--primary)]" : "border-[var(--line)] bg-white text-[var(--ink-2)] hover:bg-[var(--surface-2)]"}`;
  return (
    <fieldset className="flex flex-col gap-4 rounded-2xl border border-[var(--line)] bg-[#FAFAFF] p-4" disabled={disabled}>
      <legend className="px-1 text-[13px] font-bold">Tampilan di kalender <span className="font-medium text-[var(--ink-2)]">(opsional)</span></legend>

      <div className="flex items-stretch gap-4">
        {/* Pratinjau tanggal */}
        <div className="flex w-[104px] flex-none flex-col self-start items-center gap-1.5 rounded-xl border border-[var(--line)] bg-white px-2 pb-2.5 pt-3" aria-hidden="true">
          <span className="relative mt-1">
            <MarkerRing marker={value.marker} color={value.colorKey ? tone.dot : MARK_RED} />
            <MarkerSticker marker={value.marker} className="-right-[11px] -top-[9px] size-[22px]" />
            <span className="grid h-[26px] min-w-[26px] place-items-center rounded-full px-1 text-[13px] font-bold text-[var(--ink)]">25</span>
          </span>
          <span className="mt-0.5 w-full truncate rounded-md px-1.5 py-[3px] text-center text-[10.5px] font-bold" style={{ background: tone.bg, color: tone.fg }}>{title.trim() || "Acara"}</span>
          <span className="flex gap-[3px]"><span className="size-[6px] rounded-full" style={{ background: tone.dot }} /></span>
        </div>

        {/* Warna */}
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-bold">Warna <span className="font-semibold text-[var(--ink-2)]">· {colorName}</span></p>
          <div className="mt-2.5"><ColorPicker value={value.colorKey} onChange={(c) => onChange({ ...value, colorKey: c })} /></div>
        </div>
      </div>

      {/* Penanda */}
      {(showMarker || !!value.marker) && <div>
        <p className="text-[13px] font-bold">Penanda tanggal <span className="font-semibold text-[var(--ink-2)]">· untuk acara khusus</span></p>
        <div className="mt-2 grid grid-cols-3 gap-2 min-[420px]:grid-cols-6" role="radiogroup" aria-label="Penanda tanggal">
          <button type="button" role="radio" aria-checked={!value.marker} className={tile(!value.marker)} onClick={() => onChange({ ...value, marker: "" })}>
            <span className="grid size-8 place-items-center rounded-full border-2 border-dashed border-[var(--line)] text-[13px] font-bold text-[var(--ink-2)]">25</span>Polos
          </button>
          {EVENT_MARKER_KEYS.map((k) => (
            <button key={k} type="button" role="radio" aria-checked={value.marker === k} className={tile(value.marker === k)} onClick={() => onChange({ ...value, marker: k })}>
              <MarkerPreview marker={k} color={value.colorKey ? tone.dot : MARK_RED} />{EVENT_MARKERS[k]}
            </button>
          ))}
        </div>
      </div>}
    </fieldset>
  );
}
