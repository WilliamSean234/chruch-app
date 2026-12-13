"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { askConfirm } from "@/components/ui/Confirm";

/**
 * Menjaga tulisan di formulir agar tidak hilang karena tidak sengaja:
 * - menyimpan otomatis ke perangkat ini (bisa dipulihkan saat formulir dibuka lagi),
 * - menahan gerakan kembali (geser dari tepi layar, tombol kembali) dan bertanya dulu bila ada yang belum disimpan,
 * - memperingatkan saat tab ditutup atau dimuat ulang.
 * Kunci penyimpanan dibedakan per formulir. Nilai awal = nilai pada render pertama.
 */
export function useDraftGuard<T>(key: string, value: T) {
  const storeKey = `draft:${key}`;
  const baseline = useRef(JSON.stringify(value));
  const json = JSON.stringify(value);
  const dirty = json !== baseline.current;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const allow = useRef(false);
  const pushed = useRef(false);
  const [restore, setRestore] = useState<T | null>(null);
  const [restoredAt, setRestoredAt] = useState<Date | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storeKey);
      if (raw && raw !== baseline.current) {
        setRestore(JSON.parse(raw) as T);
        const at = localStorage.getItem(`${storeKey}:at`);
        setRestoredAt(at ? new Date(at) : null);
      }
    } catch { /* penyimpanan tidak tersedia: lewati */ }
  }, [storeKey]);

  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => { try { localStorage.setItem(storeKey, json); localStorage.setItem(`${storeKey}:at`, new Date().toISOString()); } catch { /* penuh atau diblokir */ } }, 400);
    return () => clearTimeout(t);
  }, [storeKey, json, dirty]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { if (allow.current) return; e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // Satu entri riwayat tambahan di URL yang sama: gerakan kembali pertama hanya membuangnya, lalu kita bertanya.
  useEffect(() => {
    if (!dirty || pushed.current) return;
    pushed.current = true;
    window.history.pushState(window.history.state, "", window.location.href);
  }, [dirty]);

  useEffect(() => {
    const onPop = async () => {
      if (allow.current || !pushed.current) return;
      if (!dirtyRef.current) { allow.current = true; window.history.back(); return; }
      window.history.pushState(window.history.state, "", window.location.href);
      const leave = await askConfirm("Renungan ini belum disimpan. Bila keluar sekarang, tulisan hilang dari layar, tetapi salinannya tetap ada di HP ini dan bisa dipulihkan saat formulir dibuka lagi. Tetap keluar?", { danger: true, confirmLabel: "Keluar", cancelLabel: "Tetap di sini", title: "Belum disimpan" });
      if (leave) { allow.current = true; window.history.go(-2); }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  /** Panggil sebelum berpindah halaman dengan sengaja (setelah simpan, hapus, atau batal). */
  const release = useCallback(() => {
    allow.current = true;
    try { localStorage.removeItem(storeKey); localStorage.removeItem(`${storeKey}:at`); } catch { /* abaikan */ }
  }, [storeKey]);
  const discardRestore = useCallback(() => {
    setRestore(null);
    try { localStorage.removeItem(storeKey); localStorage.removeItem(`${storeKey}:at`); } catch { /* abaikan */ }
  }, [storeKey]);

  return { dirty, restore, restoredAt, discardRestore, release, hasExtraEntry: () => pushed.current };
}
