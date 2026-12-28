"use client";

import { useSyncExternalStore } from "react";

/**
 * Tanggal yang sedang dipilih di Kalender (tampilan HP), dibagikan ke tombol "Buat jadwal" di halaman yang sama.
 * Hanya di memori: hilang saat halaman dimuat ulang, dan dikosongkan saat Kalender ditutup.
 */
let day: string | null = null;
const listeners = new Set<() => void>();

export function setCalendarDay(next: string | null) {
  if (next === day) return;
  day = next;
  listeners.forEach((l) => l());
}

export function useCalendarDay(): string | null {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; },
    () => day,
    () => null,
  );
}
