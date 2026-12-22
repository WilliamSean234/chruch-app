"use client";

import { useCallback, useEffect, useState } from "react";
import Modal, { confirmDiscard } from "./Modal";
import { draftBody, draftFromPerson, draftProblem, draftSig, fetchLookups, PersonFields, type Dup, type Lookups, type PersonDraft } from "./PersonForm";
import { btnGhost, btnPrimary, callApi, errMsg } from "@/components/jadwal/api";
import { askConfirm } from "@/components/ui/Confirm";
import { showToast } from "@/components/ui/Toast";
import Pager from "@/components/ui/Pager";
import { useClientPaging } from "@/components/ui/usePagedList";
import type { PersonRequestDto } from "@/lib/personRequests";

type Status = "PENDING" | "APPROVED" | "REJECTED";
const TABS: { key: Status; label: string }[] = [{ key: "PENDING", label: "Menunggu" }, { key: "APPROVED", label: "Disetujui" }, { key: "REJECTED", label: "Ditolak" }];
const when = (iso: string) => new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
const SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const dayText = (iso: string) => { const [, m, d] = iso.split("-").map(Number); return `${d} ${SHORT[m! - 1]}`; };
const NONE: PersonRequestDto[] = [];
const shown = (r: PersonRequestDto) => `${r.data.title ? `${r.data.title} ` : ""}${r.data.name}`;

/** Draf isian dari data pengajuan. */
function draftOf(r: PersonRequestDto, l: Lookups): PersonDraft {
  const d = draftFromPerson(null, l);
  return { ...d, name: r.data.name, title: r.data.title ?? "", nickname: r.data.nickname ?? "", gender: r.data.gender, birth: r.data.birthDate ?? "", positionIds: r.data.positionIds?.length ? r.data.positionIds : r.data.positionId ? [r.data.positionId] : d.positionIds,
    cgId: r.data.cgGroupId ?? "", origin: r.data.origin, church: r.data.originChurch ?? "", comm: [...r.data.communityIds].sort(), mins: [...r.data.ministryIds].sort() };
}

/** Tolak satu pengajuan, dengan alasan (opsional) yang ikut dikirim ke penjadwal. */
function RejectDialog({ req, onClose, onDone }: { req: PersonRequestDto; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function go() {
    setBusy(true); setError("");
    const r = await callApi("POST", `/api/v1/person-requests/${req.id}/reject`, { reason: reason.trim() || undefined });
    setBusy(false);
    if (r.ok) return onDone();
    setError(errMsg(r.data));
  }
  return (
    <Modal title={`Tolak pengajuan: ${req.rawName}`} onClose={onClose} dirty={!!reason.trim()} footer={
      <>
        <button type="button" className={btnGhost} disabled={busy} onClick={onClose}>Batal</button>
        <button type="button" className="h-11 rounded-xl bg-[#A12B2B] px-5 text-sm font-bold text-white hover:brightness-110 disabled:opacity-50" disabled={busy} onClick={go}>{busy ? "Memproses…" : "Tolak pengajuan"}</button>
      </>
    }>
      <div className="flex flex-col gap-3">
        <p className="m-0 text-sm font-semibold text-[var(--ink-2)]">Data tidak disimpan ke data jemaat. Penjadwal diberi tahu bahwa pengajuan ini ditolak.</p>
        <label className="flex flex-col gap-1.5 text-[13px] font-bold">Alasan (boleh dikosongkan)
          <input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Mis. sudah terdaftar dengan nama lain" className="h-11 w-full rounded-xl border border-[var(--line)] bg-white px-3.5 text-sm font-semibold" autoFocus />
        </label>
        {error && <p role="alert" className="m-0 text-sm font-semibold text-[#9B1C1C]">{error}</p>}
      </div>
    </Modal>
  );
}

/** Periksa satu pengajuan: isian bisa dikoreksi dulu, lalu disetujui (masuk data jemaat) atau ditolak. */
function ReviewDialog({ req, lookups, onClose, onDone, onReject }: { req: PersonRequestDto; lookups: Lookups; onClose: () => void; onDone: (msg: string) => void; onReject: () => void }) {
  const [draft, setDraft] = useState<PersonDraft>(() => draftOf(req, lookups));
  const [initial] = useState(() => draftSig(draftOf(req, lookups)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dups, setDups] = useState<Dup[]>([]);
  const dirty = draftSig(draft) !== initial;

  async function approve(confirmDuplicate = false) {
    const problem = draftProblem(draft);
    if (problem) return setError(problem);
    setBusy(true); setError(""); setDups([]);
    const r = await callApi("POST", `/api/v1/person-requests/${req.id}/approve`, { data: draftBody(draft, false, confirmDuplicate) });
    setBusy(false);
    if (r.ok) return onDone(`${r.data.name} disimpan ke data jemaat${r.data.seatsFilled ? `, ${r.data.seatsFilled} kursi di jadwal terisi` : ""}${r.data.seatsSkipped ? `, ${r.data.seatsSkipped} kursi dilewati (lihat notifikasi penjadwal)` : ""}. Penjadwal diberi tahu.`);
    if (r.data?.error?.code === "DUPLICATE_PERSON") setDups(r.data.error.details?.matches ?? []);
    setError(errMsg(r.data));
  }
  return (
    <Modal wide title={`Periksa pengajuan: ${req.rawName}`} onClose={onClose} dirty={dirty} footer={
      <>
        <button type="button" className={btnGhost} disabled={busy} onClick={async () => { if (await confirmDiscard(dirty)) onClose(); }}>Tutup</button>
        <button type="button" className="h-11 rounded-xl border border-[#F0C4C4] bg-white px-4 text-sm font-bold text-[#A12B2B] hover:bg-[#FDECEC] disabled:opacity-50" disabled={busy} onClick={onReject}>Tolak</button>
        <button type="button" className={btnPrimary} disabled={busy} onClick={() => approve()}>{busy ? "Memproses…" : "Setujui & simpan"}</button>
      </>
    }>
    <div className="flex flex-col gap-5">
      <p className="m-0 rounded-xl bg-[#F1F2FD] px-4 py-3 text-[13.5px] font-semibold leading-relaxed text-[var(--primary-ink)]">
        Ditulis di file jadwal sebagai <b>“{req.rawName}”</b> · {req.source}. Diajukan oleh <b>{req.requestedBy}</b>, {when(req.requestedAt)}.
        {req.slots.length > 0 && <> Jadwal yang terkait: {req.slots.slice(0, 6).map((s) => `${dayText(s.date)} ${s.label}`).join("; ")}{req.slots.length > 6 ? `; +${req.slots.length - 6} lagi` : ""}.</>}
        {" "}Periksa dan koreksi isiannya bila perlu. Data baru masuk ke data jemaat setelah Anda menyetujui, dan kursi di jadwal yang tadinya dikosongkan ikut terisi otomatis.
      </p>
      <PersonFields draft={draft} onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))} lookups={lookups} scope={null} isEdit={false} />
      {error && <p role="alert" className="m-0 rounded-xl border border-[#F2C9C9] bg-[#FFF5F5] px-4 py-3 text-sm font-semibold text-[#9B1C1C]">{error}</p>}
      {dups.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {dups.map((m) => <div key={m.id} className="rounded-lg border border-[var(--line)] px-3 py-2 text-sm"><b>{m.name}</b> <span className="text-xs text-[var(--ink-2)]">· {m.position}{m.birthDate ? ` · lahir ${m.birthDate}` : ""}</span></div>)}
          <p className="m-0 text-[13px] font-semibold text-[var(--ink-2)]">Bila itu orang yang sama, tolak pengajuan ini lalu minta penjadwal memilih nama yang sudah ada.</p>
          <button type="button" disabled={busy} onClick={() => approve(true)} className="h-10 rounded-xl border border-[#EAD9AE] bg-[#FFFBF0] text-sm font-bold text-[#6F4304] hover:bg-[#FFF5DC]">Bukan orang yang sama, tetap simpan</button>
        </div>
      )}
    </div>
    </Modal>
  );
}

/** Pengajuan orang baru dari jadwal tim (Penjadwal/Admin Tim). Hanya Admin Jemaat dan Superadmin yang melihat dan memutuskannya. */
export default function PersonRequestsPanel({ onApproved }: { onApproved?: () => void }) {
  const [status, setStatus] = useState<Status>("PENDING");
  const [items, setItems] = useState<PersonRequestDto[] | null>(null);
  const [pending, setPending] = useState(0);
  const [open, setOpen] = useState(false);
  const [lookups, setLookups] = useState<Lookups | null>(null);
  const [review, setReview] = useState<PersonRequestDto | null>(null);
  const [rejecting, setRejecting] = useState<PersonRequestDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ id: string; name: string; message: string }[]>([]);
  const paging = useClientPaging(items ?? NONE);

  const load = useCallback(async (s: Status) => {
    const r = await callApi("GET", `/api/v1/person-requests?status=${s}`);
    if (r.ok) { setItems(r.data.items as PersonRequestDto[]); setPending(r.data.pending as number); }
  }, []);
  useEffect(() => { void load(status); }, [load, status]);
  // dibuka otomatis bila ada yang menunggu, atau lewat tautan notifikasi (?tab=pengajuan)
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") === "pengajuan") setOpen(true);
  }, []);
  useEffect(() => { if (pending > 0 && status === "PENDING") setOpen(true); }, [pending, status]);
  useEffect(() => { if (open && !lookups) void fetchLookups().then(setLookups); }, [open, lookups]);

  const decided = async (msg: string) => { setReview(null); showToast(msg); await load(status); onApproved?.(); };

  async function approveAll() {
    if (!(await askConfirm(`Setujui semua ${pending} pengajuan apa adanya dan masukkan ke data jemaat?`, { confirmLabel: "Setujui semua" }))) return;
    setBusy(true); setFailed([]);
    const r = await callApi("POST", "/api/v1/person-requests/approve-all", {});
    setBusy(false);
    if (!r.ok) return showToast(errMsg(r.data));
    setFailed(r.data.failed ?? []);
    showToast(`${r.data.approved.length} orang disimpan ke data jemaat${r.data.seatsFilled ? `, ${r.data.seatsFilled} kursi di jadwal terisi` : ""}${r.data.seatsSkipped ? `, ${r.data.seatsSkipped} kursi dilewati` : ""}${r.data.failed?.length ? `, ${r.data.failed.length} perlu diperiksa satu per satu` : ""}.`);
    await load(status); onApproved?.();
  }
  return (
    <section id="pengajuan" className="rounded-[20px] border border-[var(--line)] bg-white p-[22px]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-extrabold">Pengajuan orang baru{pending > 0 && <span className="ml-2 rounded-full bg-[#FCE8EC] px-2.5 py-0.5 align-middle text-xs font-extrabold text-[#9B1C3A]">{pending} menunggu</span>}</h2>
          <p className="mt-1 text-sm font-medium text-[var(--ink-2)]">Nama dari jadwal tim yang belum ada di data jemaat. Diisi penjadwal, baru masuk setelah Anda setujui.</p>
        </div>
        <button type="button" className={btnGhost} onClick={() => setOpen((v) => !v)} aria-expanded={open}>{open ? "Sembunyikan" : "Tampilkan"}</button>
      </div>
      {open && (
        <div className="mt-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2" role="tablist">
            {TABS.map((t) => (
              <button key={t.key} type="button" role="tab" aria-selected={status === t.key} onClick={() => { setStatus(t.key); setItems(null); }}
                className={`h-9 rounded-full px-4 text-[13px] font-bold ${status === t.key ? "bg-[var(--primary)] text-white" : "border border-[#D0D3E8] bg-white text-[var(--primary-ink)] hover:bg-[#f3f4f9]"}`}>{t.label}</button>
            ))}
            {status === "PENDING" && pending > 1 && <button type="button" className={`${btnPrimary} ml-auto !h-9 !px-4`} disabled={busy} onClick={approveAll}>{busy ? "Memproses…" : `Setujui semua (${pending})`}</button>}
          </div>
          {failed.length > 0 && (
            <div className="rounded-xl border border-[#EBD9A8] bg-[#FFF8E6] p-3.5">
              <h3 className="text-sm font-extrabold text-[#7A5200]">Belum bisa disetujui otomatis ({failed.length}). Periksa satu per satu.</h3>
              <ul className="mt-1.5 list-disc pl-5 text-[13px] font-semibold text-[#7A5200]">{failed.map((f) => <li key={f.id}>{f.name}: {f.message}</li>)}</ul>
            </div>
          )}
          {items === null && <p className="m-0 text-sm font-semibold text-[var(--ink-2)]">Memuat…</p>}
          {items?.length === 0 && <p className="m-0 text-sm font-semibold text-[var(--ink-2)]">{status === "PENDING" ? "Tidak ada pengajuan yang menunggu." : "Belum ada."}</p>}
          <ul className="flex flex-col gap-2">
            {paging.slice.map((r) => (
              <li key={r.id} className="flex flex-col gap-2 rounded-xl border border-[var(--line)] p-3.5 md:flex-row md:items-center md:justify-between">
                <div className="min-w-0">
                  <div className="text-sm font-extrabold">{shown(r)}{r.rawName.trim().toLowerCase() !== shown(r).trim().toLowerCase() && <span className="ml-1.5 text-[12.5px] font-semibold text-[var(--ink-2)]">(di file: {r.rawName})</span>}</div>
                  <div className="mt-0.5 flex flex-wrap gap-1.5">{r.ministries.length ? r.ministries.map((m) => <span key={m.id} className="rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 text-xs font-bold text-[var(--primary-ink)]" title={m.teamName}>{m.name.replace(/ \(WL\)$/, "")}</span>) : <span className="text-xs font-semibold text-[var(--ink-2)]">Belum ada pelayanan</span>}</div>
                  <div className="mt-1 text-[12.5px] font-semibold leading-snug text-[var(--ink-2)]">
                    {r.source} · diajukan oleh <b>{r.requestedBy}</b>, {when(r.requestedAt)}
                    {r.slots.length > 0 && <> · {r.slots.length} kursi</>}
                    {r.status !== "PENDING" && r.decidedBy && <> · {r.status === "APPROVED" ? "disetujui" : "ditolak"} oleh <b>{r.decidedBy}</b>{r.decidedAt ? `, ${when(r.decidedAt)}` : ""}</>}
                    {r.status === "REJECTED" && r.rejectReason && <> · alasan: {r.rejectReason}</>}
                  </div>
                </div>
                {r.status === "PENDING" && (
                  <div className="flex flex-none gap-2">
                    <button type="button" className={`${btnPrimary} !h-10 !px-4`} disabled={!lookups} onClick={() => setReview(r)}>Periksa</button>
                    <button type="button" className="h-10 rounded-xl border border-[#F0C4C4] bg-white px-4 text-sm font-bold text-[#A12B2B] hover:bg-[#FDECEC]" onClick={() => setRejecting(r)}>Tolak</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {items && items.length > paging.pageSize && <Pager page={paging.page} pageSize={paging.pageSize} total={paging.total} onPage={paging.setPage} onPageSize={paging.setPageSize} noun="pengajuan" className="!border-t-0 !px-0 !pb-0" />}
        </div>
      )}
      {review && lookups && <ReviewDialog req={review} lookups={lookups} onClose={() => setReview(null)} onDone={(m) => void decided(m)} onReject={() => { setRejecting(review); setReview(null); }} />}
      {rejecting && <RejectDialog req={rejecting} onClose={() => setRejecting(null)} onDone={() => { const n = rejecting.rawName; setRejecting(null); void decided(`Pengajuan ${n} ditolak. Penjadwal diberi tahu.`); }} />}
    </section>
  );
}
