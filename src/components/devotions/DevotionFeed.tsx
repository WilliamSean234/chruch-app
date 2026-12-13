"use client";

import { useState } from "react";
import Link from "next/link";
import { callApi, errMsg } from "@/components/jadwal/api";
import { showToast } from "@/components/ui/Toast";
import { dayLabel, dayShort, sameDay, type DevotionItem } from "./devotionUi";

/** Tab Baca: renungan terbaru di atas (lengkap), arsip hari-hari sebelumnya di bawah dengan penanda sudah dibaca. */
export default function DevotionFeed({ initial, next: initialNext, canWrite = false }: { initial: DevotionItem[]; next: string | null; canWrite?: boolean }) {
  const [items, setItems] = useState(initial);
  const [next, setNext] = useState(initialNext);
  const [busy, setBusy] = useState(false);
  const [only, setOnly] = useState(false); // hanya yang belum dibaca

  const more = async () => {
    if (!next) return;
    setBusy(true);
    const r = await callApi("GET", `/api/v1/devotions?before=${encodeURIComponent(next)}`);
    setBusy(false);
    if (!r.ok) { showToast(errMsg(r.data), "error"); return; }
    setItems((x) => [...x, ...r.data.items]); setNext(r.data.next);
  };
  const markLatest = async (id: string) => {
    const r = await callApi("POST", `/api/v1/devotions/${id}/read`, { read: true });
    if (!r.ok) { showToast(errMsg(r.data), "error"); return; }
    setItems((x) => x.map((i) => (i.id === id ? { ...i, read: true } : i)));
    showToast("Ditandai sudah dibaca");
  };

  if (!items.length) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-[22px] border border-dashed border-[#ecd9a8] bg-gradient-to-br from-[#fbf3df] to-[#f7ebd2] px-6 py-10 text-center">
        <span className="grid size-14 place-items-center rounded-2xl bg-white/80 text-[var(--gold-ink)]" aria-hidden="true">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5v-16Z" /><path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H20" /></svg>
        </span>
        <h2 className="m-0 text-lg font-extrabold">Belum ada renungan</h2>
        <p className="m-0 max-w-[300px] text-sm font-medium leading-relaxed text-[var(--ink-2)]">Renungan yang sudah tayang akan muncul di sini, dan Anda akan diberi tahu lewat notifikasi.</p>
        {canWrite && <Link href="/renungan/baru" className="mt-1 flex h-11 items-center rounded-xl bg-[var(--primary)] px-5 text-sm font-extrabold text-white hover:brightness-110">+ Tulis renungan pertama</Link>}
      </div>
    );
  }
  const [first, ...rest] = items;
  const unread = items.filter((i) => !i.read).length;
  const list = only ? rest.filter((i) => !i.read) : rest;
  const today = first!.publishAt ? sameDay(first!.publishAt, new Date()) : false;

  return (
    <div className="flex w-full flex-col gap-5">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Tampilkan">
        <button type="button" aria-pressed={!only} onClick={() => setOnly(false)} className={`rounded-full px-3.5 py-1.5 text-[13px] font-extrabold ${!only ? "bg-[var(--primary)] text-white" : "bg-[var(--primary-soft)] text-[var(--primary-ink)]"}`}>Semua</button>
        <button type="button" aria-pressed={only} onClick={() => setOnly(true)} className={`rounded-full px-3.5 py-1.5 text-[13px] font-extrabold ${only ? "bg-[var(--primary)] text-white" : "bg-[var(--primary-soft)] text-[var(--primary-ink)]"}`}>Belum dibaca{unread ? ` · ${unread}` : ""}</button>
      </div>

      {!only || !first!.read ? (
        <article className="flex flex-col gap-2.5 rounded-[22px] border border-[#ecd9a8] bg-gradient-to-br from-[#fbf3df] to-[#f7ebd2] p-5">
          <span className="text-[11.5px] font-extrabold uppercase tracking-[0.08em] text-[var(--gold-ink)]">{today ? "Hari ini" : "Terbaru"} · {dayLabel(first!.publishAt!)}</span>
          <h2 className="m-0 text-xl font-extrabold leading-tight">{first!.title}</h2>
          <span className="text-sm font-bold text-[var(--gold-ink)]">{first!.reference}</span>
          {first!.verseText && <blockquote className="m-0 whitespace-pre-line border-l-[3px] border-[var(--gold)] pl-3 text-[14.5px] font-semibold italic leading-relaxed text-[#3d3a2c]">{first!.verseText}</blockquote>}
          <p className="m-0 line-clamp-6 whitespace-pre-line text-[15px] font-medium leading-relaxed text-[#33301f]">{first!.body}</p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link href={`/renungan/${first!.id}`} className="text-sm font-extrabold text-[var(--primary-ink)] hover:underline">Baca lengkap ›</Link>
            {first!.read ? <span className="text-[13px] font-extrabold text-[#1F5F4A]">✓ Sudah dibaca</span>
              : <button type="button" onClick={() => markLatest(first!.id)} className="rounded-xl bg-[var(--primary)] px-4 py-2 text-[13px] font-extrabold text-white hover:brightness-110">Tandai sudah dibaca</button>}
          </div>
        </article>
      ) : null}

      {list.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="m-0 text-[11.5px] font-extrabold uppercase tracking-[0.08em] text-[var(--gold-ink)]">Sebelumnya</h3>
          <ul className="m-0 list-none overflow-hidden rounded-[20px] border border-[var(--line)] bg-white p-0">
            {list.map((i) => (
              <li key={i.id} className="border-b border-[var(--line-2)] last:border-b-0">
                <Link href={`/renungan/${i.id}`} className="flex items-center gap-3 px-4 py-3.5 hover:bg-[var(--bg)]">
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-[15px] font-extrabold leading-snug">{i.title}</span>
                    <span className="text-[13px] font-medium text-[var(--ink-2)]">{i.reference} · {i.publishAt ? dayShort(i.publishAt) : ""}</span>
                  </span>
                  {i.read ? <span className="flex-none text-[13px] font-extrabold text-[#1F5F4A]">✓ Dibaca</span> : <span className="flex-none whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2.5 py-1 text-[11.5px] font-extrabold text-[var(--primary-ink)]">Belum dibaca</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {only && list.length === 0 && first!.read && <p className="m-0 text-sm font-semibold text-[var(--ink-2)]">Semua renungan yang dimuat sudah dibaca.</p>}
      {next && <button type="button" onClick={more} disabled={busy} className="h-11 self-start rounded-xl border border-[#D0D3E8] bg-white px-5 text-sm font-bold text-[var(--primary-ink)] hover:bg-[#f3f4f9] disabled:opacity-60">{busy ? "Memuat…" : "Muat yang lebih lama"}</button>}
    </div>
  );
}
