"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { callApi } from "@/components/jadwal/api";
import { themeColor } from "@/lib/devotionThemeColors";
import ThemeChip from "./ThemeChip";

type Item = { id: string; title: string; reference: string; excerpt: string; publishAt: string; theme: { id: string; name: string; color: string } | null };

const keyFor = (day: string) => `renungan-popup:${day}`;
const jakartaDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
const dateText = (iso: string) => new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", weekday: "short", day: "numeric", month: "short" }).format(new Date(iso));

/**
 * Popup renungan hari ini: di tengah layar dengan latar kabur, sekali sehari di perangkat ini (hari menurut waktu setempat).
 * Setelah tampil sekali, tidak muncul lagi hari itu, apa pun yang ditekan. Tidak muncul bila sudah ditandai dibaca.
 */
export default function RenunganPopup({ item }: { item: Item | null }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!item) return;
    const day = jakartaDay();
    try {
      if (localStorage.getItem(keyFor(day))) return;
      localStorage.setItem(keyFor(day), item.id); // dihitung sudah tampil begitu muncul
      for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k && k.startsWith("renungan-popup:") && k !== keyFor(day)) localStorage.removeItem(k); }
    } catch { /* penyimpanan tidak tersedia: tampilkan saja */ }
    setOpen(true);
  }, [item]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [open]);

  if (!item || !open) return null;
  const c = item.theme ? themeColor(item.theme.color) : null;
  const markRead = async () => { await callApi("POST", `/api/v1/devotions/${item.id}/read`, { read: true }); setOpen(false); };

  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-[#171a2c]/35 p-5 backdrop-blur-md" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="ren-popup-title" className="relative flex max-h-[88vh] w-full max-w-[420px] flex-col gap-2.5 overflow-y-auto rounded-[26px] bg-white p-6 shadow-[0_20px_50px_rgba(15,18,60,0.35)]">
        <button type="button" onClick={() => setOpen(false)} aria-label="Tutup" className="absolute right-3.5 top-3.5 grid size-8 place-items-center rounded-full bg-[var(--bg)] text-sm font-extrabold text-[var(--ink-2)] hover:brightness-95">✕</button>
        <span className="grid size-[46px] place-items-center rounded-[15px] bg-[var(--gold-soft)] text-[var(--gold-ink)]" style={c ? { background: c.soft, color: c.ink } : undefined} aria-hidden="true">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5v-16Z" /><path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H20" /></svg>
        </span>
        <ThemeChip theme={item.theme} className="mt-1 self-start" />
        <span className="text-[11.5px] font-extrabold uppercase tracking-[0.08em] text-[var(--gold-ink)]" style={c ? { color: c.ink } : undefined}>Renungan hari ini · {dateText(item.publishAt)}</span>
        <h2 id="ren-popup-title" className="m-0 pr-6 text-[22px] font-extrabold leading-tight">{item.title}</h2>
        <span className="text-[13px] font-bold text-[var(--gold-ink)]" style={c ? { color: c.ink } : undefined}>{item.reference}</span>
        <p className="m-0 text-[14.5px] font-medium leading-relaxed text-[#3d3a2c]">{item.excerpt}</p>
        <Link href={`/renungan/${item.id}`} onClick={() => setOpen(false)} className="mt-2 flex h-12 items-center justify-center rounded-[14px] bg-[var(--primary)] text-[15px] font-extrabold text-white hover:brightness-110">Baca selengkapnya</Link>
        <div className="flex gap-2">
          <button type="button" onClick={() => setOpen(false)} className="h-[42px] flex-1 rounded-[14px] border-[1.5px] border-[var(--line)] bg-white text-sm font-extrabold text-[var(--ink-2)] hover:bg-[var(--bg)]">Nanti saja</button>
          <button type="button" onClick={markRead} className="h-[42px] flex-1 rounded-[14px] border-[1.5px] border-[#bfe0d0] bg-white text-sm font-extrabold text-[#1F5F4A] hover:bg-[#f2faf6]">✓ Sudah dibaca</button>
        </div>
      </div>
    </div>
  );
}
