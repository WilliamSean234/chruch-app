"use client";

import { useState } from "react";
import Link from "next/link";
import { callApi, errMsg } from "@/components/jadwal/api";
import { showToast } from "@/components/ui/Toast";
import { dayLabel, timeLabel, type DevotionItem } from "./devotionUi";

/** Satu renungan dibaca lengkap, dengan tombol tandai sudah dibaca. Penulis juga melihat tombol Ubah. */
export default function DevotionView({ d, canWrite }: { d: DevotionItem; canWrite: boolean }) {
  const [read, setRead] = useState(!!d.read);
  const [busy, setBusy] = useState(false);
  const live = d.state === "LIVE";

  const toggle = async () => {
    setBusy(true);
    const r = await callApi("POST", `/api/v1/devotions/${d.id}/read`, { read: !read });
    setBusy(false);
    if (!r.ok) { showToast(errMsg(r.data), "error"); return; }
    setRead(!read);
    showToast(!read ? "Ditandai sudah dibaca" : "Ditandai belum dibaca");
  };

  return (
    <article className="flex w-full max-w-[720px] flex-col gap-4 rounded-[22px] border border-[#ecd9a8] bg-gradient-to-br from-[#fbf3df] to-[#f7ebd2] p-6">
      {!live && <p className="m-0 rounded-xl bg-white/70 px-3 py-2 text-[13px] font-bold text-[#6F4304]">{d.state === "DRAFT" ? "Draf: belum tayang." : `Terjadwal tayang ${d.publishAt ? `${dayLabel(d.publishAt)}, ${timeLabel(d.publishAt)}` : ""}. Belum terlihat oleh pengguna lain.`}</p>}
      <div className="flex flex-col gap-1.5">
        <span className="text-[11.5px] font-extrabold uppercase tracking-[0.08em] text-[var(--gold-ink)]">{d.publishAt ? dayLabel(d.publishAt) : "Draf"}</span>
        <h2 className="m-0 text-2xl font-extrabold leading-tight tracking-tight">{d.title}</h2>
        <span className="text-sm font-bold text-[var(--gold-ink)]">{d.reference}</span>
      </div>
      {d.verseText && <blockquote className="m-0 whitespace-pre-line border-l-[3px] border-[var(--gold)] pl-3.5 text-[15px] font-semibold italic leading-relaxed text-[#3d3a2c]">{d.verseText}</blockquote>}
      <div className="whitespace-pre-line text-[15.5px] font-medium leading-[1.7] text-[#33301f]">{d.body}</div>
      <p className="m-0 text-[13px] font-semibold text-[var(--ink-2)]">Ditulis oleh {d.author}</p>
      <div className="flex flex-wrap items-center gap-3 pt-1">
        {live && (
          <button type="button" onClick={toggle} disabled={busy} aria-pressed={read}
            className={`h-11 rounded-xl px-5 text-sm font-extrabold disabled:opacity-60 ${read ? "border border-[#bfe0d0] bg-white text-[#1F5F4A]" : "bg-[var(--primary)] text-white hover:brightness-110"}`}>
            {read ? "✓ Sudah dibaca" : "Tandai sudah dibaca"}
          </button>
        )}
        {canWrite && <Link href={`/renungan/${d.id}/ubah`} className="flex h-11 items-center rounded-xl border border-[#D0D3E8] bg-white px-4 text-sm font-bold text-[var(--primary-ink)] hover:bg-[#f3f4f9]">Ubah</Link>}
        <Link href="/renungan" className="text-sm font-bold text-[var(--primary-ink)] hover:underline">‹ Semua renungan</Link>
      </div>
    </article>
  );
}
