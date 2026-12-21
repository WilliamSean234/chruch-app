"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { callApi } from "@/components/jadwal/api";
import { showToast } from "@/components/ui/Toast";
import { enablePush, isIos, isStandalone, pushSupported } from "@/components/ui/pushClient";

const SEEN = "notif-prompt-seen"; // sessionStorage: sekali setiap aplikasi dibuka
const OFF = "notif-prompt-off"; // localStorage: "Jangan ingatkan lagi" di HP ini

type Mode = "ask" | "ios" | "denied";

/** Popup kecil di tengah layar: mengingatkan mengaktifkan notifikasi bila HP ini belum aktif. Muncul sekali setiap aplikasi dibuka. */
export default function NotifyPrompt() {
  const path = usePathname();
  const [mode, setMode] = useState<Mode | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || path.startsWith("/notifikasi")) return;
    try { if (sessionStorage.getItem(SEEN) || localStorage.getItem(OFF)) return; sessionStorage.setItem(SEEN, "1"); } catch { return; }
    let cancelled = false;
    void (async () => {
      const r = await callApi("GET", "/api/v1/me/notifications");
      if (!r.ok || !r.data?.configured || cancelled) return;
      if (!pushSupported()) { if (isIos() && !isStandalone()) setMode("ios"); return; } // iPhone di Safari biasa: perlu dipasang ke Layar Utama dulu
      if (Notification.permission === "denied") { setMode("denied"); return; }
      const sub = await navigator.serviceWorker.ready.then((reg) => reg.pushManager.getSubscription()).catch(() => null);
      if (sub && (r.data.devices as { endpoint: string }[]).some((d) => d.endpoint === sub.endpoint)) return; // sudah aktif di HP ini
      if (cancelled) return;
      setKey(r.data.publicKey); setMode("ask");
    })();
    return () => { cancelled = true; };
  }, [path]);

  if (!mode) return null;
  const close = () => setMode(null);
  const never = () => { try { localStorage.setItem(OFF, "1"); } catch { /* abaikan */ } close(); };
  const enable = async () => {
    if (!key) return;
    setBusy(true);
    const r = await enablePush(key);
    setBusy(false);
    showToast(r.ok ? "Notifikasi diaktifkan di HP ini" : r.message, r.ok ? "success" : "error");
    close();
  };

  const text = mode === "ask" ? "Aktifkan notifikasi supaya jadwal pelayanan Anda tidak terlewat."
    : mode === "ios" ? "Di iPhone, tambahkan aplikasi ke Layar Utama dulu (Bagikan, lalu Tambah ke Layar Utama), kemudian buka dari ikonnya."
    : "Notifikasi diblokir di HP ini. Aktifkan lagi lewat pengaturan notifikasi di HP atau browser Anda.";
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-[#171a2c]/45 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div role="dialog" aria-modal="true" aria-label="Aktifkan notifikasi" className="flex w-full max-w-[280px] flex-col items-center gap-3 rounded-[20px] bg-white p-5 text-center shadow-[0_24px_60px_-20px_rgba(30,34,90,0.5)]">
        <span className="grid size-11 place-items-center rounded-full bg-[#EEF0FD] text-[#3037A8]" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0112 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 003.4 0" /></svg>
        </span>
        <p className="m-0 text-sm font-semibold leading-snug">{text}</p>
        <div className="flex w-full gap-2">
          <button type="button" onClick={close} className="h-11 flex-1 rounded-xl border border-[var(--line)] bg-white text-sm font-bold hover:bg-[var(--bg)]">{mode === "ask" ? "Nanti" : "Mengerti"}</button>
          {mode === "ask" && <button type="button" disabled={busy} onClick={enable} className="h-11 flex-1 rounded-xl bg-[var(--primary)] text-sm font-bold text-white hover:brightness-110 disabled:opacity-50">Aktifkan</button>}
        </div>
        <button type="button" onClick={never} className="text-xs font-semibold text-[var(--ink-2)] underline-offset-2 hover:underline">Jangan ingatkan lagi</button>
      </div>
    </div>
  );
}
