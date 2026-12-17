"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useOnBadgesChanged } from "@/components/ui/LiveBadges";
import { dayShort, hm } from "@/lib/ui";
import { btnPrimary, callApi } from "./api";

type Item = { eventId: string; title: string; startsAt: string; endsAt: string; songs: number; submittedBy: string | null; submittedAt: string | null };

/**
 * Usulan lagu dari Liturgos/WL yang menunggu persetujuan Penjadwal, terdekat dulu. Meninjau dilakukan di tab Lagu pada acaranya
 * (bisa mengubah urutan atau lagu, lalu setujui dan bagikan, atau kembalikan dengan catatan).
 */
export default function SongProposalsPanel({ onCount }: { onCount?: (n: number) => void }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const load = useCallback(async () => {
    const r = await callApi("GET", "/api/v1/setlist-proposals");
    if (r.ok) setItems(r.data.items as Item[]);
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { onCount?.(items?.length ?? 0); }, [items?.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useOnBadgesChanged(load); // usulan baru masuk atau sudah diputuskan di tempat lain: daftar ikut diperbarui

  if (items === null) return <p className="px-1 py-6 text-center text-sm text-[var(--ink-2)]">Memuat…</p>;
  if (items.length === 0) return <p className="rounded-[20px] border border-[var(--line)] bg-white px-4 py-8 text-center text-sm font-semibold text-[var(--ink-2)]">Tidak ada usulan lagu yang menunggu persetujuan.</p>;
  return (
    <section aria-label="Usulan lagu" className="flex flex-col gap-3">
      <p className="m-0 text-xs font-medium text-[var(--ink-2)]">Liturgos/WL sudah menyusun lagu dan mengajukannya. Buka acaranya, lalu tab Lagu untuk meninjau.</p>
      <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
        {items.map((it) => (
          <li key={it.eventId} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--line)] bg-white p-3.5">
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="text-sm font-extrabold">{it.title}</span>
              <span className="text-[13px] font-semibold text-[var(--ink-2)]">{dayShort(it.startsAt)}, {hm(it.startsAt)}–{hm(it.endsAt)} · {it.songs} lagu</span>
              <span className="text-xs font-medium text-[var(--ink-2)]">Diajukan{it.submittedBy ? ` oleh ${it.submittedBy}` : ""}{it.submittedAt ? ` · ${dayShort(it.submittedAt)}` : ""}</span>
            </div>
            <Link href={`/jadwal/${it.eventId}`} className={`${btnPrimary} flex items-center`}>Tinjau usulan</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
