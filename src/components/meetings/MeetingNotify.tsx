"use client";

import { useEffect, useState } from "react";
import Modal from "@/components/master/Modal";
import { askConfirm } from "@/components/ui/Confirm";
import { showToast } from "@/components/ui/Toast";
import { Fold } from "@/components/jadwal/NotifyStaff";
import { btnPrimary, callApi, errMsg } from "@/components/jadwal/api";

type Status = "PUSH" | "EMAIL" | "NONE" | "NOACCOUNT";
type Info = { groupName: string; cancelled: boolean; ended: boolean; people: number; reachable: number; members: { name: string; status: Status }[] | null; draft: string; lastSentAt: string | null };

const fmt = (iso: string) => new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
const note = (s: Status) => (s === "EMAIL" ? "lewat email" : s === "NONE" ? "belum mengaktifkan notifikasi" : s === "NOACCOUNT" ? "belum punya akun" : "");

function Row({ m }: { m: { name: string; status: Status } }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 text-sm">
      <span className="font-bold">{m.name}</span>
      {note(m.status) && <span className="text-xs font-semibold text-[var(--ink-2)]">· {note(m.status)}</span>}
    </li>
  );
}

/** Dialog "Beri tahu peserta" di rapat yang sudah terbit: kabar rapat ke peserta kelompok yang punya akun, dengan status notifikasi tiap orang. */
export default function MeetingNotify({ meetingId, onClose }: { meetingId: string; onClose: () => void }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [draftOpen, setDraftOpen] = useState(false);
  const [edited, setEdited] = useState<string | null>(null);

  useEffect(() => {
    void callApi("GET", `/api/v1/meetings/${meetingId}/notify`).then((r) => (r.ok ? setInfo(r.data) : setError(errMsg(r.data))));
  }, [meetingId]);

  const active = info?.members?.filter((m) => m.status === "PUSH" || m.status === "EMAIL") ?? [];
  const inactive = info?.members?.filter((m) => m.status === "NONE" || m.status === "NOACCOUNT") ?? [];
  const draft = edited ?? info?.draft ?? "";
  async function copyDraft() {
    try {
      await navigator.clipboard.writeText(draft);
    } catch {
      const ta = document.createElement("textarea"); // cadangan untuk browser yang menolak clipboard
      ta.value = draft; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      if (!ok) return void showToast("Tidak bisa menyalin otomatis. Tekan lama pada teks draf lalu pilih Salin.", "error");
    }
    showToast("Draf disalin. Tempel di grup WhatsApp.");
  }
  const blocked = !info || info.cancelled || info.ended || info.people === 0;

  const send = async () => {
    if (!info || blocked) return;
    if (info.lastSentAt && !(await askConfirm(`Kirim lagi? Kabar rapat ini terakhir dikirim ${fmt(info.lastSentAt)}. Peserta akan menerima pesan sekali lagi.`, { confirmLabel: "Kirim lagi" }))) return;
    if (!(await askConfirm(`Kirim ke ${info.people} peserta? Mereka diberi tahu hari dan jam rapat ${info.groupName}.`, { confirmLabel: "Kirim" }))) return;
    setBusy(true);
    const r = await callApi("POST", `/api/v1/meetings/${meetingId}/notify`, {});
    setBusy(false);
    if (!r.ok) return void showToast(errMsg(r.data), "error");
    const d = r.data as { people: number; sent: number; duplicate: number; failed: number };
    if (d.sent === 0 && d.duplicate > 0) return void showToast("Baru saja dikirim. Coba lagi beberapa menit lagi.");
    const rest = d.people - d.sent;
    showToast(`Terkirim ke ${d.sent} dari ${d.people} peserta.${rest > 0 ? ` ${rest} orang belum terjangkau (tanpa akun atau notifikasi belum aktif).` : ""}${d.failed ? ` ${d.failed} gagal terkirim.` : ""}`, d.sent > 0 ? "success" : "error");
    onClose();
  };

  return (
    <Modal title="Beri tahu peserta" onClose={onClose}
      footer={<>
        <button type="button" className="h-11 rounded-xl border border-[#D0D3E8] bg-white px-4 text-sm font-bold text-[var(--primary-ink)]" onClick={onClose}>Tutup</button>
        <button type="button" className={btnPrimary} disabled={busy || blocked} onClick={send}>{busy ? "Mengirim…" : "Kirim"}</button>
      </>}>
      {error ? <p className="text-sm font-semibold text-[var(--ink-2)]">{error}</p> : !info ? <p className="text-sm font-semibold text-[var(--ink-2)]">Memuat…</p> : (
        <div className="flex flex-col gap-4">
          <p className="text-sm font-medium leading-relaxed text-[var(--ink-2)]">Peserta menerima satu notifikasi berisi hari dan jam rapat <b>{info.groupName}</b>. Judul dan isi rapat tidak ikut.</p>
          {info.cancelled && <p role="status" className="rounded-xl bg-[#FFFBF0] px-3.5 py-2.5 text-sm font-semibold text-[#6F4304]">Rapat ini sudah dibatalkan.</p>}
          {info.ended && !info.cancelled && <p role="status" className="rounded-xl bg-[#FFFBF0] px-3.5 py-2.5 text-sm font-semibold text-[#6F4304]">Rapat ini sudah selesai.</p>}
          {info.lastSentAt && <p className="text-xs font-semibold text-[var(--ink-2)]">Terakhir dikirim: {fmt(info.lastSentAt)}</p>}
          <div className="flex items-start gap-3 rounded-xl border border-[var(--primary)] bg-[var(--primary-soft)] p-3">
            <span aria-hidden="true" className="mt-1 size-[18px] flex-none rounded-full border-[5px] border-[var(--primary)] bg-white" />
            <span className="flex flex-col">
              <span className="text-sm font-bold">Semua peserta</span>
              <span className="text-xs font-medium leading-snug text-[var(--ink-2)]">Anggota kelompok yang diundang ke rapat ini.</span>
              <span className="mt-0.5 text-xs font-bold text-[var(--ink-2)]">{info.people === 0 ? "Belum ada peserta lain" : `${info.people} orang · ${info.reachable} sudah mengaktifkan notifikasi`}</span>
            </span>
          </div>
          {info.members && info.people > 0 && (
            <Fold title="Status notifikasi peserta" badge={`${active.length} dari ${info.people} aktif`} open={listOpen} onToggle={() => setListOpen((v) => !v)}>
              {active.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <span className="w-fit rounded-full px-2.5 py-0.5 text-xs font-extrabold" style={{ background: "#E3F4E8", color: "#1B6B34" }}>Sudah mengaktifkan ({active.length})</span>
                  <ul className="m-0 flex list-none flex-col gap-1 p-0">{active.map((m, i) => <Row key={`a${i}`} m={m} />)}</ul>
                </div>
              )}
              {inactive.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <span className="w-fit rounded-full px-2.5 py-0.5 text-xs font-extrabold" style={{ background: "#FBEFD6", color: "#6F4304" }}>Belum bisa dijangkau ({inactive.length})</span>
                  <ul className="m-0 flex list-none flex-col gap-1 p-0">{inactive.map((m, i) => <Row key={`i${i}`} m={m} />)}</ul>
                  <p className="m-0 text-xs font-medium leading-snug text-[var(--ink-2)]">Mereka tidak menerima notifikasi dari aplikasi.</p>
                </div>
              )}
            </Fold>
          )}
          {info.people > 0 && (
            <Fold title="Draf pengumuman WhatsApp" badge={edited !== null ? "diubah" : undefined} open={draftOpen} onToggle={() => setDraftOpen((v) => !v)}>
              <p className="m-0 text-xs font-medium leading-snug text-[var(--ink-2)]">Teks bisa diubah dulu; cetak tebal mengikuti format WhatsApp. Draf memuat topik dan tautan rapat, jadi tempel hanya di grup peserta.</p>
              <textarea value={draft} onChange={(e) => setEdited(e.target.value)} rows={9} spellCheck={false} aria-label="Draf pengumuman"
                className="w-full resize-y rounded-xl border border-[var(--line)] bg-white p-3 font-mono text-[13px] leading-relaxed" />
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btnPrimary} onClick={() => void copyDraft()}>Salin draf</button>
                {edited !== null && <button type="button" className="h-11 rounded-xl border border-[#D0D3E8] bg-white px-4 text-sm font-bold text-[var(--primary-ink)]" onClick={() => setEdited(null)}>Kembalikan draf awal</button>}
              </div>
            </Fold>
          )}
        </div>
      )}
    </Modal>
  );
}
