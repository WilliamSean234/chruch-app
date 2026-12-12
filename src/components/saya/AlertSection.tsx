"use client";

import { useEffect, useState } from "react";
import { askConfirm } from "@/components/ui/Confirm";
import { showNotice } from "@/components/ui/NoticeHost";
import { showToast } from "@/components/ui/Toast";
import { callApi, errMsg } from "@/components/jadwal/api";
import { alertFireAt, alertLabel, ALERT_KIND_NOUN, ALERT_OPTIONS, ALERT_SLOTS, type AlertKind } from "@/lib/alertOptions";
import { hm } from "@/lib/ui";

type State = { eligible: boolean; label?: string; startsAt?: string; members?: { id: string; title: string; startsAt: string }[]; alerts: { slot: number; minutesBefore: number }[] };

const Bell = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 9a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9Z" /><path d="M10 19a2 2 0 0 0 4 0" />
  </svg>
);
const UpDown = () => (
  <svg width="13" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m7 9 5-5 5 5M7 15l5 5 5-5" /></svg>
);

/**
 * Alert pribadi di rincian jadwal: dua baris "Alert" dengan pilihan waktu (Tidak ada, 30 menit … 1 minggu sebelumnya).
 * Berlaku untuk ibadah, latihan, rapat, dan acara komunitas milik sendiri yang belum mulai. Ibadah Minggu 1 dan 2 di hari yang sama satu
 * alert, dihitung dari ibadah paling pagi yang dipegang. Bila pelayan batal atau digantikan, alertnya ikut batal.
 */
export default function AlertSection({ kind, targetId, heading = true }: { kind: AlertKind; targetId: string; heading?: boolean }) {
  const [st, setSt] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    setSt(null);
    callApi("GET", `/api/v1/me/alerts?kind=${kind}&targetId=${targetId}`).then((r) => { if (live && r.ok) setSt(r.data); });
    return () => { live = false; };
  }, [kind, targetId]);

  if (!st?.eligible || !st.startsAt) return null;
  const startsAt = st.startsAt;
  const valueOf = (slot: number) => st.alerts.find((a) => a.slot === slot)?.minutesBefore ?? null;
  const passed = (m: number) => alertFireAt(startsAt, m).getTime() <= Date.now();

  const change = async (slot: number, raw: string) => {
    setBusy(true);
    const r = await callApi("PUT", "/api/v1/me/alerts", { kind, targetId, slot, minutesBefore: raw === "" ? null : Number(raw) });
    setBusy(false);
    if (!r.ok) { showNotice(errMsg(r.data), "Alert belum tersimpan"); return; }
    setSt(r.data);
  };

  const applyAll = async () => {
    const alerts = ALERT_SLOTS.map((slot) => ({ slot, minutesBefore: valueOf(slot) }));
    if (!(await askConfirm(`Pakai susunan alert ini untuk semua ${ALERT_KIND_NOUN[kind]} saya yang akan datang? Alert yang sudah ada di sana akan diganti.`, { confirmLabel: "Terapkan ke semua", cancelLabel: "Tidak jadi", danger: false }))) return;
    setBusy(true);
    const r = await callApi("POST", "/api/v1/me/alerts", { kind, alerts });
    setBusy(false);
    if (!r.ok) { showNotice(errMsg(r.data), "Gagal menerapkan"); return; }
    showToast(`Alert diterapkan ke ${r.data.touched} ${ALERT_KIND_NOUN[kind]}`);
  };

  return (
    <div className="flex flex-col gap-2">
      {heading && <div className="flex items-center gap-2.5"><span className="text-xs font-extrabold uppercase tracking-[0.07em] text-[var(--gold-ink)]">Alert</span><span className="h-px flex-1 bg-[#E8E4D6]" /></div>}
      <div className="overflow-hidden rounded-2xl border border-[var(--line)] bg-white">
        {ALERT_SLOTS.map((slot, i) => {
          const v = valueOf(slot);
          return (
            <label key={slot} className={`relative flex min-h-[52px] cursor-pointer items-center gap-3.5 px-4 ${i > 0 ? "border-t border-[var(--line-2)]" : ""}`}>
              <span className="text-[var(--ink-2)]"><Bell /></span>
              <span className="flex-1 text-[15px] font-semibold">Alert</span>
              <span className={`flex items-center gap-1.5 text-[15px] font-semibold ${v === null ? "text-[var(--ink-2)]" : "text-[var(--primary-ink)]"}`}>
                {alertLabel(v)} <span className="text-[var(--ink-2)]"><UpDown /></span>
              </span>
              <select aria-label={`Alert ${slot}`} value={v === null ? "" : String(v)} disabled={busy} onChange={(e) => change(slot, e.target.value)}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
                <option value="">Tidak ada</option>
                {ALERT_OPTIONS.map((o) => (
                  <option key={o.minutes} value={o.minutes} disabled={passed(o.minutes) && o.minutes !== v}>{o.label}</option>
                ))}
              </select>
            </label>
          );
        })}
      </div>
      <p className="m-0 text-xs font-medium leading-relaxed text-[var(--ink-2)]">
        {(st.members?.length ?? 0) > 1
          ? `Satu alert untuk ${st.label}: berbunyi sekali, dihitung dari yang paling pagi (${hm(startsAt)}).`
          : "Alert hanya untuk jadwal Anda sendiri."}
        {kind === "SERVICE" ? " Bila Anda batal atau digantikan, alert ini ikut batal." : ""}
      </p>
      {st.alerts.length > 0 && (
        <button type="button" onClick={applyAll} disabled={busy} className="self-start text-[13px] font-bold text-[var(--primary-ink)] underline-offset-2 hover:underline disabled:opacity-50">
          Terapkan ke semua {ALERT_KIND_NOUN[kind]} saya
        </button>
      )}
    </div>
  );
}

/** Dialog kecil khusus alert (tombol lonceng di daftar Jadwal saya; dipakai juga untuk rapat yang membuka halamannya sendiri). */
export function AlertDialog({ kind, targetId, title, when, onClose }: { kind: AlertKind; targetId: string; title: string; when: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-[#171a2c]/45 p-4 backdrop-blur-[2px]" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="alert-dlg-title"
        className="flex max-h-[88vh] w-full max-w-[420px] flex-col gap-4 overflow-y-auto rounded-[22px] border border-[var(--line)] bg-white p-6 shadow-[0_24px_60px_-20px_rgba(30,34,90,0.5)]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 id="alert-dlg-title" className="m-0 text-lg font-extrabold leading-snug">{title}</h2>
            <p className="m-0 text-sm font-semibold text-[var(--ink-2)]">{when}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Tutup" className="grid size-9 flex-none place-items-center rounded-full text-[var(--ink-2)] hover:bg-[var(--bg)]">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <AlertSection kind={kind} targetId={targetId} />
        <p className="m-0 text-xs font-medium text-[var(--ink-2)]">Bila bagian Alert tidak tampil, jadwalnya sudah mulai atau belum terbit.</p>
      </div>
    </div>
  );
}
