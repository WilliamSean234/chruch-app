"use client";

import { useEffect, useState } from "react";
import Modal from "@/components/master/Modal";
import { askConfirm } from "@/components/ui/Confirm";
import { showToast } from "@/components/ui/Toast";
import { type StaffAudience } from "@/lib/notifyAudience";
import { pairTitle } from "@/lib/announcement";
import { btnPrimary, callApi, errMsg } from "./api";

type Status = "PUSH" | "EMAIL" | "NONE" | "NOACCOUNT";
type Member = { name: string; positions: string[]; status: Status };
type Info = { status: string; ended: boolean; services: { title: string; status: string }[]; audiences: { audience: StaffAudience; label: string; hint: string; people: number; reachable: number; members: Member[]; draft: string }[]; lastSentAt: string | null };

/** Bagian yang bisa dilipat di dalam dialog. */
export function Fold({ title, badge, open, onToggle, children }: { title: string; badge?: string; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <div className="overflow-hidden rounded-xl border border-[var(--line)]">
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-12 w-full items-center gap-2 bg-[#F7F8FC] px-3.5 py-2.5 text-left">
        <span className="flex-1 text-sm font-bold">{title}</span>
        {badge && <span className="text-xs font-bold text-[var(--ink-2)]">{badge}</span>}
        <span aria-hidden="true" className={`text-[11px] text-[var(--ink-2)] transition-transform ${open ? "rotate-180" : ""}`}>▾</span>
      </button>
      {open && <div className="flex flex-col gap-3 border-t border-[var(--line)] p-3.5">{children}</div>}
    </div>
  );
}

function MemberRow({ m }: { m: Member }) {
  const note = m.status === "EMAIL" ? "lewat email" : m.status === "NONE" ? "belum mengaktifkan notifikasi" : m.status === "NOACCOUNT" ? "belum punya akun" : "";
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 text-sm">
      <span className="font-bold">{m.name}</span>
      <span className="text-xs font-medium text-[var(--ink-2)]">{m.positions.join(", ")}</span>
      {note && <span className="text-xs font-semibold text-[var(--ink-2)]">· {note}</span>}
    </li>
  );
}

const fmt = (iso: string) => new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));

/** Dialog "Beri tahu pelayan": pilih kelompok penerima, lalu kirim notifikasi jadwal ke HP mereka. */
export default function NotifyStaff({ eventId, title, onClose }: { eventId: string; title: string; onClose: () => void }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState<StaffAudience>("ALL");
  const [busy, setBusy] = useState(false);
  const [listOpen, setListOpen] = useState(false); // daftar status notifikasi: tertutup dulu
  const [draftOpen, setDraftOpen] = useState(true);
  const [edited, setEdited] = useState<Partial<Record<StaffAudience, string>>>({}); // draf yang sudah diubah, per kelompok penerima

  useEffect(() => {
    void callApi("GET", `/api/v1/events/${eventId}/notify`).then((r) => (r.ok ? setInfo(r.data) : setError(errMsg(r.data))));
  }, [eventId]);

  const count = (a: StaffAudience) => info?.audiences.find((x) => x.audience === a);
  const chosen = count(pick);
  const paired = (info?.services.length ?? 0) > 1;
  const names = info ? pairTitle(info.services.map((s) => s.title)) : title; // "Ibadah Minggu I & II" bila berpasangan
  const pairDraft = info?.services.find((s) => s.status !== "PUBLISHED"); // pasangan yang belum terbit tidak ikut dikirimi pesan
  const draft = edited[pick] ?? chosen?.draft ?? "";
  const active = chosen?.members.filter((m) => m.status === "PUSH" || m.status === "EMAIL") ?? [];
  const inactive = chosen?.members.filter((m) => m.status === "NONE" || m.status === "NOACCOUNT") ?? [];

  async function copyDraft() {
    try {
      await navigator.clipboard.writeText(draft);
    } catch {
      const ta = document.createElement("textarea"); // cadangan untuk browser yang menolak clipboard
      ta.value = draft; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      if (!ok) { showToast("Tidak bisa menyalin otomatis. Tekan lama pada teks draf lalu pilih Salin.", "error"); return; }
    }
    showToast("Draf disalin. Tempel di grup WhatsApp pelayan.");
  }

  const send = async () => {
    if (!chosen || chosen.people === 0) return;
    const label = chosen.label.toLowerCase();
    if (info?.lastSentAt && !(await askConfirm(`Kirim lagi? Pemberitahuan untuk acara ini terakhir dikirim ${fmt(info.lastSentAt)}. Pelayan akan menerima pesan sekali lagi.`, { confirmLabel: "Kirim lagi" }))) return;
    if (!(await askConfirm(`Kirim ke ${label}? ${chosen.people} orang akan diberi tahu jadwal dan posisinya di ${names}.`, { confirmLabel: "Kirim" }))) return;
    setBusy(true);
    const r = await callApi("POST", `/api/v1/events/${eventId}/notify`, { audience: pick });
    setBusy(false);
    if (!r.ok) { showToast(errMsg(r.data), "error"); return; }
    const d = r.data as { total: number; sent: number; noAccount: number; noDevice: number; off: number; failed: number };
    const skipped = d.noAccount + d.noDevice + d.off;
    showToast(`Terkirim ke ${d.sent} dari ${d.total} orang.${skipped ? ` ${skipped} orang belum bisa dijangkau (belum punya akun, belum mengaktifkan notifikasi, atau mematikan pesan ini).` : ""}${d.failed ? ` ${d.failed} gagal terkirim.` : ""}`, d.sent > 0 ? "success" : "error");
    onClose();
  };

  return (
    <Modal title="Beri tahu pelayan" onClose={onClose}
      footer={<>
        <button type="button" className="h-11 rounded-xl border border-[#D0D3E8] bg-white px-4 text-sm font-bold text-[var(--primary-ink)]" onClick={onClose}>Tutup</button>
        <button type="button" className={btnPrimary} disabled={busy || !info || info.status !== "PUBLISHED" || info.ended || !chosen || chosen.people === 0} onClick={send}>{busy ? "Mengirim…" : "Kirim"}</button>
      </>}>
      {error ? <p className="text-sm font-semibold text-[var(--ink-2)]">{error}</p> : !info ? <p className="text-sm font-semibold text-[var(--ink-2)]">Memuat…</p> : (
        <div className="flex flex-col gap-4">
          <p className="text-sm font-medium leading-relaxed text-[var(--ink-2)]">Pelayan yang dipilih menerima satu notifikasi berisi jadwal dan posisinya di <b>{names}</b>.</p>
          {paired && <p className="m-0 rounded-xl bg-[var(--primary-soft)] px-3.5 py-2.5 text-sm font-semibold leading-relaxed text-[var(--primary-ink)]">Ibadah Minggu I dan II berkaitan, jadi keduanya dimuat bersama: satu pesan per orang yang berisi posisinya di kedua ibadah, dan satu draf pengumuman.{pairDraft ? ` ${pairDraft.title} belum terbit: pesan hanya memuat ibadah yang sudah terbit, sedangkan draf pengumuman tetap memuat keduanya.` : ""}</p>}
          {info.status !== "PUBLISHED" && <p role="status" className="rounded-xl bg-[#FFFBF0] px-3.5 py-2.5 text-sm font-semibold text-[#6F4304]">Acara ini belum terbit. Terbitkan jadwalnya dulu.</p>}
          {info.ended && <p role="status" className="rounded-xl bg-[#FFFBF0] px-3.5 py-2.5 text-sm font-semibold text-[#6F4304]">Acara ini sudah selesai.</p>}
          {info.lastSentAt && <p className="text-xs font-semibold text-[var(--ink-2)]">Terakhir dikirim: {fmt(info.lastSentAt)}</p>}
          <fieldset className="flex flex-col gap-2 border-0 p-0">
            <legend className="sr-only">Penerima</legend>
            {info.audiences.map((c) => {
              const a = { value: c.audience, label: c.label, hint: c.hint };
              const none = !c || c.people === 0;
              return (
                <label key={a.value} className={`flex items-start gap-3 rounded-xl border p-3 ${pick === a.value ? "border-[var(--primary)] bg-[var(--primary-soft)]" : "border-[var(--line)] bg-white"} ${none ? "opacity-60" : ""}`}>
                  <input type="radio" name="staff-audience" className="mt-1 size-[18px] flex-none accent-[var(--primary)]" checked={pick === a.value} disabled={none} onChange={() => setPick(a.value)} />
                  <span className="flex flex-col">
                    <span className="text-sm font-bold">{a.label}</span>
                    <span className="text-xs font-medium leading-snug text-[var(--ink-2)]">{a.hint}</span>
                    <span className="mt-0.5 text-xs font-bold text-[var(--ink-2)]">{none ? "Belum ada yang terjadwal" : `${c!.people} orang · ${c!.reachable} sudah mengaktifkan notifikasi`}</span>
                  </span>
                </label>
              );
            })}
          </fieldset>

          {chosen && chosen.people > 0 && (
            <>
              <Fold title="Status notifikasi pelayan" badge={`${active.length} dari ${chosen.people} aktif`} open={listOpen} onToggle={() => setListOpen((v) => !v)}>
                {active.length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    <span className="w-fit rounded-full px-2.5 py-0.5 text-xs font-extrabold" style={{ background: "#E3F4E8", color: "#1B6B34" }}>Sudah mengaktifkan ({active.length})</span>
                    <ul className="m-0 flex list-none flex-col gap-1 p-0">{active.map((m, i) => <MemberRow key={`a${i}`} m={m} />)}</ul>
                  </div>
                )}
                {inactive.length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    <span className="w-fit rounded-full px-2.5 py-0.5 text-xs font-extrabold" style={{ background: "#FBEFD6", color: "#6F4304" }}>Belum bisa dijangkau ({inactive.length})</span>
                    <ul className="m-0 flex list-none flex-col gap-1 p-0">{inactive.map((m, i) => <MemberRow key={`i${i}`} m={m} />)}</ul>
                    <p className="m-0 text-xs font-medium leading-snug text-[var(--ink-2)]">Mereka tidak menerima notifikasi dari aplikasi. Umumkan lewat grup WhatsApp memakai draf di bawah.</p>
                  </div>
                )}
              </Fold>

              <Fold title="Draf pengumuman WhatsApp" badge={edited[pick] !== undefined ? "diubah" : undefined} open={draftOpen} onToggle={() => setDraftOpen((v) => !v)}>
                <p className="m-0 text-xs font-medium leading-snug text-[var(--ink-2)]">Untuk grup pelayan. Teks bisa diubah dulu; cetak tebal dan miring mengikuti format WhatsApp. Draf mengikuti penerima yang dipilih di atas.</p>
                <textarea value={draft} onChange={(e) => setEdited((c) => ({ ...c, [pick]: e.target.value }))} rows={14} spellCheck={false} aria-label="Draf pengumuman"
                  className="w-full resize-y rounded-xl border border-[var(--line)] bg-white p-3 font-mono text-[13px] leading-relaxed" />
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={btnPrimary} onClick={() => void copyDraft()}>Salin draf</button>
                  {edited[pick] !== undefined && (
                    <button type="button" className="h-11 rounded-xl border border-[#D0D3E8] bg-white px-4 text-sm font-bold text-[var(--primary-ink)]" onClick={() => setEdited((c) => { const n = { ...c }; delete n[pick]; return n; })}>Kembalikan draf awal</button>
                  )}
                </div>
              </Fold>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
