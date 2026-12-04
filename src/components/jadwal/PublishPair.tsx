"use client";

import { useState } from "react";
import Modal from "@/components/master/Modal";
import { btnGhost, btnPrimary } from "./api";

export type PublishPreview = {
  pair: { id: string; title: string; number: string };
  thisTitle: string;
  emptyHere: number;
  emptyThere: number;
  differences: { kind: "POSISI" | "ORANG" | "KOSONG" | "INFO"; text: string }[];
};
export type PublishChoice = "BOTH" | "SYNC" | "ONLY";

const GROUPS: { kind: PublishPreview["differences"][number]["kind"]; title: string }[] = [
  { kind: "POSISI", title: "Posisi yang tidak sama" },
  { kind: "ORANG", title: "Orang yang berbeda" },
  { kind: "KOSONG", title: "Kursi kosong di salah satunya" },
  { kind: "INFO", title: "Lainnya" },
];

/** Dialog Terbitkan untuk Ibadah Minggu 1/2: tampilkan perbedaan kedua ibadah, lalu tanyakan apakah pasangannya ikut diterbitkan. */
export default function PublishPair({ preview, busy, onChoose, onClose }: { preview: PublishPreview; busy: boolean; onChoose: (c: PublishChoice) => void; onClose: () => void }) {
  const { pair, thisTitle, differences } = preview;
  const fixable = differences.some((x) => x.kind === "POSISI" || x.kind === "KOSONG");
  const [choice, setChoice] = useState<PublishChoice>("BOTH");
  const options: { value: PublishChoice; label: string; hint: string }[] = [
    { value: "BOTH", label: "Terbitkan keduanya", hint: `${thisTitle} dan ${pair.title} diterbitkan sekarang, apa adanya.` },
    ...(fixable ? [{ value: "SYNC" as const, label: "Samakan dulu, lalu terbitkan keduanya", hint: `Posisi yang kurang di ${pair.title} ditambahkan dan kursi kosongnya diisi seperti di ${thisTitle}. Kursi yang sudah terisi orang lain tidak diubah.` }] : []),
    { value: "ONLY", label: "Terbitkan ibadah ini saja", hint: `${pair.title} tetap draf dan bisa diterbitkan nanti.` },
  ];
  return (
    <Modal title={`Terbitkan ${thisTitle}`} onClose={onClose} wide
      footer={<>
        <button type="button" className={btnGhost} onClick={onClose} disabled={busy}>Batal, periksa dulu</button>
        <button type="button" className={btnPrimary} disabled={busy} onClick={() => onChoose(choice)}>{busy ? "Menerbitkan…" : "Terbitkan"}</button>
      </>}>
      <div className="flex flex-col gap-4">
        <p className="text-sm font-medium leading-relaxed text-[var(--ink-2)]">
          Hari ini ada juga <b>{pair.title}</b> yang masih draf. Terbitkan sekaligus supaya tidak dua kali kerja?
        </p>
        {differences.length === 0 ? (
          <p role="status" className="rounded-xl bg-[#E3F3E7] px-3.5 py-2.5 text-sm font-semibold text-[#1B6B34]">Susunan kedua ibadah sama: posisi, orang, tema, dan mode band.</p>
        ) : (
          <div className="rounded-xl border border-[#EBDDB8] bg-[#FFFDF7] px-4 py-3">
            <p className="text-sm font-bold text-[#6F4304]">{differences.length} perbedaan antara kedua ibadah</p>
            {GROUPS.map((g) => {
              const list = differences.filter((x) => x.kind === g.kind);
              if (!list.length) return null;
              return (
                <div key={g.kind} className="mt-2">
                  <p className="text-xs font-bold text-[var(--ink-2)]">{g.title} ({list.length})</p>
                  <ul className="mt-0.5 list-disc pl-5 text-[13.5px] font-medium leading-relaxed text-[#3A3F58]">
                    {list.slice(0, 12).map((x, i) => <li key={i}>{x.text}</li>)}
                    {list.length > 12 && <li>dan {list.length - 12} lainnya</li>}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
        <fieldset className="flex flex-col gap-2 border-0 p-0">
          <legend className="sr-only">Pilihan terbit</legend>
          {options.map((o) => (
            <label key={o.value} className={`flex items-start gap-3 rounded-xl border p-3 ${choice === o.value ? "border-[var(--primary)] bg-[var(--primary-soft)]" : "border-[var(--line)] bg-white"}`}>
              <input type="radio" name="publish-choice" className="mt-1 size-[18px] flex-none accent-[var(--primary)]" checked={choice === o.value} onChange={() => setChoice(o.value)} />
              <span className="flex flex-col">
                <span className="text-sm font-bold">{o.label}</span>
                <span className="text-xs font-medium leading-snug text-[var(--ink-2)]">{o.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {(preview.emptyHere > 0 || preview.emptyThere > 0) && (
          <p className="text-xs font-semibold text-[var(--ink-2)]">Kursi belum terisi: {preview.emptyHere} di {thisTitle}, {preview.emptyThere} di {pair.title}. Ini tidak menghalangi terbit.</p>
        )}
      </div>
    </Modal>
  );
}
