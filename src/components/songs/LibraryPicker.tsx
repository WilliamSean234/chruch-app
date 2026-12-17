"use client";

import { useEffect, useMemo, useState } from "react";
import Modal from "@/components/master/Modal";
import { callApi, errMsg } from "@/components/jadwal/api";
import type { LibraryList, LibrarySongView } from "@/lib/songLibrary";
import { libraryKey, type SongCategory } from "@/lib/setlistRules";
import { CategoryChip, CategoryFilterBar, KeySelect, UsageChip, UsageList, type CategoryFilter } from "./songUi";

/** Lagu yang dipilih dari perpustakaan, siap dimasukkan ke daftar acara. Chord yang dipilih hanya berupa rujukan; tautannya tidak dikirim ke klien. */
export type PickedSong = {
  libraryId: string; title: string; artist: string; youtubeUrl: string; arrangement: string[]; songKey: string; category: SongCategory; hymnCode: string;
  chords: { libraryChordId: string; instrument: string }[];
};

type Sel = { key: string; chordIds: string[]; chordsTouched: boolean };
const pre = (s: LibrarySongView, key: string) => (key ? s.chords.filter((c) => c.songKey === key).map((c) => c.id) : []);

/**
 * "Ambil dari perpustakaan": cari lagu, pilih beberapa sekaligus, tentukan nada dasar untuk acara ini, lalu pilih chord yang mau dipakai.
 * Chord tidak ikut otomatis karena nada dasarnya bisa berbeda tiap acara: yang bernada sama sudah dicentang, sisanya boleh dipilih sendiri
 * atau dibuat baru di daftar.
 */
export default function LibraryPicker({ inList, onPick, onClose }: { inList: string[]; onPick: (songs: PickedSong[]) => void; onClose: () => void }) {
  const [data, setData] = useState<LibraryList | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<CategoryFilter>("all");
  const [sel, setSel] = useState<Record<string, Sel>>({});
  const [openUse, setOpenUse] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void callApi("GET", "/api/v1/library/songs").then((r) => { if (!live) return; if (r.ok) { const d = r.data as LibraryList; setData({ ...d, songs: d.songs.filter((x) => x.status === "APPROVED") }); } else setErr(errMsg(r.data)); });
    return () => { live = false; };
  }, []);

  const taken = useMemo(() => new Set(inList), [inList]);
  const list = useMemo(() => {
    const n = libraryKey(q);
    return (data?.songs ?? []).filter((s) => (cat === "all" || s.category === cat) && (!n || libraryKey(s.title).includes(n) || libraryKey(s.artist).includes(n) || libraryKey(s.hymnCode).includes(n)));
  }, [data, q, cat]);
  const chosen = (data?.songs ?? []).filter((s) => sel[s.id]);

  const toggle = (s: LibrarySongView) => setSel((o) => {
    const n = { ...o };
    if (n[s.id]) delete n[s.id]; else n[s.id] = { key: s.defaultKey, chordIds: pre(s, s.defaultKey), chordsTouched: false };
    return n;
  });
  const setKey = (s: LibrarySongView, key: string) => setSel((o) => ({ ...o, [s.id]: { ...o[s.id]!, key, chordIds: o[s.id]!.chordsTouched ? o[s.id]!.chordIds : pre(s, key) } }));
  const toggleChord = (s: LibrarySongView, id: string) => setSel((o) => {
    const cur = o[s.id]!;
    return { ...o, [s.id]: { ...cur, chordsTouched: true, chordIds: cur.chordIds.includes(id) ? cur.chordIds.filter((x) => x !== id) : [...cur.chordIds, id] } };
  });

  const confirm = () => onPick(chosen.map((s) => {
    const c = sel[s.id]!;
    return { libraryId: s.id, title: s.title, artist: s.artist, youtubeUrl: s.youtubeUrl, arrangement: s.arrangement, songKey: c.key, category: s.category, hymnCode: s.hymnCode, chords: s.chords.filter((x) => c.chordIds.includes(x.id)).map((x) => ({ libraryChordId: x.id, instrument: x.instrument })) };
  }));

  return (
    <Modal title="Ambil dari perpustakaan" wide onClose={onClose}
      footer={<>
        <span className="mr-auto text-xs font-semibold text-[var(--ink-2)]">{chosen.length ? `${chosen.length} lagu dipilih` : "Belum ada yang dipilih"}</span>
        <button type="button" onClick={onClose} className="h-11 rounded-xl border border-[#D0D3E8] bg-white px-4 text-sm font-bold text-[var(--primary-ink)]">Batal</button>
        <button type="button" disabled={!chosen.length} onClick={confirm} className="h-11 rounded-xl bg-[var(--primary)] px-5 text-sm font-bold text-white disabled:opacity-50">{chosen.length ? `Tambahkan ${chosen.length} lagu` : "Tambahkan"}</button>
      </>}>
      <div className="flex flex-col gap-3.5">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari judul atau penyanyi" aria-label="Cari lagu" autoFocus
          className="h-11 w-full rounded-xl border border-[var(--line)] bg-white px-3.5 text-sm font-semibold outline-none focus:border-[var(--primary)]" />
        <CategoryFilterBar value={cat} onChange={setCat} />
        {err && <p role="alert" className="m-0 rounded-xl bg-[#FFF5F5] px-3.5 py-2.5 text-sm font-semibold text-[#9B1C1C]">{err}</p>}
        {!data && !err && <p className="m-0 py-6 text-center text-sm font-semibold text-[var(--ink-2)]" role="status">Memuat perpustakaan…</p>}
        {data && data.songs.length === 0 && <p className="m-0 rounded-xl bg-[var(--bg)] p-4 text-center text-sm font-semibold text-[var(--ink-2)]">Perpustakaan masih kosong. Lagu yang Anda simpan di daftar acara masuk ke sini otomatis.</p>}
        {data && data.songs.length > 0 && list.length === 0 && <p className="m-0 py-4 text-center text-sm font-semibold text-[var(--ink-2)]">{q ? <>Tidak ada lagu yang cocok dengan "{q}".</> : "Tidak ada lagu pada kategori ini."}</p>}
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {list.map((s) => {
            const on = !!sel[s.id], disabled = taken.has(s.id);
            const c = sel[s.id];
            return (
              <li key={s.id} className={`rounded-2xl border p-3 ${on ? "border-[var(--primary)] bg-[var(--primary-soft)]/40" : "border-[var(--line)] bg-white"} ${disabled ? "opacity-60" : ""}`}>
                <label className="flex cursor-pointer items-start gap-3">
                  <input type="checkbox" className="mt-0.5 size-[18px] flex-none accent-[var(--primary)]" checked={on} disabled={disabled} onChange={() => toggle(s)} aria-label={`Pilih ${s.title}`} />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex flex-wrap items-baseline gap-x-2"><b className="text-sm">{s.title}</b>{s.artist && <span className="text-[13px] font-semibold text-[var(--ink-2)]">{s.artist}</span>}</span>
                    <span className="flex flex-wrap items-center gap-1.5 text-[11.5px] font-bold">
                      <CategoryChip value={s.category} code={s.hymnCode} />
                      {s.defaultKey && <span className="rounded-full bg-white px-2 py-0.5 text-[var(--primary-ink)]">Nada {s.defaultKey}</span>}
                      {s.chords.length > 0 && <span className="rounded-full bg-white px-2 py-0.5 text-[var(--ink-2)]">{s.chords.length} chord</span>}
                      {disabled && <span className="rounded-full bg-[var(--bg)] px-2 py-0.5 text-[var(--ink-2)]">Sudah di daftar ini</span>}
                    </span>
                  </span>
                </label>
                <div className="mt-2 pl-[30px]">
                  <UsageChip usage={s.usage} open={openUse === s.id} onClick={() => setOpenUse(openUse === s.id ? null : s.id)} />
                  {openUse === s.id && <div className="mt-2"><UsageList songId={s.id} /></div>}
                </div>
                {on && c && (
                  <div className="mt-3 flex flex-col gap-2.5 border-t border-[var(--line)] pt-3 pl-[30px]">
                    <label className="flex max-w-[260px] flex-col gap-1"><span className="text-[12px] font-bold text-[var(--ink-2)]">Nada dasar untuk acara ini</span>
                      <KeySelect value={c.key} onChange={(k) => setKey(s, k)} /></label>
                    {s.chords.length > 0 ? (
                      <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
                        <legend className="mb-1 p-0 text-[12px] font-bold text-[var(--ink-2)]">Chord yang dipakai <span className="font-medium">(boleh tidak dipilih, lalu buat chord baru di daftar)</span></legend>
                        {s.chords.map((ch) => (
                          <label key={ch.id} className="flex items-center gap-2.5 text-[13px] font-semibold">
                            <input type="checkbox" className="size-[17px] accent-[var(--primary)]" checked={c.chordIds.includes(ch.id)} onChange={() => toggleChord(s, ch.id)} />
                            {ch.instrument}
                            <span className={`rounded-md px-1.5 text-[11px] font-bold ${ch.songKey && ch.songKey === c.key ? "bg-[#E3F3E7] text-[#1B6B34]" : "bg-white text-[var(--ink-2)]"}`}>{ch.songKey ? `Nada ${ch.songKey}${ch.songKey === c.key ? " · sama" : ""}` : "Nada belum dicatat"}</span>
                          </label>
                        ))}
                      </fieldset>
                    ) : <p className="m-0 text-xs font-semibold text-[var(--ink-2)]">Belum ada chord tersimpan untuk lagu ini.</p>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </Modal>
  );
}
