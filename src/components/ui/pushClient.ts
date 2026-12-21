import { callApi, errMsg } from "@/components/jadwal/api";

/** Bantuan notifikasi HP di sisi browser: dipakai pengaturan Notifikasi dan popup pengingat mengaktifkan notifikasi. */

export function keyBytes(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export const isIos = () => typeof navigator !== "undefined" && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
export const isStandalone = () => typeof window !== "undefined" && (window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true);
export const pushSupported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** Minta izin, berlangganan, dan daftarkan perangkat ini ke server. `permission` terisi bila izin tidak diberikan. */
export async function enablePush(publicKey: string): Promise<{ ok: true; endpoint: string } | { ok: false; message: string; denied?: boolean }> {
  try {
    const p = await Notification.requestPermission();
    if (p !== "granted") return { ok: false, message: "Izin notifikasi tidak diberikan.", denied: true };
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
    const j = sub.toJSON();
    const r = await callApi("POST", "/api/v1/me/notifications/subscribe", { endpoint: sub.endpoint, keys: { p256dh: j.keys?.p256dh, auth: j.keys?.auth }, userAgent: navigator.userAgent, standalone: isStandalone() });
    if (!r.ok) { await sub.unsubscribe().catch(() => undefined); return { ok: false, message: errMsg(r.data) }; }
    return { ok: true, endpoint: sub.endpoint };
  } catch {
    return { ok: false, message: "Gagal mengaktifkan notifikasi di perangkat ini." };
  }
}
