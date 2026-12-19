"use client";

import { useEffect } from "react";
import { askConfirm } from "@/components/ui/Confirm";
import { logoutAction } from "@/lib/logoutAction";

/**
 * Geser balik (swipe kiri/tombol kembali) dari halaman pertama setelah login akan membawa ke halaman login.
 * Supaya tidak keluar tanpa sengaja, di atas halaman pertama itu dipasang satu entri riwayat penjaga ("top"):
 * saat pengguna mundur melewatinya (sampai entri "root"), muncul pertanyaan "Keluar dari akun?".
 * Batal = tetap di halaman yang sama (entri penjaga dipasang lagi); Keluar = sesi diakhiri.
 * Hanya dipasang pada halaman yang dibuka tepat setelah login (penanda di sessionStorage dari halaman login).
 */
const FLAG = "from-login";
const KEY = "chGuard";

let asking = false;

const mark = (v: "root" | "top") => ({ ...(window.history.state ?? {}), [KEY]: v });

async function onRoot() {
  if (asking) return;
  asking = true;
  window.history.pushState(mark("top"), ""); // tetap di halaman ini sementara menunggu jawaban
  try {
    const ok = await askConfirm("Anda akan kembali ke halaman login.", { title: "Keluar dari akun?", confirmLabel: "Keluar", cancelLabel: "Tetap di sini" });
    if (ok) await logoutAction();
  } finally { asking = false; }
}

export default function BackToLoginGuard() {
  useEffect(() => {
    let installed = false;
    try {
      const cur = window.history.state?.[KEY];
      if (!cur && sessionStorage.getItem(FLAG) === "1") {
        sessionStorage.removeItem(FLAG);
        window.history.replaceState(mark("root"), "");
        window.history.pushState(mark("top"), "");
        installed = true;
      } else if (cur === "root") {
        void onRoot(); // halaman dimuat ulang tepat di entri root
      }
    } catch { /* penyimpanan dimatikan: tanpa penjaga */ }
    const attach = installed || window.history.state?.[KEY];
    if (!attach) return;
    const onPop = (e: PopStateEvent) => { if (e.state?.[KEY] === "root") void onRoot(); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  return null;
}
