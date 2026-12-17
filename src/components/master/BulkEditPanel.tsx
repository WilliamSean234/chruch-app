"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { askConfirm } from "@/components/ui/Confirm";
import { showToast } from "@/components/ui/Toast";
import { confirmDiscard } from "./Modal";
import { btnGhost, btnPrimary, callApi, errMsg } from "@/components/jadwal/api";
import { initials } from "@/lib/ui";
import { draftBody, draftFromPerson, draftProblem, draftSig, PersonFields, type Dup, type Lookups, type PersonDraft, type PersonDto } from "./PersonForm";

type ItemApi = { dirty: () => boolean; save: (confirmDuplicate?: boolean) => Promise<boolean> };
type Status = { state: "idle" | "saved" | "error"; message?: string };

/** Nama bagian yang berubah, untuk ringkasan di item yang dilipat. */
function changedLabels(a: PersonDraft, b: PersonDraft): string[] {
  const out: string[] = [];
  if (a.name !== b.name || a.title !== b.title) out.push("nama");
  if (a.nickname !== b.nickname || a.aliasText !== b.aliasText) out.push("panggilan");
  if (a.gender !== b.gender) out.push("jenis kelamin");
  if (a.birth !== b.birth) out.push("tanggal lahir");
  if ([...a.positionIds].sort().join() !== [...b.positionIds].sort().join()) out.push("posisi");
  if (a.cgId !== b.cgId) out.push("CG");
  if (a.origin !== b.origin || a.church !== b.church) out.push("asal");
  if ([...a.comm].sort().join() !== [...b.comm].sort().join()) out.push("komunitas");
  if ([...a.mins].sort().join() !== [...b.mins].sort().join()) out.push("pelayanan");
  return out;
}

const fullName = (x: { name: string; title?: string | null }) => (x.title && !x.name.toLowerCase().startsWith(x.title.toLowerCase()) ? `${x.title} ${x.name}` : x.name);

/**
 * Panel setengah layar di kanan untuk mengubah beberapa orang sekaligus, tiap orang tetap diisi sendiri-sendiri (tidak disamakan).
 * Tiap orang berupa satu item yang bisa dilipat. "Simpan semua" hanya menyimpan item yang berubah, satu per satu; yang gagal tetap terbuka dengan alasannya.
 */
export default function BulkEditPanel({ people, lookups, scope, onRemove, onClose, onChanged }: {
  people: PersonDto[]; lookups: Lookups; scope: string[] | null; onRemove: (id: string) => void; onClose: () => void; onChanged: () => void;
}) {
  const [open, setOpen] = useState<Set<string>>(() => new Set(people[0] ? [people[0].id] : []));
  const [dirtyMap, setDirtyMap] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const registry = useRef(new Map<string, ItemApi>());

  const dirtyCount = Object.entries(dirtyMap).filter(([id, v]) => v && people.some((p) => p.id === id)).length;
  const register = useCallback((id: string, api: ItemApi | null) => { if (api) registry.current.set(id, api); else registry.current.delete(id); }, []);
  const setDirty = useCallback((id: string, v: boolean) => setDirtyMap((m) => (m[id] === v ? m : { ...m, [id]: v })), []);
  const toggle = useCallback((id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; }), []);
  const reveal = useCallback((id: string) => setOpen((s) => (s.has(id) ? s : new Set(s).add(id))), []);

  const close = useCallback(async () => { if (await confirmDiscard(dirtyCount > 0)) onClose(); }, [dirtyCount, onClose]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector('[role="dialog"][aria-modal="true"]')) void close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  async function saveAll() {
    const ids = people.map((p) => p.id).filter((id) => registry.current.get(id)?.dirty());
    if (ids.length === 0) { setNote({ kind: "error", text: "Belum ada yang diubah." }); return; }
    setSaving(true); setNote(null);
    let ok = 0, fail = 0;
    for (const id of ids) {
      const done = await registry.current.get(id)!.save();
      if (done) ok++; else fail++;
    }
    setSaving(false);
    if (ok > 0) onChanged();
    if (fail === 0) { setNote({ kind: "ok", text: `${ok} orang tersimpan.` }); showToast(`${ok} orang tersimpan`); }
    else setNote({ kind: "error", text: `${ok} tersimpan, ${fail} belum bisa disimpan. Item yang bermasalah terbuka dengan alasannya.` });
  }

  async function remove(p: PersonDto) {
    if (dirtyMap[p.id] && !(await askConfirm(`Keluarkan ${fullName(p)} dari pilihan? Perubahan yang belum disimpan pada orang ini akan hilang.`, { danger: true, confirmLabel: "Keluarkan" }))) return;
    setDirtyMap((m) => ({ ...m, [p.id]: false }));
    onRemove(p.id);
  }

  return (
    <aside role="complementary" aria-label="Ubah beberapa orang"
      className="fixed bottom-0 right-0 top-[var(--header-h)] z-40 flex w-[min(50vw,760px)] min-w-[520px] flex-col border-l border-[var(--line)] bg-[var(--bg)] shadow-[-24px_0_60px_-30px_rgba(30,34,90,0.45)] max-md:hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--line)] bg-white px-5 py-3.5">
        <div className="mr-auto flex flex-col">
          <h2 className="text-lg font-extrabold leading-tight">Ubah {people.length} orang</h2>
          <span className="text-xs font-semibold text-[var(--ink-2)]">Tiap orang diisi sendiri-sendiri. Yang tidak diubah tidak disimpan ulang.</span>
        </div>
        <button type="button" className="h-9 rounded-lg px-3 text-[13px] font-bold text-[var(--primary-ink)] hover:bg-[var(--primary-soft)]" onClick={() => setOpen(new Set(people.map((p) => p.id)))}>Buka semua</button>
        <button type="button" className="h-9 rounded-lg px-3 text-[13px] font-bold text-[var(--primary-ink)] hover:bg-[var(--primary-soft)]" onClick={() => setOpen(new Set())}>Ciutkan semua</button>
        <button type="button" onClick={() => void close()} aria-label="Tutup panel" className="grid size-9 place-items-center rounded-lg text-[var(--ink-2)] hover:bg-[var(--bg)]">✕</button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        {people.length === 0 && <p className="p-6 text-center text-sm font-semibold text-[var(--ink-2)]">Belum ada orang yang dipilih. Centang orang di tabel.</p>}
        {people.map((p) => (
          <BulkItem key={p.id} person={p} lookups={lookups} scope={scope} open={open.has(p.id)} onToggle={toggle} onReveal={reveal} onRemove={() => void remove(p)} register={register} onDirty={setDirty} />
        ))}
      </div>

      <div className="flex flex-col gap-2 border-t border-[var(--line)] bg-white px-5 py-3.5">
        {note && <p role="status" className={`rounded-xl px-3.5 py-2 text-sm font-semibold ${note.kind === "ok" ? "bg-[#E3F3E7] text-[#1B6B34]" : "bg-[#FBE4E4] text-[#9B1C1C]"}`}>{note.text}</p>}
        <div className="flex items-center gap-3">
          <span className="mr-auto text-sm font-semibold text-[var(--ink-2)]">{dirtyCount > 0 ? `${dirtyCount} orang berubah` : "Belum ada perubahan"}</span>
          <button type="button" className={btnGhost} disabled={saving} onClick={() => void close()}>Tutup</button>
          <button type="button" className={btnPrimary} disabled={saving || dirtyCount === 0} onClick={() => void saveAll()}>{saving ? "Menyimpan…" : `Simpan semua${dirtyCount > 0 ? ` (${dirtyCount})` : ""}`}</button>
        </div>
      </div>
    </aside>
  );
}

function BulkItem({ person, lookups, scope, open, onToggle, onReveal, onRemove, register, onDirty }: {
  person: PersonDto; lookups: Lookups; scope: string[] | null; open: boolean; onToggle: (id: string) => void; onReveal: (id: string) => void; onRemove: () => void;
  register: (id: string, api: ItemApi | null) => void; onDirty: (id: string, v: boolean) => void;
}) {
  const [base, setBase] = useState<PersonDraft>(() => draftFromPerson(person, lookups));
  const [draft, setDraft] = useState<PersonDraft>(base);
  const [status, setStatus] = useState<Status>({ state: "idle" });
  const [dups, setDups] = useState<Dup[]>([]);
  const [busy, setBusy] = useState(false);
  const dirty = draftSig(draft) !== draftSig(base);
  const changed = useMemo(() => changedLabels(base, draft), [base, draft]);

  const save = async (confirmDuplicate = false): Promise<boolean> => {
    const problem = draftProblem(draft);
    if (problem) { setStatus({ state: "error", message: problem }); onReveal(person.id); return false; }
    setBusy(true); setDups([]);
    const r = await callApi("PUT", `/api/v1/persons/${person.id}`, draftBody(draft, true, confirmDuplicate));
    setBusy(false);
    if (r.ok) { setBase(draft); setStatus({ state: "saved" }); return true; }
    if (r.data?.error?.code === "DUPLICATE_PERSON") setDups(r.data.error.details?.matches ?? []);
    setStatus({ state: "error", message: errMsg(r.data) });
    onReveal(person.id);
    return false;
  };

  // pendaftaran ke panel memakai pembungkus tetap yang selalu memanggil versi terbaru
  const latest = useRef({ dirty, save });
  latest.current = { dirty, save };
  useEffect(() => {
    register(person.id, { dirty: () => latest.current.dirty, save: (c) => latest.current.save(c) });
    return () => register(person.id, null);
  }, [person.id, register]);
  useEffect(() => { onDirty(person.id, dirty); }, [person.id, dirty, onDirty]);

  const edit = (patch: Partial<PersonDraft>) => { setDraft((d) => ({ ...d, ...patch })); if (status.state !== "idle") setStatus({ state: "idle" }); setDups([]); };
  const position = lookups.positions.filter((x) => draft.positionIds.includes(x.id)).map((x) => x.name).join(", ");
  const tone = status.state === "error" ? "border-[#F2C9C9]" : dirty ? "border-[#EBDDB8]" : "border-[var(--line)]";

  return (
    <section className={`overflow-hidden rounded-2xl border bg-white ${tone}`}>
      <div className="flex items-center gap-2 pr-2">
        <button type="button" aria-expanded={open} onClick={() => onToggle(person.id)} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left hover:bg-[var(--bg)]">
          <span className={`grid size-9 flex-none place-items-center rounded-full text-xs font-bold ${draft.origin === "LUAR" ? "bg-[var(--gold-soft)] text-[var(--gold-ink)]" : "bg-[var(--primary-soft)] text-[var(--primary-ink)]"}`} aria-hidden="true">{initials(draft.name || person.name)}</span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-[15px] font-extrabold">{fullName({ name: draft.name || person.name, title: draft.title })}</span>
            <span className="truncate text-xs font-semibold text-[var(--ink-2)]">
              {dirty && !open ? `Diubah: ${changed.join(", ")}` : [position, draft.cgId ? lookups.cgs.find((c) => c.id === draft.cgId)?.name : null].filter(Boolean).join(" · ")}
            </span>
          </span>
          {status.state === "saved" && !dirty && <span className="whitespace-nowrap rounded-md bg-[#E3F3E7] px-2 py-0.5 text-xs font-semibold text-[#1B6B34]">Tersimpan</span>}
          {status.state === "error" && <span className="whitespace-nowrap rounded-md bg-[#FBE4E4] px-2 py-0.5 text-xs font-semibold text-[#9B1C1C]">Belum tersimpan</span>}
          {dirty && status.state !== "error" && <span className="whitespace-nowrap rounded-md bg-[#FBF0D9] px-2 py-0.5 text-xs font-semibold text-[#6F4304]">Diubah</span>}
          <span aria-hidden="true" className={`text-[var(--ink-2)] transition-transform ${open ? "rotate-180" : ""}`}>▾</span>
        </button>
        <button type="button" onClick={onRemove} aria-label={`Keluarkan ${person.name} dari pilihan`} title="Keluarkan dari pilihan" className="grid size-8 place-items-center rounded-lg text-sm text-[var(--ink-2)] hover:bg-[var(--bg)]">✕</button>
      </div>

      {open && (
        <div className="flex flex-col gap-4 border-t border-[var(--line-2)] px-4 py-4">
          <PersonFields draft={draft} onChange={edit} lookups={lookups} scope={scope} isEdit compact />
          {status.state === "error" && <p role="alert" className="rounded-xl border border-[#F2C9C9] bg-[#FFF5F5] px-3.5 py-2.5 text-sm font-semibold text-[#9B1C1C]">{status.message}</p>}
          {dups.length > 0 && (
            <div className="flex flex-col gap-1.5">
              {dups.map((m) => <div key={m.id} className="rounded-lg border border-[var(--line)] px-3 py-2 text-sm"><b>{m.name}</b> <span className="text-xs text-[var(--ink-2)]">· {m.position}{m.birthDate ? ` · lahir ${m.birthDate}` : ""}</span></div>)}
              <button type="button" disabled={busy} onClick={() => void save(true)} className="h-10 rounded-xl border border-[#EAD9AE] bg-[#FFFBF0] text-sm font-bold text-[#6F4304] hover:bg-[#FFF5DC]">Bukan mereka, tetap simpan</button>
            </div>
          )}
          <div className="flex items-center justify-end gap-2">
            <button type="button" className="h-9 rounded-lg px-3 text-[13px] font-bold text-[var(--ink-2)] hover:bg-[var(--bg)] disabled:opacity-40" disabled={!dirty || busy} onClick={() => { setDraft(base); setStatus({ state: "idle" }); setDups([]); }}>Kembalikan</button>
            <button type="button" className="h-9 rounded-lg border border-[#D0D3E8] bg-white px-3.5 text-[13px] font-bold text-[var(--primary-ink)] hover:bg-[#f3f4f9] disabled:opacity-40" disabled={!dirty || busy} onClick={() => void save()}>{busy ? "Menyimpan…" : "Simpan orang ini"}</button>
          </div>
        </div>
      )}
    </section>
  );
}
