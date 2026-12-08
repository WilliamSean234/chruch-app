"use client";

import { useEffect, useMemo, useState } from "react";
import Modal, { Field } from "./Modal";
import { askConfirm } from "@/components/ui/Confirm";
import { showToast } from "@/components/ui/Toast";
import RoomOptions from "@/components/ui/RoomOptions";
import { useDebounced } from "@/components/ui/usePagedList";
import { btnGhost, btnPrimary, callApi, errMsg, inputCls } from "@/components/jadwal/api";
import { LOAN_LIMITS, loanTimeError, tidy } from "@/lib/roomLoanRules";

export type LoanForm = {
  /** Terisi bila mengubah peminjaman yang sudah ada. */
  id?: string;
  roomId: string; date: string; startTime: string; endTime: string;
  borrowerPersonId: string | null; borrowerName: string; groupName: string; purpose: string;
};
type RoomLite = { id: string; name: string; floor: number | null };
type Hit = { id: string; name: string; title: string | null };
type Avail = { available: boolean; roomName: string; conflicts: string[]; inactive: boolean };

const dot = (hhmm: string) => hhmm.replace(":", ".");
const shown = (p: Hit) => (p.title && !p.name.toLowerCase().startsWith(p.title.toLowerCase()) ? `${p.title} ${p.name}` : p.name);

/**
 * Catat atau ubah peminjaman ruangan (Admin Ruangan). Nama peminjam dipilih dari data jemaat (hanya nama, tidak ada data lain yang dibuka)
 * atau diketik bila peminjamnya bukan jemaat. Ketersediaan ruangan dicek langsung; yang bentrok tidak bisa disimpan.
 */
export default function LoanDialog({ rooms, initial, onClose, onSaved }: { rooms: RoomLite[]; initial: LoanForm; onClose: () => void; onSaved: () => void }) {
  const editing = !!initial.id;
  const [f, setF] = useState<LoanForm>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [avail, setAvail] = useState<Avail | null>(null);
  const [suggest, setSuggest] = useState<string[]>([]);
  const [hits, setHits] = useState<Hit[]>([]);
  const [focused, setFocused] = useState(false);
  const set = <K extends keyof LoanForm>(k: K, v: LoanForm[K]) => setF((s) => ({ ...s, [k]: v }));

  const dirty = useMemo(() => JSON.stringify(f) !== JSON.stringify(initial), [f, initial]);
  const timeBad = loanTimeError(f.startTime, f.endTime);
  const missing = tidy(f.borrowerName).length < 2 ? "Isi nama peminjam." : tidy(f.groupName).length < 2 ? "Isi dari kelompok apa." : tidy(f.purpose).length < 2 ? "Isi untuk acara apa." : "";
  const blocked = !!timeBad || !!missing || (avail !== null && (!avail.available || avail.inactive));

  // saran kelompok: komunitas dan kelompok CG yang sudah ada (daftar terbuka untuk semua yang masuk)
  useEffect(() => {
    let live = true;
    void Promise.all(["communities", "cg-groups"].map((k) => callApi("GET", `/api/v1/lookups/${k}`))).then((rs) => {
      if (!live) return;
      setSuggest([...new Set(rs.flatMap((r) => (r.ok ? (r.data.items as { name: string }[]).map((i) => i.name) : [])))].sort((a, b) => a.localeCompare(b, "id")));
    });
    return () => { live = false; };
  }, []);

  // cari nama jemaat: hanya nama (server tidak mengirim data lain ke role ini)
  const q = useDebounced(f.borrowerPersonId ? "" : tidy(f.borrowerName), 250);
  useEffect(() => {
    if (q.length < 2) { setHits([]); return; }
    let live = true;
    void callApi("GET", `/api/v1/persons?limit=6&search=${encodeURIComponent(q)}`).then((r) => { if (live) setHits(r.ok ? r.data.items : []); });
    return () => { live = false; };
  }, [q]);

  // cek ketersediaan langsung; saat mengubah, peminjaman ini sendiri tidak dihitung bentrok
  useEffect(() => {
    if (!f.roomId || timeBad) { setAvail(null); return; }
    let live = true;
    const t = setTimeout(async () => {
      const p = new URLSearchParams({ roomId: f.roomId, date: f.date, start: f.startTime, end: f.endTime });
      if (initial.id) p.set("excludeLoan", initial.id);
      const r = await callApi("GET", `/api/v1/rooms/availability?${p}`);
      if (live) setAvail(r.ok ? r.data : null);
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [f.roomId, f.date, f.startTime, f.endTime, timeBad, initial.id]);

  async function save() {
    setBusy(true); setError("");
    const body = { roomId: f.roomId, date: f.date, startTime: f.startTime, endTime: f.endTime, borrowerPersonId: f.borrowerPersonId, borrowerName: tidy(f.borrowerName), groupName: tidy(f.groupName), purpose: tidy(f.purpose) };
    const r = editing ? await callApi("PUT", `/api/v1/room-loans/${initial.id}`, body) : await callApi("POST", "/api/v1/room-loans", body);
    setBusy(false);
    if (!r.ok) { setError(errMsg(r.data)); return; }
    showToast(editing ? "Peminjaman diperbarui." : "Peminjaman dicatat.");
    onSaved();
  }

  async function cancel() {
    if (!(await askConfirm(`Batalkan peminjaman ini? Ruangan ${rooms.find((r) => r.id === f.roomId)?.name ?? ""} pada jam itu kembali kosong.`, { confirmLabel: "Batalkan peminjaman", danger: true }))) return;
    setBusy(true); setError("");
    const r = await callApi("DELETE", `/api/v1/room-loans/${initial.id}`);
    setBusy(false);
    if (!r.ok) { setError(errMsg(r.data)); return; }
    showToast("Peminjaman dibatalkan.");
    onSaved();
  }

  const showHits = focused && !f.borrowerPersonId && hits.length > 0;
  return (
    <Modal title={editing ? "Ubah peminjaman ruangan" : "Catat peminjaman ruangan"} onClose={onClose} dirty={dirty && !busy}
      footer={<>
        {editing && <button type="button" className={`${btnGhost} mr-auto !border-[#f0c7c7] !text-[#9b1c1c]`} disabled={busy} onClick={() => void cancel()}>Batalkan peminjaman</button>}
        <button type="button" className={btnPrimary} disabled={busy || blocked || (editing && !dirty)} onClick={() => void save()}>{busy ? "Menyimpan…" : editing ? "Simpan perubahan" : "Simpan peminjaman"}</button>
      </>}>
      <div className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Ruangan">
            <select className={inputCls} value={f.roomId} onChange={(e) => set("roomId", e.target.value)}><RoomOptions rooms={rooms} /></select>
          </Field>
          <Field label="Tanggal"><input type="date" className={inputCls} value={f.date} onChange={(e) => e.target.value && set("date", e.target.value)} /></Field>
          <Field label="Mulai"><input type="time" className={inputCls} value={f.startTime} onChange={(e) => set("startTime", e.target.value)} /></Field>
          <Field label="Selesai"><input type="time" className={inputCls} value={f.endTime} onChange={(e) => set("endTime", e.target.value)} /></Field>
        </div>

        <div aria-live="polite">
          {timeBad && <p role="alert" className="m-0 rounded-xl bg-[#FBEFD6] px-3.5 py-2.5 text-sm font-semibold text-[#6F4304]">{timeBad}</p>}
          {!timeBad && avail?.inactive && <p role="alert" className="m-0 rounded-xl bg-[#FBEFD6] px-3.5 py-2.5 text-sm font-semibold text-[#6F4304]">{avail.roomName} sedang dinonaktifkan.</p>}
          {!timeBad && avail && !avail.inactive && avail.available && <p role="status" className="m-0 rounded-xl bg-[#E3F4E8] px-3.5 py-2.5 text-sm font-bold text-[#1B6B34]">{avail.roomName} kosong pada {dot(f.startTime)}–{dot(f.endTime)}.</p>}
          {!timeBad && avail && !avail.inactive && !avail.available && <p role="alert" className="m-0 rounded-xl bg-[#FDE8E8] px-3.5 py-2.5 text-sm font-bold text-[#9B1C1C]">{avail.roomName} bentrok dengan {avail.conflicts.join("; ")}. Pilih ruangan atau jam lain.</p>}
        </div>

        <div className="relative">
          <Field label="Nama peminjam" hint={f.borrowerPersonId ? undefined : "Ketik untuk mencari di data jemaat. Bukan jemaat? Ketik saja namanya."}>
            <input className={inputCls} value={f.borrowerName} maxLength={LOAN_LIMITS.name} autoComplete="off" placeholder="Mis. Budi Santoso"
              onFocus={() => setFocused(true)} onBlur={() => setTimeout(() => setFocused(false), 150)}
              onChange={(e) => setF((s) => ({ ...s, borrowerName: e.target.value, borrowerPersonId: null }))} />
          </Field>
          {f.borrowerPersonId && (
            <p className="mt-1.5 flex items-center gap-2 text-xs font-bold text-[#1B6B34]">
              <span className="rounded-full bg-[#E3F4E8] px-2.5 py-0.5">Dari data jemaat</span>
              <button type="button" className="font-semibold text-[var(--ink-2)] underline" onClick={() => set("borrowerPersonId", null)}>Lepas, pakai nama ketikan</button>
            </p>
          )}
          {showHits && (
            <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-xl border border-[var(--line)] bg-white shadow-lg" role="listbox" aria-label="Hasil pencarian jemaat">
              {hits.map((p) => (
                <li key={p.id}>
                  <button type="button" role="option" aria-selected="false" className="block w-full px-3.5 py-2.5 text-left text-sm font-semibold hover:bg-[var(--bg)]"
                    onMouseDown={(e) => e.preventDefault()} onClick={() => { setF((s) => ({ ...s, borrowerName: shown(p), borrowerPersonId: p.id })); setHits([]); }}>{shown(p)}</button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <Field label="Dari kelompok apa" hint="Pilih dari saran atau ketik sendiri.">
          <input className={inputCls} value={f.groupName} maxLength={LOAN_LIMITS.group} list="loan-groups" placeholder="Mis. Pemuda" onChange={(e) => set("groupName", e.target.value)} />
          <datalist id="loan-groups">{suggest.map((n) => <option key={n} value={n} />)}</datalist>
        </Field>
        <Field label="Untuk acara apa">
          <input className={inputCls} value={f.purpose} maxLength={LOAN_LIMITS.purpose} placeholder="Mis. Rapat panitia Natal" onChange={(e) => set("purpose", e.target.value)} />
        </Field>

        {missing && dirty && <p className="m-0 text-xs font-semibold text-[var(--ink-2)]">{missing}</p>}
        {error && <p role="alert" className="m-0 rounded-xl border border-[#f0c7c7] bg-[#fdf1f1] px-3.5 py-2.5 text-sm font-semibold text-[#9b1c1c]">{error}</p>}
      </div>
    </Modal>
  );
}
