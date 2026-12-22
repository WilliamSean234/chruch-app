"use client";

import { useEffect, useState } from "react";
import Modal, { confirmDiscard } from "@/components/master/Modal";
import { draftBody, draftFromPerson, draftProblem, draftSig, fetchLookups, PersonFields, type Dup, type Lookups, type PersonDraft } from "@/components/master/PersonForm";
import { btnGhost, btnPrimary, callApi, errMsg } from "@/components/jadwal/api";
import { splitName } from "@/lib/names";

export type RequestSlot = { date: string; label: string; ministryId?: string | null; ministry?: string; slotNo?: number; service?: 1 | 2 | null };
export type SubmittedRequest = { id: string; requestedBy: string; requestedAt: string };

const SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const dayText = (iso: string) => { const [, m, d] = iso.split("-").map(Number); return `${d} ${SHORT[m! - 1]}`; };

/**
 * Penjadwal mendaftarkan nama dari file jadwal yang belum ada di data jemaat. Isiannya sama dengan Orang & pelayanan, tetapi tidak langsung
 * masuk ke data jemaat: dikirim sebagai pengajuan untuk diperiksa Admin Jemaat atau Superadmin.
 */
export default function NewPersonRequestDialog({ rawName, source, slots, ministryIds, onClose, onDone }: {
  rawName: string; source: string; slots: RequestSlot[]; ministryIds: string[]; onClose: () => void; onDone: (r: SubmittedRequest, existing: boolean) => void;
}) {
  const [lookups, setLookups] = useState<Lookups | null>(null);
  const [draft, setDraft] = useState<PersonDraft | null>(null);
  const [initialSig, setInitialSig] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dups, setDups] = useState<Dup[]>([]);
  const [loadFail, setLoadFail] = useState(false);

  const minKey = [...new Set(ministryIds)].sort().join(",");
  useEffect(() => {
    let live = true;
    void fetchLookups().then((l) => {
      if (!live) return;
      if (!l) { setLoadFail(true); return; }
      // gelar dipisah dari nama asli: "Ev. Andreias" → gelar Ev., nama Andreias; sapaan akrab ("Ko Yosi") masuk nama panggilan
      const sp = splitName(rawName);
      const d = { ...draftFromPerson(null, l), name: sp.name, title: sp.title, nickname: sp.nickname, mins: (minKey ? minKey.split(",") : []).filter((id) => l.teams.some((t) => t.ministries.some((m) => m.id === id))).sort() };
      setLookups(l); setDraft(d); setInitialSig(draftSig(d));
    });
    return () => { live = false; };
  }, [rawName, minKey]);

  const dirty = !!draft && draftSig(draft) !== initialSig;
  const cancel = async () => { if (await confirmDiscard(dirty)) onClose(); };

  async function send(confirmDuplicate = false) {
    if (!draft) return;
    const problem = draftProblem(draft);
    if (problem) return setError(problem);
    setBusy(true); setError(""); setDups([]);
    const r = await callApi("POST", "/api/v1/person-requests", { rawName, source, slots: slots.slice(0, 80), data: draftBody(draft, false, confirmDuplicate) });
    setBusy(false);
    if (r.ok) { onDone({ id: r.data.request.id, requestedBy: r.data.request.requestedBy, requestedAt: r.data.request.requestedAt }, !!r.data.existing); return; }
    if (r.data?.error?.code === "DUPLICATE_PERSON") setDups(r.data.error.details?.matches ?? []);
    setError(errMsg(r.data));
  }

  const dates = [...new Set(slots.map((s) => s.date))].slice(0, 4).map(dayText).join(", ");
  return (
    <Modal wide title={`Daftarkan orang baru: ${rawName}`} onClose={onClose} dirty={dirty} footer={
      <>
        <button type="button" className={btnGhost} onClick={() => void cancel()}>Batal</button>
        <button type="button" className={btnPrimary} disabled={busy || !draft} onClick={() => send()}>{busy ? "Mengirim…" : "Ajukan ke Admin Jemaat"}</button>
      </>
    }>
      <div className="flex flex-col gap-5">
        <p className="m-0 rounded-xl bg-[#F1F2FD] px-4 py-3 text-[13.5px] font-semibold leading-relaxed text-[var(--primary-ink)]">
          Data ini <b>belum masuk</b> ke data jemaat: Admin Jemaat atau Superadmin memeriksanya dulu, lalu menyetujui atau menolak, dan Anda diberi tahu hasilnya.
          Nama ini tetap tampil di pratinjau jadwal dengan catatan <b>belum masuk database</b>.
          Setelah disetujui, kursinya <b>terisi otomatis</b>, jadi Anda tidak perlu mengerjakan ulang. Bila ditolak, kursinya tetap kosong.
          {slots.length > 0 && <> Nama ini ada di {slots.length} kursi, mis. {dates}.</>}
        </p>
        {loadFail && <p role="alert" className="m-0 rounded-xl border border-[#F2C9C9] bg-[#FFF5F5] px-4 py-3 text-sm font-semibold text-[#9B1C1C]">Daftar pilihan gagal dimuat. Tutup dialog ini dan coba lagi.</p>}
        {!draft && !loadFail && <p className="m-0 text-sm font-semibold text-[var(--ink-2)]">Memuat…</p>}
        {draft && lookups && <PersonFields draft={draft} onChange={(patch) => setDraft((d) => (d ? { ...d, ...patch } : d))} lookups={lookups} scope={null} isEdit={false} autoFocusName />}
        {error && <p className="m-0 rounded-xl border border-[#F2C9C9] bg-[#FFF5F5] px-4 py-3 text-sm font-semibold text-[#9B1C1C]" role="alert">{error}</p>}
        {dups.length > 0 && (
          <div className="flex flex-col gap-1.5">
            {dups.map((m) => (
              <div key={m.id} className="rounded-lg border border-[var(--line)] px-3 py-2 text-sm"><b>{m.name}</b> <span className="text-xs text-[var(--ink-2)]">· {m.position}{m.birthDate ? ` · lahir ${m.birthDate}` : ""}</span></div>
            ))}
            <p className="m-0 text-[13px] font-semibold text-[var(--ink-2)]">Bila itu orang yang sama, tutup dialog ini dan pilih namanya dari daftar.</p>
            <button type="button" disabled={busy} onClick={() => send(true)} className="h-10 rounded-xl border border-[#EAD9AE] bg-[#FFFBF0] text-sm font-bold text-[#6F4304] hover:bg-[#FFF5DC]">Bukan orang yang sama, tetap ajukan</button>
          </div>
        )}
      </div>
    </Modal>
  );
}
