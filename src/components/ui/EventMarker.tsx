import { EVENT_MARKERS, isEventMarker, type EventMarker } from "@/lib/ui";

/** Lingkaran coretan tangan: tidak bulat sempurna, ujungnya sedikit melewati awal, seperti dilingkari dengan spidol. */
function Ring({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 40 40" className="size-full overflow-visible" fill="none" aria-hidden="true">
      <path d="M21 3.2C30.5 2.6 37.6 10 37 20.6C36.4 30.2 28.4 37.6 18.6 37C9 36.4 2.8 28.6 3.4 19C4 10.2 11.2 4 20.6 4.6C25.2 4.9 29 6.6 31.4 9.2" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Glyph({ kind }: { kind: Exclude<EventMarker, "LINGKARAN"> }) {
  return (
    <svg viewBox="0 0 24 24" className="size-full" aria-hidden="true">
      {kind === "POHON" && (<>
        <path d="M12 2.6 17.6 10.4H14.8L19.6 17.2H4.4L9.2 10.4H6.4Z" fill="#2E7D32" stroke="#1B5E20" strokeWidth="0.8" strokeLinejoin="round" />
        <rect x="10.4" y="17.2" width="3.2" height="4" rx="0.6" fill="#8A5A2B" />
        <circle cx="9.6" cy="14.2" r="1" fill="#E53935" /><circle cx="14.6" cy="12.6" r="1" fill="#FDD835" /><circle cx="12" cy="8" r="0.9" fill="#E53935" />
      </>)}
      {kind === "BINTANG" && <path d="M12 2.4l2.9 6.2 6.7.8-4.9 4.6 1.3 6.7L12 17.4l-6 3.3 1.3-6.7L2.4 9.4l6.7-.8z" fill="#F5B301" stroke="#C98A00" strokeWidth="0.9" strokeLinejoin="round" />}
      {kind === "SALIB" && <path d="M10.2 2.6h3.6v5.2h5.2v3.6h-5.2v10h-3.6v-10H5V7.8h5.2z" fill="#8A6A1F" stroke="#5E4710" strokeWidth="0.8" strokeLinejoin="round" />}
      {kind === "HATI" && <path d="M12 21s-8.4-5.4-8.4-11.4A4.7 4.7 0 0 1 12 7.2a4.7 4.7 0 0 1 8.4 2.4C20.4 15.6 12 21 12 21z" fill="#D6336C" stroke="#A8204E" strokeWidth="0.8" strokeLinejoin="round" />}
    </svg>
  );
}

/** Lingkaran yang melingkari angka tanggal. Bungkus dalam elemen `relative` seukuran angka tanggal. */
export function MarkerRing({ marker, color }: { marker: string | null | undefined; color: string }) {
  if (marker !== "LINGKARAN") return null;
  return <span className="pointer-events-none absolute -inset-[5px]" aria-hidden="true"><Ring color={color} /></span>;
}

/** Stiker kecil menempel di dekat angka tanggal (sedikit miring). Dipasang di elemen `relative`. */
export function MarkerSticker({ marker, className = "" }: { marker: string | null | undefined; className?: string }) {
  if (!isEventMarker(marker) || marker === "LINGKARAN") return null;
  return <span className={`pointer-events-none absolute rotate-[14deg] drop-shadow-[0_1px_1px_rgba(0,0,0,0.18)] ${className}`} aria-hidden="true"><Glyph kind={marker} /></span>;
}

/** Pratinjau penanda untuk pemilih di formulir acara. */
export function MarkerPreview({ marker, color }: { marker: EventMarker; color: string }) {
  return marker === "LINGKARAN"
    ? <span className="relative grid size-9 place-items-center text-[13px] font-bold text-[var(--ink)]">25<span className="pointer-events-none absolute -inset-[2px]"><Ring color={color} /></span></span>
    : <span className="size-8 rotate-[14deg]"><Glyph kind={marker} /></span>;
}

export const markerLabel = (m: string | null | undefined) => (isEventMarker(m) ? EVENT_MARKERS[m] : "");
