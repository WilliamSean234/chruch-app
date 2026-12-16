"use client";

import { useState } from "react";
import Modal from "@/components/master/Modal";

export type SummaryChange = { label: string; /** nilai sebelumnya; kosong = baru ditambahkan */ from?: string; to: string };
export type SummaryEffect = { tone: "warn" | "info"; text: string };
export type SummaryData = {
  title: string;
  /** mis. nama acara */
  subtitle?: string;
  changes: SummaryChange[];
  /** Dampak yang perlu diketahui sebelum menyimpan (petugas pindah jam, posisi yang belum terisi, dll.) */
  effects?: SummaryEffect[];
  /** Pilihan untuk Ibadah Minggu 1 dan 2; tidak ada = tidak ditanyakan */
  pair?: { title: string; question: string };
  confirmLabel?: string;
  danger?: boolean;
};

/**
 * "Periksa sebelum menyimpan": daftar perubahan (sebelum → sesudah), dampaknya, dan pilihan ibadah pasangan bila ada.
 * `onConfirm` menerima true bila perubahan juga berlaku di ibadah pasangan. Ditutup dengan Kembali, ✕, atau Esc = tidak jadi disimpan.
 */
export default function SaveSummary({ data, onConfirm, onClose }: { data: SummaryData; onConfirm: (alsoPair: boolean) => void; onClose: () => void }) {
  const [both, setBoth] = useState(true);
  return (
    <Modal title={data.title} onClose={onClose}
      footer={<>
        <button type="button" onClick={onClose} className="h-11 rounded-xl border border-[#D0D3E8] bg-white px-4 text-sm font-bold text-[var(--primary-ink)] hover:bg-[#f3f4f9]">Kembali mengedit</button>
        <button type="button" onClick={() => onConfirm(!!data.pair && both)} autoFocus
          className={`h-11 rounded-xl px-5 text-sm font-bold text-white hover:brightness-110 ${data.danger ? "bg-[#B42318]" : "bg-[var(--primary)]"}`}>{data.confirmLabel ?? "Simpan perubahan"}</button>
      </>}>
      <div className="flex flex-col gap-4">
        {data.subtitle && <p className="m-0 text-[13px] font-semibold text-[var(--ink-2)]">{data.subtitle} · {data.changes.length} perubahan</p>}
        <ul className="m-0 flex list-none flex-col p-0">
          {data.changes.map((c, i) => (
            <li key={i} className="grid grid-cols-[110px_minmax(0,1fr)] gap-3 border-t border-[var(--line-2)] py-2.5 text-sm first:border-t-0 max-sm:grid-cols-1 max-sm:gap-0.5">
              <span className="font-semibold text-[var(--ink-2)]">{c.label}</span>
              <span className="break-words font-bold">
                {c.from !== undefined && <><span className="font-medium text-[var(--ink-2)] line-through">{c.from || "kosong"}</span><span aria-hidden="true" className="mx-1.5 text-[var(--ink-2)]">→</span><span className="sr-only"> menjadi </span></>}
                {c.to || "kosong"}
              </span>
            </li>
          ))}
        </ul>
        {data.effects && data.effects.length > 0 && (
          <div className="flex flex-col gap-2">
            {data.effects.map((e, i) => (
              <p key={i} className={`m-0 rounded-xl px-3.5 py-2.5 text-[13px] font-semibold leading-relaxed ${e.tone === "warn" ? "bg-[#FBEFD6] text-[#6F4304]" : "bg-[var(--bg)] text-[#3A3F58]"}`}>{e.text}</p>
            ))}
          </div>
        )}
        {data.pair && (
          <fieldset className="m-0 flex flex-col gap-2 rounded-xl border border-[var(--line)] p-3.5">
            <legend className="px-1 text-[13px] font-bold">{data.pair.title}</legend>
            <p className="m-0 text-[13px] font-medium text-[var(--ink-2)]">{data.pair.question}</p>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={data.pair.title}>
              {[{ v: false, t: "Hanya ibadah ini" }, { v: true, t: "Kedua ibadah" }].map((o) => (
                <button key={String(o.v)} type="button" role="radio" aria-checked={both === o.v} onClick={() => setBoth(o.v)}
                  className={`h-10 rounded-full border px-4 text-[13px] font-bold ${both === o.v ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-ink)]" : "border-[var(--line)] bg-white"}`}>{o.t}</button>
              ))}
            </div>
          </fieldset>
        )}
      </div>
    </Modal>
  );
}
