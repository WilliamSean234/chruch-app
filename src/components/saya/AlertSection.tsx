"use client";

import { useEffect, useState } from "react";
import { askConfirm } from "@/components/ui/Confirm";
import { showNotice } from "@/components/ui/NoticeHost";
import { showToast } from "@/components/ui/Toast";
import { callApi, errMsg } from "@/components/jadwal/api";
import { alertFireAt, alertLabel, ALERT_OPTIONS, ALERT_SLOTS } from "@/lib/alertOptions";

type State = { eligible: boolean; startsAt?: string; alerts: { slot: number; minutesBefore: number }[] };

const Bell = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 9a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9Z" /><path d="M10 19a2 2 0 0 0 4 0" />
  </svg>
);
const UpDown = () => (
  <svg width="13" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m7 9 5-5 5 5M7 15l5 5 5-5" /></svg>
);

/**
 * Alert pribadi pelayan di rincian jadwal: dua baris "Alert" dengan pilihan waktu (Tidak ada, saat acara dimulai, 5 menit … 2 hari sebelumnya).
 * Hanya muncul untuk acara terbit yang belum mulai dan tempat pelayan itu bertugas; bila dia batal atau digantikan, alertnya ikut batal.
 */
export default function AlertSection({ eventId, heading = true }: { eventId: string; heading?: boolean }) {
  const [st, setSt] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    setSt(null);
    callApi("GET", `/api/v1/events/${eventId}/alerts`).then((r) => { if (live && r.ok) setSt(r.data); });
    return () => { live = false; };
  }, [eventId]);

  if (!st?.eligible || !st.startsAt) return null;
  const startsAt = st.startsAt;
  const valueOf = (slot: number) => st.alerts.find((a) => a.slot === slot)?.minutesBefore ?? null;
  const passed = (m: number) => alertFireAt(startsAt, m).getTime() <= Date.now();

  const change = async (slot: number, raw: string) => {
    setBusy(true);
    const r = await callApi("PUT", `/api/v1/events/${eventId}/alerts`, { slot, minutesBefore: raw === "" ? null : Number(raw) });
    setBusy(false);
    if (!r.ok) { showNotice(errMsg(r.data), "Alert belum tersimpan"); return; }
    setSt(r.data);
  };

  const applyAll = async () => {
    const alerts = ALERT_SLOTS.map((slot) => ({ slot, minutesBefore: valueOf(slot) }));
    if (!(await askConfirm("Pakai susunan alert ini untuk semua jadwal saya yang akan datang? Alert yang sudah ada di jadwal lain akan diganti.", { confirmLabel: "Terapkan ke semua", cancelLabel: "Tidak jadi", danger: false }))) return;
    setBusy(true);
    const r = await callApi("POST", "/api/v1/me/alerts", { alerts });
    setBusy(false);
    if (!r.ok) { showNotice(errMsg(r.data), "Gagal menerapkan"); return; }
    showToast(`Alert diterapkan ke ${r.data.touched} jadwal`);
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
        Pesan alert hanya untuk jadwal Anda sendiri. Bila Anda batal atau digantikan, alert ini ikut batal.
      </p>
      {st.alerts.length > 0 && (
        <button type="button" onClick={applyAll} disabled={busy} className="self-start text-[13px] font-bold text-[var(--primary-ink)] underline-offset-2 hover:underline disabled:opacity-50">
          Terapkan ke semua jadwal saya
        </button>
      )}
    </div>
  );
}
