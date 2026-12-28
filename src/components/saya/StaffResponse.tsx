"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { askConfirm } from "@/components/ui/Confirm";
import { showNotice } from "@/components/ui/NoticeHost";
import { callApi, errMsg } from "@/components/jadwal/api";

export type SeatResponse = "ACCEPTED" | "DECLINED" | null;

/**
 * Pertanyaan "Bersedia bertugas?" untuk petugas yang masih draf. Hanya muncul di Jadwal saya milik orangnya sendiri.
 * Menjawab Tidak menghilangkan tugas dari Jadwal saya dan memberi tahu pengatur lewat penanda di jadwal.
 */
export default function StaffResponse({ assignmentId, response }: { assignmentId: string; response: SeatResponse }) {
  const router = useRouter();
  const [state, setState] = useState<SeatResponse>(response);
  const [busy, setBusy] = useState(false);

  const send = async (next: "ACCEPTED" | "DECLINED") => {
    if (busy || state === next) return;
    if (next === "DECLINED" && !(await askConfirm("Tidak bersedia untuk tugas ini? Tugas akan hilang dari Jadwal saya dan Penjadwal akan menggantinya.", { confirmLabel: "Tidak bersedia", cancelLabel: "Kembali", danger: true }))) return;
    setBusy(true);
    const r = await callApi("POST", `/api/v1/seats/${assignmentId}/response`, { response: next });
    setBusy(false);
    if (!r.ok) { showNotice(errMsg(r.data), "Jawaban belum terkirim"); return; }
    setState(next);
    router.refresh();
  };

  const on = "border-transparent bg-[var(--primary)] text-white";
  const off = "border-[var(--line)] bg-white text-[var(--ink)] hover:bg-[var(--bg)]";
  return (
    <div className="flex w-full items-center gap-2 border-t border-[var(--line-2)] pt-2.5">
      <span className="flex-1 text-[13px] font-bold text-[var(--ink-2)]">Bersedia bertugas?</span>
      <button type="button" disabled={busy} onClick={() => void send("DECLINED")} className={`h-8 rounded-lg border px-3.5 text-[12.5px] font-extrabold disabled:opacity-60 ${off}`}>Tidak</button>
      <button type="button" disabled={busy} onClick={() => void send("ACCEPTED")} className={`h-8 rounded-lg border px-3.5 text-[12.5px] font-extrabold disabled:opacity-60 ${state === "ACCEPTED" ? on : off}`}>{state === "ACCEPTED" ? "Bersedia ✓" : "Bersedia"}</button>
    </div>
  );
}
