"use client";

import { useState } from "react";
import Modal from "@/components/master/Modal";
import type { SyncBody, SyncCandidate } from "@/lib/songLibrary";
import { KeySelect } from "./songUi";

type Choice = "LINK" | "NEW" | "SKIP";
type Row = { choice: Choice; saveChords: boolean; key: string };
type Item = SyncBody["items"][number];

/**
 * Sesudah daftar lagu disimpan: tanyakan lagu yang judulnya sama atau mirip dengan yang sudah ada di perpustakaan, supaya tidak dobel,
 * dan chord baru yang mau disimpan (lengkap dengan nada dasarnya). Lagu yang benar-benar baru masuk otomatis dan tidak ditanyakan.
 */
export default function LibraryMatchDialog({ items, busy, onApply, onSkip }: { items: SyncCandidate[]; busy: boolean; onApply: (items: Item[]) => void; onSkip: () => void }) {
  const [rows, setRows] = useState<Record<string, Row>>(() => Object.fromEntries(items.map((i) => [i.eventSongId, {
    choice: i.status === "SIMILAR" ? "SKIP" : "LINK", saveChords: i.newChords.length > 0, key: i.songKey,
  } as Row])));
  const set = (id: string, p: Partial<Row>) => setRows((o) => ({ ...o, [id]: { ...o[id]!, ...p } }));

  const apply = () => onApply(items.flatMap((i): Item[] => {
    const r = rows[i.eventSongId]!;
    if (r.choice === "SKIP") return [];
    return [{ eventSongId: i.eventSongId, action: r.choice === "NEW" ? "NEW" : "LINK", libraryId: r.choice === "LINK" ? i.match?.id : undefined, saveChords: r.saveChords && i.newChords.length > 0, ...(!i.songKey && r.key ? { songKey: r.key } : {}) }];
  }));

  return (
    <Modal title="Simpan ke perpustakaan lagu" wide onClose={onSkip}
      footer={<>
        <button type="button" disabled={busy} onClick={onSkip} className="h-11 rounded-xl border border-[#D0D3E8] bg-white px-4 text-sm font-bold text-[var(--primary-ink)] disabled:opacity-50">Lewati</button>
        <button type="button" disabled={busy} onClick={apply} className="h-11 rounded-xl bg-[var(--primary)] px-5 text-sm font-bold text-white disabled:opacity-50">{busy ? "Menyimpan…" : "Simpan pilihan"}</button>
      </>}>
      <div className="flex flex-col gap-4">
        <p className="m-0 text-[13.5px] font-semibold leading-relaxed text-[var(--ink-2)]">Daftar lagu sudah tersimpan. Lagu di bawah ini mirip dengan isi perpustakaan atau punya chord baru. Periksa dulu supaya perpustakaan tidak berisi lagu dobel.</p>
        {items.map((i) => {
          const r = rows[i.eventSongId]!;
          const radio = (v: Choice, text: string) => (
            <label key={v} className="flex items-start gap-2.5 text-[13.5px] font-semibold">
              <input type="radio" name={`c-${i.eventSongId}`} className="mt-0.5 size-[17px] accent-[var(--primary)]" checked={r.choice === v} onChange={() => set(i.eventSongId, { choice: v })} />{text}
            </label>
          );
          return (
            <section key={i.eventSongId} className="flex flex-col gap-2.5 rounded-2xl border border-[var(--line)] p-3.5">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <b className="text-sm">{i.title}</b>
                {i.artist && <span className="text-[13px] font-semibold text-[var(--ink-2)]">{i.artist}</span>}
                {i.songKey && <span className="rounded-md bg-[var(--primary-soft)] px-1.5 text-[11px] font-bold text-[var(--primary-ink)]">Nada {i.songKey}</span>}
              </div>
              {i.status === "SAME" && i.match && (
                <>
                  <p className="m-0 text-[13px] font-semibold text-[#1B6B34]">Sudah ada di perpustakaan: {i.match.title}. Tidak dibuat lagi; daftar ini hanya ditautkan.</p>
                  <div className="flex flex-col gap-1.5">{radio("LINK", "Tautkan ke lagu di perpustakaan")}{radio("SKIP", "Jangan masukkan")}</div>
                </>
              )}
              {i.status === "SIMILAR" && i.match && (
                <>
                  <p className="m-0 text-[13px] font-semibold text-[#6F4304]">Judulnya mirip dengan "{i.match.title}"{i.match.artist ? ` (${i.match.artist})` : ""}. Apakah ini lagu yang sama?</p>
                  <div className="flex flex-col gap-1.5">{radio("LINK", `Ya, sama dengan "${i.match.title}"`)}{radio("NEW", "Bukan, ini lagu baru")}{radio("SKIP", "Lewati dulu")}</div>
                </>
              )}
              {i.status === "LINKED" && <p className="m-0 text-[13px] font-semibold text-[var(--ink-2)]">Sudah tertaut ke perpustakaan, tetapi ada chord yang belum tersimpan di sana.</p>}
              {r.choice !== "SKIP" && i.newChords.length > 0 && (
                <div className="flex flex-col gap-2 rounded-xl bg-[var(--bg)] p-3">
                  <label className="flex items-start gap-2.5 text-[13.5px] font-semibold">
                    <input type="checkbox" className="mt-0.5 size-[17px] accent-[var(--primary)]" checked={r.saveChords} onChange={(e) => set(i.eventSongId, { saveChords: e.target.checked })} />
                    <span>Simpan chord {i.newChords.map((c) => c.instrument).join(", ")} ke perpustakaan{i.songKey ? <> sebagai nada <b>{i.songKey}</b></> : ""}</span>
                  </label>
                  {r.saveChords && !i.songKey && (
                    <label className="flex max-w-[260px] flex-col gap-1"><span className="text-[12px] font-bold text-[var(--ink-2)]">Nada dasar chord ini (opsional)</span>
                      <KeySelect value={r.key} onChange={(k) => set(i.eventSongId, { key: k })} /></label>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </Modal>
  );
}
