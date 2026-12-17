"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Modal from "@/components/master/Modal";
import Pager from "@/components/ui/Pager";
import { useClientPaging } from "@/components/ui/usePagedList";
import { askConfirm } from "@/components/ui/Confirm";
import { showToast } from "@/components/ui/Toast";
import { btnGhost, btnPrimary, callApi, card, errMsg } from "@/components/jadwal/api";
import type { LibraryList, LibrarySongView, TitleMatchView } from "@/lib/songLibrary";
import { INSTRUMENTS, LIMIT, MAX_CHORDS_PER_SONG, libraryKey, type SongCategory } from "@/lib/setlistRules";
import { ArrangementEditor, CategoryChip, CategoryFilterBar, CategoryToggle, HymnCodeField, KeySelect, Segmented, UsageChip, UsageList, type CategoryFilter } from "./songUi";

const field = "h-11 w-full rounded-xl border border-[var(--line)] bg-white px-3 text-sm font-semibold outline-none focus:border-[var(--primary)]";
const lbl = "text-[12px] font-bold text-[var(--ink-2)]";
type Filter = "all" | "chord" | "idle" | "proposed";
type DChord = { key: string; id?: string; instrument: string; custom: boolean; songKey: string; url: string; kept: boolean };
type Form = { id?: string; title: string; artist: string; youtubeUrl: string; defaultKey: string; category: SongCategory; hymnCode: string; arrangement: string[]; chords: DChord[] };

let seq = 0;
const nk = () => `c${++seq}`;
const blank = (): Form => ({ title: "", artist: "", youtubeUrl: "", defaultKey: "", category: "NON_HYMN", hymnCode: "", arrangement: [], chords: [] });
const toForm = (s: LibrarySongView): Form => ({
  id: s.id, title: s.title, artist: s.artist, youtubeUrl: s.youtubeUrl, defaultKey: s.defaultKey, category: s.category, hymnCode: s.hymnCode, arrangement: s.arrangement,
  chords: s.chords.map((c) => ({ key: nk(), id: c.id, instrument: c.instrument, custom: !(INSTRUMENTS as readonly string[]).includes(c.instrument), songKey: c.songKey, url: c.url ?? "", kept: true })),
});
const toBody = (f: Form, confirmNew: boolean) => ({
  title: f.title.trim(), artist: f.artist.trim(), youtubeUrl: f.youtubeUrl.trim(), defaultKey: f.defaultKey, category: f.category, hymnCode: f.category === "HYMN" ? f.hymnCode.trim() : "", arrangement: f.arrangement, confirmNew,
  chords: f.chords.map((c) => ({ id: c.id, instrument: c.instrument.trim(), songKey: c.songKey, url: c.kept && c.id ? undefined : c.url.trim() || undefined })),
});

/** Perpustakaan lagu (Penjadwal): semua lagu yang pernah dipakai, nada dasar, chord per nada, dan seberapa sering dipakai 4 bulan terakhir. */
export default function LibraryPage() {
  const [data, setData] = useState<LibraryList | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [cat, setCat] = useState<CategoryFilter>("all");
  const [openUse, setOpenUse] = useState<string | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [folderEdit, setFolderEdit] = useState<string | null>(null); // null = tidak sedang mengubah
  const [daysEdit, setDaysEdit] = useState<string | null>(null); // hari pengingat usulan lagu; null = tidak sedang mengubah

  const load = useCallback(async () => {
    const r = await callApi("GET", "/api/v1/library/songs");
    if (r.ok) { setData(r.data as LibraryList); setErr(null); } else setErr(errMsg(r.data));
  }, []);
  useEffect(() => { void load(); }, [load]);

  // urut abjad dari judul (A–Z, angka dianggap bilangan: "2" sebelum "10")
  const list = useMemo(() => {
    const n = libraryKey(q);
    return (data?.songs ?? []).filter((s) => (!n || libraryKey(s.title).includes(n) || libraryKey(s.artist).includes(n) || libraryKey(s.hymnCode).includes(n))
      && (cat === "all" || s.category === cat)
      && (filter === "all" || (filter === "proposed" ? s.status === "PROPOSED" : filter === "chord" ? s.chords.length > 0 : s.usage.count === 0)))
      .sort((a, b) => a.title.localeCompare(b.title, "id", { sensitivity: "base", numeric: true }));
  }, [data, q, filter, cat]);
  const proposedCount = (data?.songs ?? []).filter((s) => s.status === "PROPOSED").length;
  const paging = useClientPaging(list);
  const [openInfo, setOpenInfo] = useState<Set<string>>(new Set()); // kartu yang infonya dibuka (HP)
  const toggleInfo = (id: string) => setOpenInfo((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const importAll = async () => {
    if (!(await askConfirm("Isi perpustakaan dari semua daftar lagu acara yang sudah ada? Judul yang sama digabung, medley tidak dimasukkan. Aman diulang.", { confirmLabel: "Isi sekarang" }))) return;
    setBusy(true);
    const r = await callApi("POST", "/api/v1/library/import", {});
    setBusy(false);
    if (!r.ok) return showToast(errMsg(r.data), "error");
    showToast(`${r.data.created ?? 0} lagu baru, ${r.data.chordsAdded ?? 0} chord tersimpan.`);
    void load();
  };
  const saveFolder = async () => {
    setBusy(true);
    const r = await callApi("PUT", "/api/v1/library/folder", { folderUrl: (folderEdit ?? "").trim() || null });
    setBusy(false);
    if (!r.ok) return showToast(errMsg(r.data), "error");
    showToast(r.data.folderUrl ? "Folder chord disimpan" : "Folder chord dihapus");
    setFolderEdit(null); void load();
  };
  const saveDays = async () => {
    const text = (daysEdit ?? "").trim();
    const days = text ? Number(text) : null;
    if (days !== null && (!Number.isInteger(days) || days < 1 || days > 120)) return showToast("Isi jumlah hari antara 1 dan 120, atau kosongkan untuk mematikan.", "error");
    setBusy(true);
    const r = await callApi("PUT", "/api/v1/library/reminder", { days });
    setBusy(false);
    if (!r.ok) return showToast(errMsg(r.data), "error");
    showToast(r.data.days ? `Pengingat diatur ${r.data.days} hari sebelum acara` : "Pengingat dimatikan");
    setDaysEdit(null); void load();
  };
  const remove = async (s: LibrarySongView) => {
    if (!(await askConfirm(`Hapus "${s.title}" dari perpustakaan? Lagu yang sudah ada di daftar acara tetap ada; hanya tautannya ke perpustakaan dilepas.`, { confirmLabel: "Hapus", danger: true }))) return;
    const r = await callApi("DELETE", `/api/v1/library/songs/${s.id}`);
    if (!r.ok) return showToast(errMsg(r.data), "error");
    showToast("Lagu dihapus dari perpustakaan"); void load();
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari judul, kode hymn, atau penyanyi" aria-label="Cari lagu" className={`${field} w-full sm:w-auto sm:max-w-[420px] sm:flex-1`} />
          <span className="hidden flex-1 sm:block" />
          {data?.canManage && <button type="button" className={btnGhost} disabled={busy} onClick={() => void importAll()}>Isi dari daftar acara</button>}
          {data?.canManage && <button type="button" className={btnPrimary} onClick={() => setForm(blank())}>＋ Tambah lagu</button>}
        </div>
        <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
          <CategoryFilterBar value={cat} onChange={setCat} />
          <Segmented label="Tampilkan" value={filter} onChange={setFilter} options={([["all", "Semua"], ["chord", "Ada chord"], ["idle", "Tidak dipakai 4 bulan"], ...(proposedCount ? [["proposed", `Usulan (${proposedCount})`]] : [])] as [Filter, string][])} />
          {(cat !== "all" || filter !== "all") && <button type="button" onClick={() => { setCat("all"); setFilter("all"); }} className="h-10 rounded-lg px-2 text-[13px] font-bold text-[var(--primary-ink)] underline">Atur ulang</button>}
        </div>
      </div>

      {data?.canManage && (
        <div className={`${card} flex flex-col gap-2 !p-4`}>
          <span className={lbl}>Folder Google Drive chord (semua lagu)</span>
          {folderEdit === null ? (
            <div className="flex flex-wrap items-center gap-2">
              {data.folderUrl
                ? <a href={data.folderUrl} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate text-[13.5px] font-bold text-[var(--primary-ink)] underline">Buka folder chord ↗</a>
                : <span className="min-w-0 flex-1 text-[13px] font-semibold text-[var(--ink-2)]">Belum diisi. Hanya Superadmin yang bisa mengisi tautan folder induk berisi semua chord.</span>}
              {data.canEditFolder && <button type="button" onClick={() => setFolderEdit(data.folderUrl ?? "")} className="h-9 rounded-lg border border-[var(--line)] bg-white px-3 text-[13px] font-bold">{data.folderUrl ? "Ubah" : "Isi tautan"}</button>}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <input className={`${field} !h-10 min-w-[200px] flex-1`} value={folderEdit} autoFocus inputMode="url" aria-label="Tautan folder Google Drive chord" onChange={(e) => setFolderEdit(e.target.value)} placeholder="https://drive.google.com/drive/folders/…" />
              <button type="button" disabled={busy} onClick={() => void saveFolder()} className={`${btnPrimary} !h-10 disabled:opacity-50`}>{busy ? "Menyimpan…" : "Simpan"}</button>
              <button type="button" disabled={busy} onClick={() => setFolderEdit(null)} className={`${btnGhost} !h-10`}>Batal</button>
            </div>
          )}
          <span className="text-xs font-medium leading-snug text-[var(--ink-2)]">Hanya Penjadwal yang melihat tautan ini, dan hanya Superadmin yang bisa mengubahnya.{data.canEditFolder ? " Kosongkan lalu Simpan untuk menghapus." : ""}</span>
        </div>
      )}

      {data?.canManage && (
        <div className={`${card} flex flex-col gap-2 !p-4`}>
          <span className={lbl}>Pengingat usulan lagu untuk Liturgos/WL</span>
          {daysEdit === null ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 text-[13.5px] font-bold">{data.reminderDays ? `Diingatkan ${data.reminderDays} hari sebelum acara` : "Tidak ada pengingat"}</span>
              <button type="button" onClick={() => setDaysEdit(data.reminderDays ? String(data.reminderDays) : "")} className="h-9 rounded-lg border border-[var(--line)] bg-white px-3 text-[13px] font-bold">Atur</button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <input className={`${field} !h-10 w-28`} value={daysEdit} autoFocus inputMode="numeric" aria-label="Jumlah hari sebelum acara" onChange={(e) => setDaysEdit(e.target.value.replace(/\D/g, "").slice(0, 3))} placeholder="mis. 14" />
              <span className="text-[13px] font-semibold text-[var(--ink-2)]">hari sebelum acara</span>
              <button type="button" disabled={busy} onClick={() => void saveDays()} className={`${btnPrimary} !h-10 disabled:opacity-50`}>{busy ? "Menyimpan…" : "Simpan"}</button>
              <button type="button" disabled={busy} onClick={() => setDaysEdit(null)} className={`${btnGhost} !h-10`}>Batal</button>
            </div>
          )}
          <span className="text-xs font-medium leading-snug text-[var(--ink-2)]">Liturgos/WL yang bertugas di sebuah ibadah tetapi belum mengajukan lagu diingatkan sekali per ibadah, mulai sekian hari sebelum acara (mis. 14 = 2 minggu, 21 = 3 minggu). Kosongkan lalu Simpan untuk mematikan.</span>
        </div>
      )}

      {err && <p role="alert" className="m-0 rounded-xl bg-[#FFF5F5] px-4 py-3 text-sm font-semibold text-[#9B1C1C]">{err}</p>}
      {!data && !err && <p className="m-0 py-8 text-center text-sm font-semibold text-[var(--ink-2)]" role="status">Memuat perpustakaan…</p>}
      {data && (
        <p className="m-0 text-[13px] font-semibold text-[var(--ink-2)]">{list.length === data.songs.length ? `${data.songs.length} lagu` : `${list.length} dari ${data.songs.length} lagu`}</p>
      )}
      {data && data.songs.length === 0 && <p className={`${card} m-0 text-center text-sm font-semibold text-[var(--ink-2)]`}>Perpustakaan masih kosong. Pakai "Isi dari daftar acara" untuk memasukkan lagu dari acara yang sudah ada, atau tambah satu per satu.</p>}
      {data && data.songs.length > 0 && list.length === 0 && <p className="m-0 py-6 text-center text-sm font-semibold text-[var(--ink-2)]">Tidak ada lagu yang cocok.</p>}

      <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 lg:grid-cols-2">
        {paging.slice.map((s) => {
          const info = openInfo.has(s.id);
          return (
          <li key={s.id} className={`${card} flex flex-col gap-2.5 !p-4`}>
            <div className="flex items-start gap-3">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <b className="break-words text-[15px] leading-snug">{s.title}</b>
                <span className="flex flex-wrap items-center gap-1.5"><CategoryChip value={s.category} code={s.hymnCode} />{s.status === "PROPOSED" && <span className="rounded-full bg-[var(--gold-soft)] px-2 py-0.5 text-[11px] font-extrabold text-[#6F4304]" title="Diusulkan Liturgos/WL; masuk perpustakaan setelah Penjadwal menyetujui usulan acaranya">Usulan{s.proposedBy ? ` · ${s.proposedBy}` : ""}</span>}</span>
                {s.artist && <span className={`${info ? "" : "hidden sm:inline"} text-[13px] font-semibold text-[var(--ink-2)]`}>{s.artist}</span>}
              </div>
              {s.defaultKey && <span className={`${info ? "" : "hidden sm:inline"} whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 text-xs font-extrabold text-[var(--primary-ink)]`}>Nada {s.defaultKey}</span>}
              <button type="button" onClick={() => toggleInfo(s.id)} aria-expanded={info} aria-label={info ? "Tutup info lagu" : "Buka info lagu"}
                className="-my-1 -mr-1.5 grid size-10 shrink-0 place-items-center rounded-lg text-[var(--ink-2)] hover:bg-[var(--bg)] sm:hidden">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`transition-transform ${info ? "rotate-180" : ""}`}><path d="m6 9 6 6 6-6" /></svg>
              </button>
            </div>
            <div className={`${info ? "flex" : "hidden sm:flex"} flex-col gap-2.5`}>
              {s.chords.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {s.chords.map((c) => (
                    <a key={c.id} href={c.url} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-[var(--line)] bg-white px-2 py-1 text-[12px] font-bold hover:bg-[var(--bg)]">{c.instrument}{c.songKey ? ` · ${c.songKey}` : ""}</a>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <UsageChip usage={s.usage} open={openUse === s.id} onClick={() => setOpenUse(openUse === s.id ? null : s.id)} />
                <span className="flex-1" />
                {s.youtubeUrl && <a href={s.youtubeUrl} target="_blank" rel="noopener noreferrer" className="rounded-lg px-2 py-1 text-xs font-bold text-[#C4302B] hover:bg-[#FFF5F5]">▶ YouTube</a>}
                {data?.canManage && <button type="button" onClick={() => setForm(toForm(s))} className="rounded-lg px-2.5 py-1 text-xs font-bold text-[var(--primary-ink)] hover:bg-[var(--primary-soft)]">Ubah</button>}
                {data?.canManage && <button type="button" onClick={() => void remove(s)} className="rounded-lg px-2.5 py-1 text-xs font-bold text-[#9B1C1C] hover:bg-[#FFF5F5]">Hapus</button>}
              </div>
              {openUse === s.id && <UsageList songId={s.id} />}
            </div>
          </li>
          );
        })}
      </ul>
      {list.length > 0 && <Pager className="rounded-xl border" page={paging.page} pageSize={paging.pageSize} total={paging.total} onPage={(p) => { paging.setPage(p); window.scrollTo({ top: 0, behavior: "smooth" }); }} onPageSize={paging.setPageSize} noun="lagu" />}

      {form && <SongForm initial={form} onClose={() => setForm(null)} onSaved={() => { setForm(null); void load(); }} onOpen={(id) => { const s = data?.songs.find((x) => x.id === id); if (s) setForm(toForm(s)); }} />}
    </div>
  );
}

function SongForm({ initial, onClose, onSaved, onOpen }: { initial: Form; onClose: () => void; onSaved: () => void; onOpen: (id: string) => void }) {
  const [f, setF] = useState<Form>(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [dup, setDup] = useState<{ kind: "SAME" | "SIMILAR"; matches: TitleMatchView[] } | null>(null);
  const dirty = JSON.stringify(f) !== JSON.stringify(initial);
  const setChord = (key: string, p: Partial<DChord>) => setF((x) => ({ ...x, chords: x.chords.map((c) => (c.key === key ? { ...c, ...p } : c)) }));
  useEffect(() => { if (dup || err) document.getElementById("lib-msg")?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [dup, err]);

  const save = async (confirmNew = false) => {
    if (!f.title.trim()) { setErr("Judul lagu wajib diisi."); return; }
    for (const c of f.chords) if (!c.instrument.trim() || (!c.id && !c.url.trim()) || (c.id && !c.kept && !c.url.trim())) { setErr("Lengkapi instrumen dan tautan Google Drive tiap chord, atau hapus barisnya."); return; }
    setBusy(true); setErr(null); setDup(null);
    const r = f.id ? await callApi("PUT", `/api/v1/library/songs/${f.id}`, toBody(f, confirmNew)) : await callApi("POST", "/api/v1/library/songs", toBody(f, confirmNew));
    setBusy(false);
    if (r.ok) { showToast(f.id ? "Lagu diperbarui" : "Lagu ditambahkan ke perpustakaan"); onSaved(); return; }
    const det = r.data?.error?.details as { kind?: "SAME" | "SIMILAR"; matches?: TitleMatchView[] } | undefined;
    if (r.status === 409 && det?.kind && det.matches) { setDup({ kind: det.kind, matches: det.matches }); return; }
    setErr(errMsg(r.data));
  };

  return (
    <Modal title={f.id ? "Ubah lagu" : "Tambah lagu"} wide dirty={dirty} onClose={onClose}
      footer={<>
        <button type="button" onClick={onClose} className={btnGhost}>Batal</button>
        <button type="button" disabled={busy || !f.title.trim()} onClick={() => void save()} className={`${btnPrimary} disabled:opacity-50`}>{busy ? "Menyimpan…" : "Simpan"}</button>
      </>}>
      <div className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 sm:col-span-2"><span className={lbl}>Judul lagu (wajib)</span><input className={field} value={f.title} maxLength={LIMIT.title} autoFocus onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
          <label className="flex flex-col gap-1"><span className={lbl}>Penyanyi (opsional)</span><input className={field} value={f.artist} maxLength={LIMIT.artist} onChange={(e) => setF({ ...f, artist: e.target.value })} /></label>
          <label className="flex flex-col gap-1"><span className={lbl}>Nada dasar (opsional)</span><KeySelect value={f.defaultKey} onChange={(k) => setF({ ...f, defaultKey: k })} /></label>
          <div className="flex flex-col gap-1 sm:col-span-2"><span className={lbl}>Kategori</span><CategoryToggle value={f.category} onChange={(c) => setF({ ...f, category: c })} className="sm:max-w-[300px]" /></div>
          {f.category === "HYMN" && <div className="sm:col-span-2"><HymnCodeField category={f.category} value={f.hymnCode} onChange={(hymnCode) => setF({ ...f, hymnCode })} /></div>}
          <label className="flex flex-col gap-1 sm:col-span-2"><span className={lbl}>Tautan YouTube (opsional)</span><input className={field} value={f.youtubeUrl} inputMode="url" onChange={(e) => setF({ ...f, youtubeUrl: e.target.value })} placeholder="https://youtu.be/…" /></label>
        </div>
        <ArrangementEditor value={f.arrangement} onChange={(arrangement) => setF({ ...f, arrangement })} />

        <div className="flex flex-col gap-2 rounded-xl bg-[var(--bg)] p-3">
          <span className={lbl}>Chord PDF per instrumen dan nada</span>
          {f.chords.map((c) => (
            <div key={c.key} className="flex flex-wrap items-center gap-2">
              <select className={`${field} !h-10 !w-[130px]`} aria-label="Instrumen" value={c.custom ? "__lain" : c.instrument} onChange={(e) => (e.target.value === "__lain" ? setChord(c.key, { custom: true, instrument: "" }) : setChord(c.key, { custom: false, instrument: e.target.value }))}>
                <option value="" disabled>Instrumen</option>
                {INSTRUMENTS.map((i) => <option key={i} value={i}>{i === "Semua" ? "Semua (lengkap)" : i}</option>)}
                <option value="__lain">Lainnya…</option>
              </select>
              {c.custom && <input className={`${field} !h-10 !w-[120px]`} value={c.instrument} maxLength={LIMIT.instrument} onChange={(e) => setChord(c.key, { instrument: e.target.value })} placeholder="mis. Cello" aria-label="Nama instrumen" />}
              <div className="w-[130px]"><KeySelect value={c.songKey} onChange={(k) => setChord(c.key, { songKey: k })} emptyLabel="Nada?" label="Nada chord" className="!h-10" /></div>
              {c.kept && c.id ? (
                <>
                  <span className="min-w-0 flex-1 rounded-xl border border-dashed border-[var(--line)] bg-white px-3 py-2.5 text-[13px] font-semibold text-[var(--ink-2)]">✓ PDF tersimpan</span>
                  <button type="button" onClick={() => setChord(c.key, { kept: false, url: "" })} className="h-10 rounded-xl border border-[var(--line)] bg-white px-3 text-[13px] font-bold">Ganti</button>
                </>
              ) : (
                <input className={`${field} !h-10 min-w-[200px] flex-1`} value={c.url} inputMode="url" onChange={(e) => setChord(c.key, { url: e.target.value })} placeholder="Tautan PDF dari Google Drive" aria-label="Tautan PDF Google Drive" />
              )}
              <button type="button" onClick={() => setF({ ...f, chords: f.chords.filter((x) => x.key !== c.key) })} aria-label="Hapus chord" className="grid size-10 place-items-center rounded-lg text-[#9B1C1C] hover:bg-[#FFF5F5]">✕</button>
            </div>
          ))}
          {f.chords.length < MAX_CHORDS_PER_SONG * 3 && (
            <button type="button" onClick={() => setF({ ...f, chords: [...f.chords, { key: nk(), instrument: "", custom: false, songKey: f.defaultKey, url: "", kept: false }] })} className="h-9 w-fit rounded-lg border border-dashed border-[var(--line)] bg-white px-3 text-[13px] font-bold text-[var(--primary-ink)]">＋ Chord</button>
          )}
          <span className="text-xs font-medium leading-snug text-[var(--ink-2)]">Satu instrumen boleh punya beberapa chord untuk nada yang berbeda. Pelayan hanya melihat PDF-nya di aplikasi, bukan tautan Drive.</span>
        </div>

        {dup && (
          <div id="lib-msg" role="alert" className="flex flex-col gap-2.5 rounded-xl border border-[#EAD9AE] bg-[#FFFBF0] p-3.5">
            <p className="m-0 text-sm font-extrabold text-[#6F4304]">{dup.kind === "SAME" ? "Lagu ini sudah ada di perpustakaan." : "Ada lagu dengan judul yang mirip."}</p>
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {dup.matches.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-2 text-[13.5px] font-semibold">
                  <b>{m.title}</b>{m.artist && <span className="text-[var(--ink-2)]">{m.artist}</span>}{m.defaultKey && <span className="rounded-md bg-white px-1.5 text-[11px] font-bold">Nada {m.defaultKey}</span>}
                  {!f.id && <button type="button" onClick={() => onOpen(m.id)} className="rounded-lg px-2 py-0.5 text-xs font-bold text-[var(--primary-ink)] underline">Buka lagu ini untuk menambah chord</button>}
                </li>
              ))}
            </ul>
            {dup.kind === "SIMILAR" && <button type="button" disabled={busy} onClick={() => void save(true)} className={`${btnGhost} w-fit`}>Bukan lagu yang sama, simpan sebagai lagu baru</button>}
          </div>
        )}
        {err && <p id="lib-msg" role="alert" className="m-0 rounded-xl bg-[#FFF5F5] px-3.5 py-2.5 text-sm font-semibold text-[#9B1C1C]">{err}</p>}
      </div>
    </Modal>
  );
}
