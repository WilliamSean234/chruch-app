"use client";

import { useState } from "react";
import Modal from "@/components/master/Modal";

export type NotifyOption = { value: string; label: string; hint: string; meta?: string; disabled?: boolean };

/**
 * Dialog pilihan penerima notifikasi. Dipakai SETIAP KALI sesuatu mau dibagikan ke pelayan, supaya jelas siapa yang akan dikabari:
 * tidak ada pilihan yang terpilih sendiri, dan ada pilihan "tanpa notifikasi".
 */
export default function NotifyChoice({ title, lead, options, confirmLabel, busy, error, blocked, onConfirm, onClose }: {
  title: string; lead: React.ReactNode; options: NotifyOption[]; confirmLabel: (value: string) => string; busy?: boolean;
  error?: string | null; /** alasan pilihan tidak bisa dipakai sama sekali (mis. acara belum terbit) */ blocked?: string | null;
  onConfirm: (value: string) => void; onClose: () => void;
}) {
  const [pick, setPick] = useState<string | null>(null);
  return (
    <Modal title={title} onClose={onClose}
      footer={<>
        <button type="button" className="h-11 rounded-xl border border-[#D0D3E8] bg-white px-4 text-sm font-bold text-[var(--primary-ink)]" onClick={onClose}>Batal</button>
        <button type="button" className="h-11 rounded-xl bg-[var(--primary)] px-5 text-sm font-bold text-white hover:brightness-110 disabled:opacity-50" disabled={busy || !pick || !!blocked} onClick={() => pick && onConfirm(pick)}>
          {busy ? "Memproses…" : pick ? confirmLabel(pick) : "Pilih dulu"}
        </button>
      </>}>
      <div className="flex flex-col gap-4">
        <div className="text-sm font-medium leading-relaxed text-[var(--ink-2)]">{lead}</div>
        {blocked && <p role="status" className="m-0 rounded-xl bg-[#FFFBF0] px-3.5 py-2.5 text-sm font-semibold text-[#6F4304]">{blocked}</p>}
        <fieldset className="flex flex-col gap-2 border-0 p-0" disabled={!!blocked}>
          <legend className="mb-1 text-[13px] font-bold">Siapa yang diberi tahu?</legend>
          {options.map((o) => (
            <label key={o.value} className={`flex items-start gap-3 rounded-xl border p-3 ${pick === o.value ? "border-[var(--primary)] bg-[var(--primary-soft)]" : "border-[var(--line)] bg-white"} ${o.disabled ? "opacity-60" : "cursor-pointer"}`}>
              <input type="radio" name="notify-choice" className="mt-1 size-[18px] flex-none accent-[var(--primary)]" checked={pick === o.value} disabled={o.disabled} onChange={() => setPick(o.value)} />
              <span className="flex flex-col">
                <span className="text-sm font-bold">{o.label}</span>
                <span className="text-xs font-medium leading-snug text-[var(--ink-2)]">{o.hint}</span>
                {o.meta && <span className="mt-0.5 text-xs font-bold text-[var(--ink-2)]">{o.meta}</span>}
              </span>
            </label>
          ))}
        </fieldset>
        {error && <p role="alert" className="m-0 rounded-xl bg-[#FFF5F5] px-3.5 py-2.5 text-sm font-semibold text-[#9B1C1C]">{error}</p>}
      </div>
    </Modal>
  );
}
