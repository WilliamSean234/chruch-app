"use client";

import { useMemo, useState } from "react";
import Modal from "@/components/master/Modal";
import { btnGhost, btnPrimary, callApi, errMsg } from "@/components/jadwal/api";
import { showToast } from "@/components/ui/Toast";
import { dayShort, hm, MONTHS, ymd } from "@/lib/ui";

export type DraftItem = { id: string; number: string; title: string; startsAt: string; seatsTotal: number; seatsFilled: number };

/** Tombol di toolbar kalender, di samping pemilih bulan: terbitkan acara draf bulan yang tampil. Tidak tampil bila tidak ada draf. */
export function PublishMonthButton({ drafts, monthLabel, onOpen }: { drafts: DraftItem[]; monthLabel: string; onOpen: () => void }) {
  if (drafts.length === 0) return null;
  return (
    <button type="button" onClick={onOpen} title={`${drafts.length} acara ${monthLabel} masih draf dan belum terlihat oleh pelayan`}
      className="flex h-11 items-center gap-2 rounded-xl bg-[var(--primary)] px-4 text-[13px] font-bold text-white hover:brightness-110">
      Terbitkan <span className="grid min-w-5 place-items-center rounded-full bg-white/25 px-1.5 text-xs font-extrabold">{drafts.length}</span>
    </button>
  );
}

/** Pilih acara draf satu bulan lalu terbitkan sekaligus. Bawaannya semua terpilih; jenis acara bisa dipilih atau dilepas dengan satu klik. */
export default function PublishMonthDialog({ drafts, month0, year, onClose, onDone }: { drafts: DraftItem[]; month0: number; year: number; onClose: () => void; onDone: () => void }) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set(drafts.map((d) => d.id)));
  const [busy, setBusy] = useState(false);
  const [withStaff, setWithStaff] = useState(false);
  const [error, setError] = useState("");
  const [failed, setFailed] = useState<{ id: string; title: string; message: string }[]>([]);

  const types = useMemo(() => {
    const m = new Map<string, DraftItem[]>();
    for (const d of drafts) m.set(d.title, [...(m.get(d.title) ?? []), d]);
    return [...m.entries()].map(([title, items]) => ({ title, items }));
  }, [drafts]);
  const days = useMemo(() => {
    const m = new Map<string, DraftItem[]>();
    for (const d of drafts) { const k = ymd(d.startsAt); m.set(k, [...(m.get(k) ?? []), d]); }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [drafts]);

  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleType = (items: DraftItem[]) => setPicked((s) => {
    const n = new Set(s);
    const all = items.every((i) => n.has(i.id));
    for (const i of items) { if (all) n.delete(i.id); else n.add(i.id); }
    return n;
  });
  const chosen = drafts.filter((d) => picked.has(d.id));
  const incomplete = chosen.filter((d) => d.seatsFilled < d.seatsTotal).length;

  async function publish() {
    setBusy(true); setError(""); setFailed([]);
    const r = await callApi("POST", "/api/v1/events/publish-bulk", { ids: chosen.map((d) => d.id), staffTki: withStaff });
    setBusy(false);
    if (!r.ok) return setError(errMsg(r.data));
    const bad = (r.data.failed ?? []) as { id: string; title: string; message: string }[];
    if (r.data.published > 0) showToast(`${r.data.published} acara diterbitkan${r.data.staffPublished ? " bersama petugas TKI" : ""}${bad.length ? `, ${bad.length} perlu dicek` : ""}.`);
    if (bad.length) { setFailed(bad); setPicked(new Set()); onDone(); return; }
    onDone(); onClose();
  }

  return (
    <Modal wide title={`Terbitkan jadwal ${MONTHS[month0]} ${year}`} onClose={onClose}
      footer={
        <>
          <span className="mr-auto text-[13px] font-bold text-[var(--ink-2)]">{chosen.length} dari {drafts.length} dipilih</span>
          <button type="button" className={btnGhost} onClick={onClose} disabled={busy}>{failed.length ? "Tutup" : "Batal"}</button>
          <button type="button" className={btnPrimary} disabled={busy || chosen.length === 0} onClick={publish}>{busy ? "Menerbitkan…" : `Terbitkan ${chosen.length} acara`}</button>
        </>
      }>
      <div className="flex flex-col gap-4">
        <p className="m-0 text-sm font-medium leading-relaxed text-[var(--ink-2)]">
          Pilih acara draf yang mau diterbitkan. Setelah terbit, jadwalnya terlihat oleh semua pelayan. Pemberitahuan ke pelayan dikirim terpisah lewat <b>Beri tahu pelayan</b> di tiap acara.
        </p>
        <label className="flex cursor-pointer items-center gap-2.5 text-sm font-bold">
          <input type="checkbox" className="size-[18px] flex-none accent-[var(--primary)]" checked={withStaff} onChange={(e) => setWithStaff(e.target.checked)} />
          Terbitkan juga petugas TKI
        </label>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-extrabold uppercase tracking-[0.07em] text-[var(--gold-ink)]">Jenis acara</span>
            <span className="flex gap-1">
              <button type="button" className="rounded-lg px-2 py-1 text-xs font-bold text-[var(--primary-ink)] hover:bg-[var(--primary-soft)]" onClick={() => setPicked(new Set(drafts.map((d) => d.id)))}>Pilih semua</button>
              <button type="button" className="rounded-lg px-2 py-1 text-xs font-bold text-[var(--primary-ink)] hover:bg-[var(--primary-soft)]" onClick={() => setPicked(new Set())}>Kosongkan</button>
            </span>
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Pilih per jenis acara">
            {types.map((t) => {
              const n = t.items.filter((i) => picked.has(i.id)).length;
              const state = n === t.items.length ? "all" : n === 0 ? "none" : "some";
              return (
                <button key={t.title} type="button" aria-pressed={state === "all"} onClick={() => toggleType(t.items)}
                  className={`h-10 rounded-full border px-4 text-[13px] font-bold ${state === "all" ? "border-[var(--primary)] bg-[var(--primary)] text-white" : state === "some" ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-ink)]" : "border-[#D0D3E8] bg-white text-[var(--ink-2)] hover:bg-[#f3f4f9]"}`}>
                  {t.title} <span className="opacity-80">· {n}/{t.items.length}</span>
                </button>
              );
            })}
          </div>
        </div>

        <ul className="m-0 flex max-h-[46vh] list-none flex-col gap-3 overflow-y-auto p-0 pr-1">
          {days.map(([day, items]) => (
            <li key={day} className="flex flex-col gap-1.5">
              <span className="text-[12.5px] font-extrabold text-[var(--ink-2)]">{dayShort(items[0]!.startsAt)}</span>
              {items.map((d) => {
                const empty = d.seatsTotal - d.seatsFilled;
                return (
                  <label key={d.id} className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 ${picked.has(d.id) ? "border-[var(--primary)] bg-[var(--primary-soft)]" : "border-[var(--line)] bg-white"}`}>
                    <input type="checkbox" className="size-[18px] flex-none accent-[var(--primary)]" checked={picked.has(d.id)} onChange={() => toggle(d.id)} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold">{d.title}</span>
                      <span className="block text-xs font-medium text-[var(--ink-2)]">{hm(d.startsAt)} · {d.number}</span>
                    </span>
                    <span className={`flex-none whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold ${empty === 0 && d.seatsTotal > 0 ? "bg-[#E3F3E7] text-[#1B6B34]" : "bg-[#FFF1D6] text-[#7A5200]"}`}>
                      {d.seatsTotal === 0 ? "belum ada kursi" : empty === 0 ? "lengkap" : `${d.seatsFilled}/${d.seatsTotal} terisi`}
                    </span>
                  </label>
                );
              })}
            </li>
          ))}
        </ul>

        {incomplete > 0 && <p className="m-0 rounded-xl bg-[#FFF8E6] px-3.5 py-2.5 text-[13px] font-semibold text-[#7A5200]">{incomplete} acara yang dipilih masih punya kursi kosong. Tetap bisa diterbitkan, kursinya diisi menyusul.</p>}
        {error && <p role="alert" className="m-0 rounded-xl border border-[#F2C9C9] bg-[#FFF5F5] px-4 py-3 text-sm font-semibold text-[#9B1C1C]">{error}</p>}
        {failed.length > 0 && (
          <div role="alert" className="rounded-xl border border-[#F2C9C9] bg-[#FFF5F5] px-4 py-3">
            <p className="m-0 text-sm font-extrabold text-[#9B1C1C]">{failed.length} acara perlu dicek</p>
            <ul className="mt-1 list-disc pl-5 text-[13px] font-semibold text-[#9B1C1C]">{failed.map((f) => <li key={f.id}>{f.title}: {f.message}</li>)}</ul>
          </div>
        )}
      </div>
    </Modal>
  );
}
