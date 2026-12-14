"use client";

import { dayShort } from "@/lib/ui";
import { agoText, hintText, type GapLevel, type LoadHint as Hint } from "@/lib/loadStats";

/** Warna tingkat jeda; dipakai sama di halaman Ritme pelayanan, dialog, dan editor acara. */
export const LEVEL_STYLE: Record<GapLevel | "BELUM", { bg: string; fg: string; dot: string; label: string }> = {
  TINGGI: { bg: "#FDE8E8", fg: "#9B1C1C", dot: "#D64545", label: "Perlu jeda" },
  SEDANG: { bg: "#FBEFD6", fg: "#6F4304", dot: "#D9A031", label: "Jeda singkat" },
  WAJAR: { bg: "#E3F4E8", fg: "#1B6B34", dot: "#2E9E57", label: "Jeda cukup" },
  BELUM: { bg: "#ECEEF4", fg: "#3A3F58", dot: "#8A90AB", label: "Belum bertugas" },
};

/** Kalimat ringkas untuk hint: mengapa tingkatnya begini. */
export const hintSummary = hintText;

/** Kalimat untuk dialog konfirmasi saat orang yang perlu jeda atau jedanya singkat akan ditambahkan. */
export function hintWarning(name: string, h: Hint): string {
  const lines = h.recent.slice(0, 3).map((x) => `${dayShort(`${x.day}T05:00:00Z`)} ${x.title} (${x.seat}), ${agoText(x.ago)}${x.draft ? ", draf" : ""}`);
  return `${name} ${h.level === "TINGGI" ? "perlu jeda" : "jedanya singkat"}: ${lines.join("; ")}. Tetap ditambahkan?`;
}

/** Ikon info bulat berwarna sesuai tingkat; klik untuk membuka rincian. Wajar dibuat tenang (hijau pucat). */
export function HintIcon({ hint, open, onToggle, label }: { hint: Hint | undefined; open: boolean; onToggle: () => void; label: string }) {
  const st = LEVEL_STYLE[hint?.level ?? "WAJAR"];
  return (
    <button type="button" onClick={onToggle} aria-expanded={open} aria-label={`Info jeda ${label}: ${hint ? st.label : "memuat"}`}
      title={hint ? `${st.label}. ${hintSummary(hint)}` : "Memuat info jeda…"}
      className="grid size-6 flex-none place-items-center rounded-full border text-[12px] font-extrabold leading-none"
      style={{ background: hint ? st.bg : "#ECEEF4", color: hint ? st.fg : "#3A3F58", borderColor: hint ? st.dot : "#C9CDDD" }}>
      i
    </button>
  );
}

/** Panel rincian di bawah baris: tingkat, lalu daftar tugas dalam rentang yang dilihat. */
export function HintPanel({ hint, mediumDays }: { hint: Hint; mediumDays?: number }) {
  const st = LEVEL_STYLE[hint.level];
  return (
    <div role="status" className="mt-1.5 flex flex-col gap-1 rounded-xl px-3 py-2 text-xs font-semibold leading-relaxed" style={{ background: st.bg, color: st.fg }}>
      <span className="flex items-center gap-1.5 font-extrabold"><span className="size-2 rounded-full" style={{ background: st.dot }} aria-hidden="true" />{st.label}</span>
      {hint.recent.length === 0 ? (
        <span>Tidak ada tugas dalam {mediumDays ?? "beberapa"} hari sebelum maupun sesudah acara ini.</span>
      ) : (
        <>
          <span>{hintSummary(hint)} Tugas di sekitar acara ini (sampai {mediumDays ?? "beberapa"} hari sebelum atau sesudahnya):</span>
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            {hint.recent.map((x, i) => (
              <li key={`${x.day}-${i}`}>{dayShort(`${x.day}T05:00:00Z`)} · {x.title} ({x.seat}) · {agoText(x.ago)}{x.draft ? " · draf" : ""}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** Lencana kecil untuk daftar calon di pemilih orang. Tidak ditampilkan bila wajar, supaya daftar tidak ramai. */
export function HintBadge({ hint }: { hint: Hint | null | undefined }) {
  if (!hint || hint.level === "WAJAR") return null;
  const st = LEVEL_STYLE[hint.level];
  return (
    <span className="flex-none whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-extrabold" style={{ background: st.bg, color: st.fg }}
      title={hintSummary(hint)}>
      {hint.level === "TINGGI" ? "Perlu jeda" : "Jeda singkat"} · {agoText(hint.recent[0]!.ago)}
    </span>
  );
}
