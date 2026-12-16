"use client";

import { useEffect, useState, type ReactNode } from "react";

export type ProfileTab = { key: string; label: string; /** ada yang perlu dilihat (penanda angka) di tab ini */ dot: boolean; content: ReactNode };

const KEY = "profil-tab";
const tabBtn = (on: boolean) => `relative h-10 min-w-0 flex-1 truncate rounded-full px-2 text-[13px] font-bold ${on ? "bg-white text-[var(--primary-ink)] shadow-sm" : "text-[var(--ink-2)]"}`;

/** Menu halaman Profil dibagi per tab supaya tidak memanjang ke bawah. Tab terakhir yang dibuka diingat selama sesi peramban. */
export default function ProfileTabs({ tabs }: { tabs: ProfileTab[] }) {
  const [active, setActive] = useState(tabs[0]?.key ?? "");
  useEffect(() => {
    try { const v = sessionStorage.getItem(KEY); if (v && tabs.some((t) => t.key === v)) setActive(v); } catch { /* penyimpanan peramban dimatikan */ }
  }, [tabs]);
  const pick = (k: string) => { setActive(k); try { sessionStorage.setItem(KEY, k); } catch { /* abaikan */ } };
  const cur = tabs.find((t) => t.key === active) ?? tabs[0];
  if (!cur) return null;
  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" aria-label="Menu" className="flex gap-1 rounded-full bg-[var(--bg)] p-1">
        {tabs.map((t) => (
          <button key={t.key} role="tab" type="button" id={`ptab-${t.key}`} aria-selected={t.key === cur.key} aria-controls={`ppanel-${t.key}`} onClick={() => pick(t.key)} className={tabBtn(t.key === cur.key)}>
            {t.label}{t.dot && <span aria-label="ada yang menunggu" className="absolute right-2 top-2 size-2 rounded-full bg-[#B8860B] ring-2 ring-[var(--bg)]" />}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`ppanel-${cur.key}`} aria-labelledby={`ptab-${cur.key}`} className="flex flex-col gap-4">{cur.content}</div>
    </div>
  );
}
