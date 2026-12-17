"use client";

import { useState } from "react";
import EventList from "./EventList";
import SongProposalsPanel from "./SongProposalsPanel";
import SwapRequestsPanel from "./SwapRequestsPanel";

type Tab = "jadwal" | "usulan" | "pengganti";

/**
 * Halaman Jadwal acara: tab untuk jenis isi yang berbeda (daftar acara, usulan lagu, permintaan pengganti), sedangkan filter
 * (bulan, jenis ibadah, status, ruangan, ...) hanya menyaring isi daftar acara. Tab "Usulan lagu" khusus Penjadwal; tab "Pengganti"
 * muncul hanya bila ada permintaan. Semua panel tetap terpasang (disembunyikan) supaya angka di tab selalu mutakhir dan filter tidak hilang.
 */
export default function JadwalTabs({ scope, openIds, canProposals, canSwap, initialTab }: { scope: React.ComponentProps<typeof EventList>["scope"]; openIds?: string[]; canProposals: boolean; canSwap: boolean; initialTab: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [nProp, setNProp] = useState(0);
  const [nSwap, setNSwap] = useState(0);
  const tabs: { k: Tab; label: string }[] = [
    { k: "jadwal", label: "Jadwal" },
    ...(canProposals ? [{ k: "usulan" as const, label: nProp ? `Usulan lagu (${nProp})` : "Usulan lagu" }] : []),
    ...(canSwap && nSwap > 0 ? [{ k: "pengganti" as const, label: `Pengganti (${nSwap})` }] : []),
  ];
  const active: Tab = tabs.some((t) => t.k === tab) ? tab : "jadwal";
  const pick = (k: Tab) => {
    setTab(k);
    try { window.history.replaceState(null, "", k === "jadwal" ? "/jadwal" : `/jadwal?tab=${k}`); } catch { /* tanpa riwayat */ }
  };
  return (
    <div className="flex flex-col gap-4">
      {tabs.length > 1 && (
        <div role="tablist" aria-label="Bagian Jadwal acara" className="flex gap-1 rounded-full bg-[var(--bg)] p-1 lg:max-w-[560px]">
          {tabs.map((t) => (
            <button key={t.k} role="tab" type="button" aria-selected={active === t.k} onClick={() => pick(t.k)}
              className={`h-10 flex-1 whitespace-nowrap rounded-full px-3 text-[13.5px] font-bold ${active === t.k ? "bg-white text-[var(--primary-ink)] shadow-sm" : "text-[var(--ink-2)]"}`}>{t.label}</button>
          ))}
        </div>
      )}
      <div hidden={active !== "jadwal"}><EventList scope={scope} openIds={openIds} /></div>
      {canProposals && <div hidden={active !== "usulan"}><SongProposalsPanel onCount={setNProp} /></div>}
      {canSwap && <div hidden={active !== "pengganti"}><SwapRequestsPanel onCount={setNSwap} /></div>}
    </div>
  );
}
