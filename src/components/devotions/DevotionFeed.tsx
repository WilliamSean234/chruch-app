"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { callApi, errMsg } from "@/components/jadwal/api";
import { showToast } from "@/components/ui/Toast";
import { firstVerse } from "@/lib/devotionRules";
import { themeColor } from "@/lib/devotionThemeColors";
import ThemeChip from "./ThemeChip";
import { dayLabel, dayShort, sameDay, type DevotionItem, type ThemeItem } from "./devotionUi";

/** Tab Baca: renungan terbaru di atas dan terbuka, arsip di bawahnya tertutup. Mengetuk satu renungan membukanya dan menutup yang lain. */
export default function DevotionFeed({ initial, next: initialNext, canWrite = false, themes = [] }: { initial: DevotionItem[]; next: string | null; canWrite?: boolean; themes?: ThemeItem[] }) {
  const [items, setItems] = useState(initial);
  const [next, setNext] = useState(initialNext);
  const [busy, setBusy] = useState(false);
  const [only, setOnly] = useState(false); // hanya yang belum dibaca
  const [themeId, setThemeId] = useState<string | null>(null); // saring per tema
  const [picked, setPicked] = useState<string | null>(null); // renungan yang dipilih untuk dibuka; kosong = yang teratas
  const openCard = useRef<HTMLElement>(null);

  // Kartu di atasnya menutup saat pilihan berpindah, jadi pastikan yang baru dibuka tetap terlihat.
  useEffect(() => { if (picked) openCard.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [picked]);

  const pick = async (id: string | null) => {
    if (id === themeId) return;
    setThemeId(id);
    setPicked(null);
    setBusy(true);
    const r = await callApi("GET", `/api/v1/devotions${id ? `?theme=${encodeURIComponent(id)}` : ""}`);
    setBusy(false);
    if (!r.ok) { showToast(errMsg(r.data), "error"); setThemeId(themeId); return; }
    setItems(r.data.items); setNext(r.data.next);
  };

  const more = async () => {
    if (!next) return;
    setBusy(true);
    const r = await callApi("GET", `/api/v1/devotions?before=${encodeURIComponent(next)}${themeId ? `&theme=${encodeURIComponent(themeId)}` : ""}`);
    setBusy(false);
    if (!r.ok) { showToast(errMsg(r.data), "error"); return; }
    setItems((x) => [...x, ...r.data.items]); setNext(r.data.next);
  };
  const markRead = async (id: string) => {
    const r = await callApi("POST", `/api/v1/devotions/${id}/read`, { read: true });
    if (!r.ok) { showToast(errMsg(r.data), "error"); return; }
    setItems((x) => x.map((i) => (i.id === id ? { ...i, read: true } : i)));
    showToast("Ditandai sudah dibaca");
  };

  if (!items.length && themeId) {
    return (
      <div className="flex w-full flex-col gap-4">
        <ThemeBar themes={themes} themeId={themeId} onPick={pick} />
        <p className="m-0 rounded-[20px] border border-[var(--line)] bg-white p-6 text-sm font-semibold text-[var(--ink-2)]">{busy ? "Memuat…" : "Belum ada renungan yang tayang untuk tema ini."}</p>
      </div>
    );
  }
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
  const unread = items.filter((i) => !i.read).length;
  const list = only ? items.filter((i) => !i.read) : items;
  const openId = list.some((i) => i.id === picked) ? picked : list[0]?.id;

  return (
    <div className="flex w-full flex-col gap-5">
      <ThemeBar themes={themes} themeId={themeId} onPick={pick} />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Tampilkan">
        <button type="button" aria-pressed={!only} onClick={() => setOnly(false)} className={`rounded-full px-3.5 py-1.5 text-[13px] font-extrabold ${!only ? "bg-[var(--primary)] text-white" : "bg-[var(--primary-soft)] text-[var(--primary-ink)]"}`}>Semua</button>
        <button type="button" aria-pressed={only} onClick={() => setOnly(true)} className={`rounded-full px-3.5 py-1.5 text-[13px] font-extrabold ${only ? "bg-[var(--primary)] text-white" : "bg-[var(--primary-soft)] text-[var(--primary-ink)]"}`}>Belum dibaca{unread ? ` · ${unread}` : ""}</button>
      </div>

      {list.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {list.map((i, n) => {
            const open = i.id === openId;
            const fc = i.theme ? themeColor(i.theme.color) : null; // warna tema; tanpa tema memakai emas bawaan
            const today = i.publishAt ? sameDay(i.publishAt, new Date()) : false;
            const when = today ? "Hari ini · " : i.id === items[0]!.id ? "Terbaru · " : "";
            return (
              <Fragment key={i.id}>
                {n === 1 && <li className="pt-2"><h3 className="m-0 text-[11.5px] font-extrabold uppercase tracking-[0.08em] text-[var(--gold-ink)]">Sebelumnya</h3></li>}
                <li>
                  {open ? (
                    <article ref={openCard} className="flex scroll-mb-28 scroll-mt-24 flex-col gap-2.5 rounded-[22px] border p-5" style={fc ? { background: `linear-gradient(135deg, ${fc.softer}, ${fc.soft})`, borderColor: fc.border } : { background: "linear-gradient(135deg,#fbf3df,#f7ebd2)", borderColor: "#ecd9a8" }}>
                      <ThemeChip theme={i.theme} className="self-start" />
                      <span className="text-[11.5px] font-extrabold uppercase tracking-[0.08em]" style={{ color: fc ? fc.ink : "var(--gold-ink)" }}>{when}{dayLabel(i.publishAt!)}</span>
                      <h2 className="m-0 text-xl font-extrabold leading-tight">{i.title}</h2>
                      <span className="text-sm font-bold" style={{ color: fc ? fc.ink : "var(--gold-ink)" }}>{i.reference}</span>
                      {i.verseText && <p className="m-0 line-clamp-6 py-1 font-serif text-[19px] font-medium leading-relaxed text-[#33301f]">{firstVerse(i.verseText)}</p>}
                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        <Link href={`/renungan/${i.id}`} className="flex h-10 items-center rounded-xl bg-[var(--primary)] px-4 text-[13px] font-extrabold text-white hover:brightness-110">Mulai membaca ›</Link>
                        {i.read ? <span className="text-[13px] font-extrabold text-[#1F5F4A]">✓ Sudah dibaca</span>
                          : <button type="button" onClick={() => markRead(i.id)} className="rounded-xl border border-[#D0D3E8] bg-white px-4 py-2 text-[13px] font-bold text-[var(--primary-ink)] hover:bg-[#f3f4f9]">Tandai sudah dibaca</button>}
                      </div>
                    </article>
                  ) : (
                    <button type="button" aria-expanded={false} onClick={() => setPicked(i.id)} className="flex w-full items-center gap-3 rounded-[20px] border border-l-4 border-[var(--line)] bg-white px-4 py-3.5 text-left hover:bg-[var(--bg)]" style={fc ? { borderLeftColor: fc.solid } : undefined}>
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        {i.theme && <ThemeChip theme={i.theme} className="mb-0.5 self-start" />}
                        <span className="text-[15px] font-extrabold leading-snug">{i.title}</span>
                        <span className="text-[13px] font-medium text-[var(--ink-2)]">{i.reference} · {i.publishAt ? dayShort(i.publishAt) : ""}</span>
                      </span>
                      {i.read ? <span className="flex-none text-[13px] font-extrabold text-[#1F5F4A]">✓ Dibaca</span> : <span className="flex-none whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2.5 py-1 text-[11.5px] font-extrabold text-[var(--primary-ink)]">Belum dibaca</span>}
                    </button>
                  )}
                </li>
              </Fragment>
            );
          })}
        </ul>
      )}
      {only && list.length === 0 && <p className="m-0 text-sm font-semibold text-[var(--ink-2)]">Semua renungan yang dimuat sudah dibaca.</p>}
      {next && <button type="button" onClick={more} disabled={busy} className="h-11 self-start rounded-xl border border-[#D0D3E8] bg-white px-5 text-sm font-bold text-[var(--primary-ink)] hover:bg-[#f3f4f9] disabled:opacity-60">{busy ? "Memuat…" : "Muat yang lebih lama"}</button>}
    </div>
  );
}

/** Baris penyaring tema (hanya bila ada tema yang sudah punya renungan tayang). */
function ThemeBar({ themes, themeId, onPick }: { themes: ThemeItem[]; themeId: string | null; onPick: (id: string | null) => void }) {
  if (!themes.length) return null;
  return (
    <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Tema">
      <button type="button" aria-pressed={themeId === null} onClick={() => onPick(null)} className={`flex-none rounded-full px-3.5 py-1.5 text-[13px] font-extrabold ${themeId === null ? "bg-[var(--ink)] text-white" : "bg-white text-[var(--ink-2)] ring-1 ring-[var(--line)]"}`}>Semua tema</button>
      {themes.map((t) => {
        const c = themeColor(t.color);
        const on = themeId === t.id;
        return (
          <button key={t.id} type="button" aria-pressed={on} onClick={() => onPick(t.id)} className="flex flex-none items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-extrabold"
            style={on ? { background: c.solid, color: "#fff" } : { background: c.soft, color: c.ink }}>
            <span className="size-2 rounded-full" style={{ background: on ? "#fff" : c.solid }} aria-hidden="true" />{t.name}
          </button>
        );
      })}
    </div>
  );
}
