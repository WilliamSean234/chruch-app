"use client";

import { AddButton, IconButton } from "@/components/ui/Actions";
import { useEffect, useState } from "react";
import Modal from "@/components/master/Modal";
import NotifyChoice, { type NotifyOption } from "@/components/ui/NotifyChoice";
import { askConfirm } from "@/components/ui/Confirm";
import { showToast } from "@/components/ui/Toast";
import { callApi, errMsg } from "@/components/jadwal/api";
import { pairTitle } from "@/lib/announcement";
import { STAFF_AUDIENCES } from "@/lib/notifyAudience";
import { dayShort, hm } from "@/lib/ui";
import type { SetlistView } from "@/lib/setlist";
import LibraryPicker, { type PickedSong } from "./LibraryPicker";
import LibraryMatchDialog from "./LibraryMatchDialog";
import { ArrangementEditor, CategoryToggle, HymnCodeField, KeySelect } from "./songUi";
import type { SyncBody, SyncCandidate } from "@/lib/songLibrary";
import { useSortable, type DragHandleProps } from "@/lib/useSortable";
import SaveSummary, { type SummaryChange, type SummaryData, type SummaryEffect } from "@/components/ui/SaveSummary";
import { INSTRUMENTS, LIMIT, MAX_CHORDS_PER_SONG, MAX_SONGS, buildShareText, libraryKey, medleyNumbering, medleyPartners, versionParts, type SongCategory, type SongDraft } from "@/lib/setlistRules";

type DChord = { key: string; id?: string; instrument: string; custom: boolean; url: string; kept: boolean; /** chord dari perpustakaan (tautannya tidak pernah sampai ke layar) */ libraryChordId?: string };
type DSong = { key: string; id?: string; title: string; artist: string; youtubeUrl: string; arrangement: string[]; medley: boolean; /** kunci grup medley (lagu berkunci sama satu medley) */ group: string | null; note: string; songKey: string; category: SongCategory; /** kode hymn (opsional, hanya bila Hymn) */ hymnCode: string; /** lagu di perpustakaan yang sama (hanya terlihat oleh yang boleh menyusun) */ libraryId?: string | null; /** judul saat ditautkan; bila judul diubah jauh, tautannya dilepas */ linkTitle?: string; /** PROPOSED = lagu usulan yang belum resmi di perpustakaan */ libStatus?: "PROPOSED" | null; /** diusulkan sebagai versi arrangement baru dari lagu perpustakaan ini (belum disimpan) */ versionOf?: string | null; chords: DChord[]; open: boolean };

let seq = 0;
const nk = () => `k${++seq}`;
const blank = (): DSong => ({ key: nk(), title: "", artist: "", youtubeUrl: "", arrangement: [], medley: false, group: null, note: "", songKey: "", category: "NON_HYMN", hymnCode: "", chords: [], open: true });
const fromView = (v: SetlistView): DSong[] => v.songs.map((s) => ({
  key: nk(), id: s.id, title: s.title, artist: s.artist, youtubeUrl: s.youtubeUrl, arrangement: s.arrangement, medley: s.medley, group: s.medley && s.medleyGroup != null ? `g${s.medleyGroup}` : null, note: s.note, songKey: s.songKey, category: s.category, hymnCode: s.hymnCode, libraryId: s.libraryId, libStatus: s.libStatus, linkTitle: s.title, open: false,
  // pelayan penyusun (bukan Penjadwal) tidak menerima tautannya: yang lama ditandai "tersimpan" dan dikirim tanpa url
  chords: s.chords.map((c) => ({ key: nk(), id: c.id, instrument: c.instrument, custom: !(INSTRUMENTS as readonly string[]).includes(c.instrument), url: c.url ?? "", kept: c.url === undefined })),
}));
const isBlank = (s: DSong) => !s.title.trim() && !s.artist.trim() && !s.youtubeUrl.trim() && !s.note.trim() && s.arrangement.length === 0 && s.chords.length === 0;
/** Kunci grup jadi nomor 1, 2, … menurut urutan kemunculan; hanya lagu medley yang punya grup. */
const groupNumbers = (songs: DSong[]): (number | null)[] => {
  const ids = new Map<string, number>();
  return songs.map((s) => {
    if (!s.medley || !s.group) return null;
    if (!ids.has(s.group)) ids.set(s.group, ids.size + 1);
    return ids.get(s.group)!;
  });
};
/** Untuk tiap lagu: indeks lagu lain yang satu medley dengannya. */
const partnersOf = (songs: DSong[]): number[][] => { const g = groupNumbers(songs); return medleyPartners(songs.map((s, i) => ({ medley: s.medley, medleyGroup: g[i] }))); };
/** Anggota satu grup dikumpulkan berurutan, di posisi anggota pertama. */
const gather = (songs: DSong[], group: string): DSong[] => {
  const at = songs.findIndex((s) => s.group === group);
  if (at < 0) return songs;
  const mem = songs.filter((s) => s.group === group);
  const rest = songs.filter((s) => s.group !== group);
  const before = songs.slice(0, at).filter((s) => s.group !== group).length;
  return [...rest.slice(0, before), ...mem, ...rest.slice(before)];
};
const toBody = (songs: DSong[]) => { const gn = groupNumbers(songs); return songs.map((s, i) => ({
  medleyGroup: gn[i],
  id: s.id, title: s.title.trim(), artist: s.artist.trim(), youtubeUrl: s.youtubeUrl.trim(), arrangement: s.arrangement, medley: s.medley, note: s.note.trim(), songKey: s.songKey, category: s.category, hymnCode: s.category === "HYMN" ? s.hymnCode.trim() : "",
  ...(s.libraryId !== undefined ? { libraryId: s.libraryId && !s.libStatus && !s.versionOf && s.linkTitle && libraryKey(s.title) !== libraryKey(s.linkTitle) ? null : s.libraryId } : {}),
  ...(s.versionOf ? { versionOf: s.versionOf } : {}),
  chords: s.chords.map((c) => ({ id: c.id, instrument: c.instrument.trim(), url: c.url.trim() || undefined, libraryChordId: c.libraryChordId })),
})); };
const fmt = (iso: string) => `${dayShort(new Date(iso))} ${hm(iso)}`;
const field = "h-11 w-full rounded-xl border border-[var(--line)] bg-white px-3 text-sm font-semibold outline-none focus:border-[var(--primary)]";
const lbl = "text-[12px] font-bold text-[var(--ink-2)]";

/** Lembar "Atur lagu": PIC acara dan Penjadwal menyusun lagu, alur, tautan YouTube, dan chord PDF (Google Drive), lalu membagikannya ke pelayan. */
export default function SetlistSheet({ eventId, eventTitle, startsAt, proposal = false, onSaved, onRefresh, onClose }: {
  eventId: string; eventTitle: string; startsAt: string;
  /** Buka usulan lagu (Liturgos/WL menyusun; Penjadwal meninjau) alih-alih daftar yang terbit. */
  proposal?: boolean; onSaved: (v: SetlistView) => void; /** usulan berubah atau disetujui: muat ulang daftar terbit di kartu */ onRefresh?: () => void; onClose: () => void;
}) {
  const q = proposal ? "?mode=proposal" : "";
  const [view, setView] = useState<SetlistView | null>(null);
  const [songs, setSongs] = useState<DSong[]>([]);
  const sort = useSortable<HTMLDivElement>(songs.map((x) => x.key).join("|"), (from, to) => setSongs((all) => { const n = [...all]; const [x] = n.splice(from, 1); n.splice(to, 0, x!); return n; }));
  const [base, setBase] = useState("");
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [stale, setStale] = useState(false); // disimpan orang lain di sela-sela
  const [busy, setBusy] = useState(false);
  const [waText, setWaText] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnNote, setReturnNote] = useState("");
  const [pickOpen, setPickOpen] = useState(false);
  const [saveLib, setSaveLib] = useState(!proposal); // masukkan lagu baru ke perpustakaan setelah disimpan
  const [match, setMatch] = useState<{ items: SyncCandidate[]; resolve: (r: SyncBody["items"] | null) => void } | null>(null);
  const [matchBusy, setMatchBusy] = useState(false);
  const [summary, setSummary] = useState<{ data: SummaryData; resolve: (ok: boolean) => void } | null>(null);
  const askSummary = (data: SummaryData) => new Promise<boolean>((resolve) => setSummary({ data, resolve }));
  const closeSummary = (ok: boolean) => setSummary((cur) => { cur?.resolve(ok); return null; });

  const sig = (s: DSong[]) => JSON.stringify(toBody(s.filter((x) => !isBlank(x))));
  const load = async () => {
    setLoadErr(null);
    const r = await callApi("GET", `/api/v1/events/${eventId}/songs${q}`);
    const v = r.ok ? (r.data.songs as SetlistView | null) : null;
    if (!v) { setLoadErr(r.ok ? "Daftar lagu tidak bisa dibuka. Hanya PIC acara, Liturgos/WL, dan Penjadwal yang bisa menyusunnya." : errMsg(r.data)); return; }
    const s = fromView(v);
    setView(v); setSongs(s); setBase(sig(s)); setStale(false); setErr(null);
    if (v.mode === "LIVE") onSaved(v); else onRefresh?.();
  };
  useEffect(() => { void load(); }, [eventId]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = !!view && sig(songs) !== base;
  const numbering = medleyNumbering(songs.map((s, i) => ({ medley: s.medley, medleyGroup: groupNumbers(songs)[i] }))); // nomor tampil: lanjutan medley tidak bernomor baru
  const patch = (key: string, p: Partial<DSong>) => setSongs((all) => all.map((s) => (s.key === key ? { ...s, ...p } : s)));
  /** Pilih lagu pasangan medley untuk satu lagu. Yang dipilih bergabung ke grupnya (grup lain yang ikut terpilih ikut menyatu), yang dilepas keluar dari medley, dan anggotanya dirapatkan berurutan. */
  const setPartners = (key: string, partnerKeys: string[]) => setSongs((all) => {
    const me = all.find((x) => x.key === key);
    if (!me) return all;
    const chosen = new Set(partnerKeys);
    const g = me.group ?? `m${nk()}`;
    const absorbed = new Set(all.flatMap((x) => (chosen.has(x.key) && x.group && x.group !== me.group ? [x.group] : [])));
    let next = all.map((x) => {
      if (x.key === key) return { ...x, medley: true, group: chosen.size ? g : null };
      if (chosen.has(x.key)) return { ...x, medley: true, group: g };
      if (x.group && absorbed.has(x.group)) return { ...x, group: g };
      if (x.group && x.group === me.group) return { ...x, medley: false, group: null };
      return x;
    });
    // satu anggota yang tersisa sendirian bukan medley lagi
    const cnt = new Map<string, number>();
    for (const x of next) if (x.group) cnt.set(x.group, (cnt.get(x.group) ?? 0) + 1);
    next = next.map((x) => (x.group && cnt.get(x.group) === 1 ? { ...x, medley: false, group: null } : x));
    return chosen.size ? gather(next, g) : next;
  });
  /** Hapus keanggotaan medley satu lagu (dan bereskan sisa grupnya). */
  const leaveMedley = (key: string) => setSongs((all) => {
    const me = all.find((x) => x.key === key);
    const gone = all.map((x) => (x.key === key ? { ...x, medley: false, group: null } : x));
    if (!me?.group) return gone;
    const left = gone.filter((x) => x.group === me.group);
    return left.length === 1 ? gone.map((x) => (x.group === me.group ? { ...x, medley: false, group: null } : x)) : gone;
  });
  const move = (i: number, d: -1 | 1) => setSongs((all) => { const n = [...all]; const j = i + d; if (j < 0 || j >= n.length) return all; [n[i], n[j]] = [n[j]!, n[i]!]; return n; });

  const save = async (): Promise<boolean> => {
    if (!view) return false;
    const list = songs.filter((s) => !isBlank(s));
    const bad = list.findIndex((s) => !s.title.trim());
    if (bad >= 0) { setErr(`Lagu ${bad + 1} belum diberi judul.`); patch(list[bad]!.key, { open: true }); return false; }
    for (const [i, s] of list.entries()) for (const c of s.chords) if (!c.id && !c.libraryChordId && !c.url.trim()) { setErr(`Tempel tautan Google Drive untuk chord ${c.instrument || "baru"} pada lagu ${i + 1}, atau hapus barisnya.`); patch(s.key, { open: true }); return false; }
    // "Periksa sebelum menyimpan": lagu yang ditambah, diubah, dihapus, atau berpindah urutan
    const old = fromView(view);
    const sigOf = (x: DSong) => JSON.stringify(toBody([x])[0], (k, v) => (k === "id" ? undefined : v));
    const oldBy = new Map(old.map((x) => [x.id, x]));
    const changes: SummaryChange[] = [];
    const namesOf = (all: DSong[]) => new Map(all.map((x, i) => [x.id, partnersOf(all)[i]!.map((j) => all[j]!.title.trim()).join(", ")]));
    const oldMed = namesOf(old), newMed = namesOf(list);
    for (const x of list) {
      const o = x.id ? oldBy.get(x.id) : undefined;
      if (!o) changes.push({ label: "Ditambah", to: x.title.trim() });
      else if (sigOf(o) !== sigOf(x)) changes.push({ label: "Diubah", from: o.title.trim() !== x.title.trim() ? o.title.trim() : undefined, to: x.title.trim() });
      else if (oldMed.get(x.id) !== newMed.get(x.id)) changes.push({ label: "Medley", from: oldMed.get(x.id) || undefined, to: `${x.title.trim()}: ${newMed.get(x.id) ? `medley dengan ${newMed.get(x.id)}` : "bukan medley berpasangan"}` });
    }
    for (const o of old) if (!list.some((x) => x.id === o.id)) changes.push({ label: "Dihapus", to: o.title.trim() });
    const keptOld = old.filter((o) => list.some((x) => x.id === o.id)).map((o) => o.id).join();
    const keptNew = list.filter((x) => x.id && oldBy.has(x.id)).map((x) => x.id).join();
    if (keptOld !== keptNew) changes.push({ label: "Urutan", to: "Urutan lagu diubah" });
    if (changes.length > 0) {
      const shown = changes.length > 14 ? [...changes.slice(0, 14), { label: "Lainnya", to: `${changes.length - 14} perubahan lagi` }] : changes;
      const effects: SummaryEffect[] = view.services.length > 1 ? [{ tone: "info", text: `Daftar lagu ini berlaku untuk ${view.services.map((x) => x.title).join(" dan ")}.` }] : [];
      if (!(await askSummary({ title: "Periksa sebelum menyimpan", subtitle: heading, changes: shown, effects }))) return false;
    }
    setBusy(true); setErr(null);
    const r = await callApi("PUT", `/api/v1/events/${eventId}/songs${q}`, { baseVersion: view.version, songs: toBody(list) });
    setBusy(false);
    if (!r.ok) { if (r.status === 409) setStale(true); setErr(errMsg(r.data)); return false; }
    const v = r.data.songs as SetlistView;
    const s = fromView(v);
    setView(v); setSongs(s); setBase(sig(s));
    if (v.mode === "LIVE") onSaved(v); else onRefresh?.();
    showToast(r.data.changed ? (v.mode === "PROPOSAL" ? "Usulan disimpan." : "Daftar lagu disimpan.") : "Tidak ada perubahan.");
    if (saveLib && v.mode === "LIVE") await syncLibrary();
    return true;
  };

  /** Masukkan lagu acara ke perpustakaan: yang baru masuk sendiri, yang sama atau mirip ditanyakan dulu supaya tidak dobel. Kegagalan di sini tidak membatalkan simpanan. */
  const syncLibrary = async () => {
    const r = await callApi("GET", `/api/v1/events/${eventId}/songs/library`);
    if (!r.ok) return; // mis. bukan PIC atau Penjadwal: daftar tetap tersimpan
    const items = (r.data.items ?? []) as SyncCandidate[];
    const auto = items.filter((i) => i.status === "NEW").map((i) => ({ eventSongId: i.eventSongId, action: "NEW" as const, saveChords: true }));
    const ask = items.filter((i) => i.status !== "NEW");
    const chosen = ask.length ? await new Promise<SyncBody["items"] | null>((resolve) => setMatch({ items: ask, resolve })) : [];
    const all = [...auto, ...(chosen ?? [])];
    if (!all.length) return;
    setMatchBusy(true);
    const w = await callApi("POST", `/api/v1/events/${eventId}/songs/library`, { items: all });
    setMatchBusy(false); setMatch(null);
    if (!w.ok) { showToast(errMsg(w.data), "error"); return; }
    const n = (w.data.created ?? 0) as number;
    if (n || w.data.chordsAdded) showToast(`${n ? `${n} lagu baru masuk perpustakaan` : "Chord baru tersimpan di perpustakaan"}.`);
    await load();
  };
  const closeMatch = (r: SyncBody["items"] | null) => setMatch((cur) => { cur?.resolve(r); return r === null ? null : cur; });

  const addFromLibrary = (picked: PickedSong[]) => {
    const add: DSong[] = picked.map((p) => ({
      ...blank(), title: p.title, artist: p.artist, youtubeUrl: p.youtubeUrl, arrangement: p.arrangement, songKey: p.songKey, category: p.category, hymnCode: p.hymnCode, libraryId: p.libraryId, linkTitle: p.title, open: false,
      chords: p.chords.map((c) => ({ key: nk(), instrument: c.instrument, custom: false, url: "", kept: true, libraryChordId: c.libraryChordId })),
    }));
    setSongs((all) => [...all.filter((x) => !isBlank(x)), ...add].slice(0, MAX_SONGS));
    setPickOpen(false);
    showToast(`${add.length} lagu ditambahkan dari perpustakaan. Periksa lalu simpan.`);
  };

  const openShare = async () => { if (dirty && !(await save())) return; setShareOpen(true); };

  const isProp = view?.mode === "PROPOSAL";
  const reviewing = isProp && !view!.canPropose; // Penjadwal meninjau usulan Liturgos/WL
  const pstatus = view?.proposal?.status ?? null;
  const locked = isProp && !reviewing && pstatus === "SUBMITTED"; // menunggu Penjadwal: tidak bisa diubah kecuali ditarik kembali
  const proposalAction = async (body: Record<string, unknown>): Promise<boolean> => {
    setBusy(true); setErr(null);
    const r = await callApi("POST", `/api/v1/events/${eventId}/songs/proposal`, body);
    setBusy(false);
    if (!r.ok) { setErr(errMsg(r.data)); return false; }
    return true;
  };
  const submit = async () => {
    if (dirty && !(await save())) return;
    if (songs.filter((s) => !isBlank(s)).length === 0) { setErr("Isi daftar lagu dulu sebelum diajukan."); return; }
    if (!(await proposalAction({ action: "submit" }))) return;
    showToast("Usulan diajukan. Penjadwal akan memberi tahu bila disetujui atau dikembalikan.");
    await load();
  };
  const withdraw = async () => {
    if (!(await proposalAction({ action: "withdraw" }))) return;
    showToast("Usulan ditarik. Anda bisa mengubahnya lagi.");
    await load();
  };
  const sendBack = async () => {
    if (dirty && !(await save())) return;
    if (!(await proposalAction({ action: "return", note: returnNote }))) return;
    setReturnOpen(false); setReturnNote("");
    showToast("Usulan dikembalikan ke Liturgos/WL.");
    onRefresh?.(); onClose();
  };
  const openApprove = async () => { if (dirty && !(await save())) return; setShareOpen(true); };

  const heading = view ? `${pairTitle(view.services.map((s) => s.title))} · ${dayShort(new Date(view.services[0]?.startsAt ?? startsAt))}` : eventTitle;
  const openWa = () => {
    const list: SongDraft[] = songs.filter((s) => s.title.trim()).map((s) => ({ title: s.title.trim(), artist: s.artist.trim(), youtubeUrl: s.youtubeUrl.trim(), arrangement: s.arrangement, medley: s.medley, note: s.note.trim(), songKey: s.songKey, category: s.category, hymnCode: s.hymnCode.trim(), medleyGroup: groupNumbers(songs.filter((x) => x.title.trim()))[songs.filter((x) => x.title.trim()).indexOf(s)] }));
    if (!list.length) { showToast("Isi daftar lagu dulu.", "error"); return; }
    setWaText(buildShareText(heading, list));
  };
  const copyWa = async () => {
    if (waText === null) return;
    try { await navigator.clipboard.writeText(waText); showToast("Teks disalin. Tempel di grup WhatsApp."); }
    catch { showToast("Tidak bisa menyalin otomatis. Tekan lama pada teks lalu pilih Salin.", "error"); }
  };

  return (
    <>
      <Modal title={proposal ? (reviewing ? "Tinjau usulan lagu" : "Usulan lagu ibadah") : "Atur lagu ibadah"} wide dirty={dirty} onClose={onClose}
        footer={view ? <>
          <span className="mr-auto text-xs font-semibold text-[var(--ink-2)]">{dirty ? "Ada perubahan yang belum disimpan" : view.exists ? "Tersimpan" : ""}</span>
          {locked ? (
            <button type="button" className="h-11 rounded-xl border border-[#D0D3E8] bg-white px-4 text-sm font-bold text-[var(--primary-ink)] disabled:opacity-50" disabled={busy} onClick={() => void withdraw()}>Tarik kembali usulan</button>
          ) : (
            <>
              <button type="button" className="h-11 rounded-xl border border-[#D0D3E8] bg-white px-4 text-sm font-bold text-[var(--primary-ink)] disabled:opacity-50" disabled={busy || !dirty} onClick={() => void save()}>{busy ? "Menyimpan…" : "Simpan"}</button>
              {isProp && !reviewing && (
                <button type="button" className="h-11 rounded-xl bg-[var(--primary)] px-5 text-sm font-bold text-white hover:brightness-110 disabled:opacity-50" disabled={busy || songs.filter((s) => !isBlank(s)).length === 0} onClick={() => void submit()}>{pstatus === "RETURNED" ? "Ajukan ulang" : "Ajukan ke Penjadwal"}</button>
              )}
              {reviewing && pstatus === "SUBMITTED" && <>
                <button type="button" className="h-11 rounded-xl border border-[#E7C4C4] bg-white px-4 text-sm font-bold text-[#9B1C1C] disabled:opacity-50" disabled={busy} onClick={() => setReturnOpen(true)}>Kembalikan</button>
                <button type="button" className="h-11 rounded-xl bg-[var(--primary)] px-5 text-sm font-bold text-white hover:brightness-110 disabled:opacity-50" disabled={busy || songs.filter((s) => !isBlank(s)).length === 0} onClick={() => void openApprove()}>Setujui dan bagikan</button>
              </>}
              {!isProp && (
                <button type="button" className="h-11 rounded-xl bg-[var(--primary)] px-5 text-sm font-bold text-white hover:brightness-110 disabled:opacity-50" disabled={busy || (!dirty && songs.filter((s) => !isBlank(s)).length === 0)} onClick={() => void openShare()}>
                  {view.status === "SHARED" ? "Beri tahu pelayan" : "Bagikan ke pelayan"}
                </button>
              )}
            </>
          )}
        </> : undefined}>
        {loadErr ? <p role="alert" className="m-0 text-sm font-semibold text-[#9B1C1C]">{loadErr}</p> : !view ? <p className="m-0 text-sm font-semibold text-[var(--ink-2)]">Memuat…</p> : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1 rounded-xl bg-[var(--bg)] p-3 text-[12.5px] font-semibold leading-relaxed text-[var(--ink-2)]">
              <span className="text-[13px] font-extrabold text-[var(--ink)]">{view.services.length > 1 ? `${pairTitle(view.services.map((s) => s.title))} memakai satu daftar yang sama` : view.services[0]?.title}</span>
              {isProp
                ? <span>{reviewing
                  ? `Usulan dari Liturgos/WL${view.proposal?.editedBy ? ` (${view.proposal.editedBy})` : ""}. Anda boleh mengubah urutan atau lagunya, lalu setujui agar langsung terbit ke pelayan, atau kembalikan dengan catatan.`
                  : "Ini usulan Anda. Pelayan tetap melihat daftar yang sudah terbit sampai Penjadwal menyetujui usulan ini."}</span>
                : <span>{view.status === "SHARED" ? "Sudah dibagikan: pelayan acara ini bisa melihatnya." : "Masih draf: baru Anda, PIC, dan Penjadwal yang melihatnya."} Hanya pelayan yang bertugas di acara ini yang bisa melihat daftar.</span>}
              {isProp && pstatus && <span className="font-extrabold text-[var(--ink)]">{pstatus === "SUBMITTED" ? "Status: menunggu persetujuan Penjadwal" : pstatus === "RETURNED" ? "Status: dikembalikan, perbaiki lalu ajukan ulang" : reviewing ? "Status: belum diajukan oleh Liturgos/WL" : "Status: draf, belum diajukan"}</span>}
              {isProp && pstatus === "RETURNED" && view.proposal?.reviewNote && <span className="rounded-lg bg-[#FFFBF0] p-2 text-[#6F4304]">Catatan Penjadwal{view.proposal.reviewedBy ? ` (${view.proposal.reviewedBy})` : ""}: {view.proposal.reviewNote}</span>}
              {view.exists && <span>Dibuat{view.createdBy ? ` oleh ${view.createdBy}` : ""}{view.createdAt ? ` · ${fmt(view.createdAt)}` : ""}</span>}
              {view.exists && view.editedAt && <span>Terakhir diubah{view.editedBy ? ` oleh ${view.editedBy}` : ""} · {fmt(view.editedAt)}</span>}
              {view.sharedAt && <span>Dibagikan{view.sharedBy ? ` oleh ${view.sharedBy}` : ""} · {fmt(view.sharedAt)}</span>}
              {view.notifiedAt && <span>Pelayan terakhir diberi tahu{view.notifiedBy ? ` oleh ${view.notifiedBy}` : ""} · {fmt(view.notifiedAt)}{view.unnotified ? " (sudah ada perubahan sesudahnya)" : ""}</span>}
            </div>

            {stale && (
              <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-[#EAD9AE] bg-[#FFFBF0] p-3">
                <span className="min-w-0 flex-1 text-sm font-semibold text-[#6F4304]">{err}</span>
                <button type="button" className="h-10 rounded-xl border border-[#D0D3E8] bg-white px-4 text-sm font-bold text-[var(--primary-ink)]" onClick={() => void load()}>Muat ulang (perubahan di sini dibuang)</button>
              </div>
            )}

            {locked ? (
              <div className="flex flex-col gap-2.5">
                <p className="m-0 rounded-xl bg-[#FFFBF0] p-3 text-sm font-semibold leading-relaxed text-[#6F4304]">Usulan ini sudah diajukan dan sedang menunggu persetujuan Penjadwal, jadi tidak bisa diubah. Tarik kembali bila ada yang ingin diperbaiki.</p>
                <ol className="m-0 flex list-none flex-col gap-1 rounded-xl bg-white p-2.5 text-[13px]">
                  {songs.map((s, i) => <li key={s.key} className="flex flex-wrap items-baseline gap-x-2 px-1.5 py-0.5"><b className="min-w-5">{numbering.nums[i] ?? "M"}</b><span className="font-bold">{s.category === "HYMN" && s.hymnCode.trim() ? `${s.hymnCode.trim()} ` : ""}{s.title}</span>{s.artist && <span className="text-xs font-semibold text-[var(--ink-2)]">{s.artist}</span>}</li>)}
                </ol>
              </div>
            ) : (
              <>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
              <button type="button" onClick={() => setPickOpen(true)} className="col-span-2 min-h-11 whitespace-nowrap rounded-xl sm:flex-1 border border-[var(--primary)] bg-[var(--primary)] px-4 text-sm font-extrabold text-white hover:brightness-110">📚 Ambil dari perpustakaan</button>
              <button type="button" onClick={openWa} className="col-span-2 min-h-11 whitespace-nowrap rounded-xl border border-[var(--line)] bg-white px-2 text-[13px] font-extrabold sm:flex-1 sm:px-4 sm:text-sm">↗ <span className="sm:hidden">Bagikan ke WA</span><span className="hidden sm:inline">Bagikan ke WhatsApp</span></button>
            </div>

            {waText !== null && (
              <div className="flex flex-col gap-2.5 rounded-2xl border border-[var(--line)] bg-white p-3.5">
                <p className="m-0 text-[12.5px] font-semibold leading-relaxed text-[var(--ink-2)]">Untuk grup WhatsApp, termasuk pelayan yang belum punya akun. Teks boleh diubah dulu. Chord PDF tidak ikut terkirim; kirim PDF-nya terpisah seperti biasa.</p>
                <textarea value={waText} onChange={(e) => setWaText(e.target.value)} rows={10} spellCheck={false} aria-label="Teks untuk WhatsApp" className="w-full resize-y rounded-xl border border-[var(--line)] bg-white p-3 font-mono text-[13px] leading-relaxed" />
                {waText.length > 1800 && <p className="m-0 text-xs font-semibold text-[#6F4304]">Teksnya panjang. Bila WhatsApp tidak terbuka dengan lengkap, pakai "Salin teks" lalu tempel sendiri.</p>}
                <div className="flex flex-wrap gap-2">
                  <a href={`https://wa.me/?text=${encodeURIComponent(waText)}`} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center rounded-xl bg-[#1E8E4A] px-4 text-sm font-extrabold text-white hover:brightness-110">Buka WhatsApp</a>
                  <button type="button" onClick={() => void copyWa()} className="h-10 rounded-xl border border-[#D0D3E8] bg-white px-4 text-sm font-bold text-[var(--primary-ink)]">Salin teks</button>
                  <button type="button" onClick={() => setWaText(null)} className="h-10 rounded-xl px-3 text-sm font-bold text-[var(--ink-2)]">Tutup</button>
                </div>
              </div>
            )}

            <div ref={sort.ref} className="flex flex-col gap-2.5">
              {songs.length === 0 && <p className="m-0 rounded-xl bg-[var(--bg)] p-4 text-center text-sm font-semibold text-[var(--ink-2)]">Belum ada lagu. Ambil dari perpustakaan, atau tambah satu per satu.</p>}
              {songs.map((s, i) => (
                <div key={s.key} data-flip={s.key}><SongEditor drag={sort.handle(i)} n={i + 1} label={numbering.nums[i] != null ? String(numbering.nums[i]) : "M"} s={s} last={i === songs.length - 1} canSeeLinks={view.canSeeLinks} proposing={isProp}
                  others={songs.flatMap((x, j) => (x.key !== s.key ? [{ key: x.key, n: numbering.shown[j]!, title: x.title.trim() }] : []))} partners={partnersOf(songs)[i]!.map((j) => ({ key: songs[j]!.key, n: numbering.shown[j]!, title: songs[j]!.title.trim() }))}
                  onPartners={(keys) => setPartners(s.key, keys)} onLeaveMedley={() => leaveMedley(s.key)}
                  onChange={(p) => patch(s.key, p)} onUp={() => move(i, -1)} onDown={() => move(i, 1)}
                  onRemove={async () => { if (isBlank(s) || await askConfirm(`Hapus ${numbering.nums[i] != null ? `lagu ${numbering.nums[i]}` : "lanjutan medley"}${s.title.trim() ? ` "${s.title.trim()}"` : ""} dari daftar?`, { confirmLabel: "Hapus", danger: true })) setSongs((all) => all.filter((x) => x.key !== s.key)); }} /></div>
              ))}
              {songs.length < MAX_SONGS && (
                <AddButton variant="dashed" label="Tambah lagu" onClick={() => setSongs((all) => [...all, blank()])} />
              )}
            </div>

            {!isProp && <label className="flex items-start gap-2.5 text-[13px] font-semibold text-[#3A3F58]">
              <input type="checkbox" className="mt-0.5 size-[18px] flex-none accent-[var(--primary)]" checked={saveLib} onChange={(e) => setSaveLib(e.target.checked)} />
              <span>Masukkan lagu baru dan chord ke perpustakaan setelah disimpan <span className="font-medium text-[var(--ink-2)]">(lagu yang sama atau mirip akan ditanyakan dulu; medley satu judul tidak dimasukkan)</span></span>
            </label>}

              </>
            )}

            {err && !stale && <p role="alert" className="m-0 rounded-xl bg-[#FFF5F5] px-3.5 py-2.5 text-sm font-semibold text-[#9B1C1C]">{err}</p>}
          </div>
        )}
      </Modal>
      {pickOpen && <LibraryPicker inList={songs.flatMap((x) => (x.libraryId ? [x.libraryId] : []))} onPick={addFromLibrary} onClose={() => setPickOpen(false)} />}
      {match && <LibraryMatchDialog items={match.items} busy={matchBusy} onApply={(items) => closeMatch(items)} onSkip={() => { closeMatch(null); }} />}
      {summary && <SaveSummary data={summary.data} onConfirm={() => closeSummary(true)} onClose={() => closeSummary(false)} />}
      {shareOpen && view && <ShareSongs eventId={eventId} approve={reviewing} proposed={songs.flatMap((x) => (x.libStatus === "PROPOSED" && x.libraryId ? [{ libraryId: x.libraryId, title: x.title.trim(), isVersion: versionParts(x.title).n !== null }] : []))} title={pairTitle(view.services.map((s) => s.title))} onClose={() => setShareOpen(false)} onDone={async () => { setShareOpen(false); if (reviewing) { onRefresh?.(); onClose(); } else await load(); }} />}
      {returnOpen && (
        <Modal title="Kembalikan usulan" onClose={() => setReturnOpen(false)}
          footer={<>
            <button type="button" disabled={busy} onClick={() => setReturnOpen(false)} className="h-11 rounded-xl border border-[#D0D3E8] bg-white px-4 text-sm font-bold text-[var(--primary-ink)] disabled:opacity-50">Batal</button>
            <button type="button" disabled={busy} onClick={() => void sendBack()} className="h-11 rounded-xl bg-[var(--primary)] px-5 text-sm font-bold text-white disabled:opacity-50">{busy ? "Mengirim…" : "Kembalikan"}</button>
          </>}>
          <div className="flex flex-col gap-2">
            <p className="m-0 text-[13.5px] font-semibold leading-relaxed text-[var(--ink-2)]">Liturgos/WL akan diberi tahu dan bisa memperbaiki lalu mengajukan ulang. Daftar yang terbit ke pelayan tidak berubah.</p>
            <label className="flex flex-col gap-1"><span className={lbl}>Catatan untuk Liturgos/WL (opsional)</span>
              <textarea value={returnNote} onChange={(e) => setReturnNote(e.target.value)} rows={4} maxLength={500} className="w-full resize-y rounded-xl border border-[var(--line)] bg-white p-3 text-sm font-semibold" placeholder="mis. Lagu ke-3 terlalu sering dipakai bulan ini, tolong ganti." />
            </label>
            {err && <p role="alert" className="m-0 text-sm font-semibold text-[#9B1C1C]">{err}</p>}
          </div>
        </Modal>
      )}
    </>
  );
}

function SongEditor({ drag, n, label, s, last, canSeeLinks, proposing, others, partners, onPartners, onLeaveMedley, onChange, onUp, onDown, onRemove }: {
  drag: DragHandleProps; n: number; /** nomor tampil: angka, atau "M" untuk lanjutan medley (tanpa nomor baru) */ label: string; s: DSong; last: boolean; canSeeLinks: boolean; /** menyusun usulan: lagu baru dan versi arrangement baru boleh diusulkan */ proposing: boolean; others: { key: string; n: number; title: string }[]; partners: { key: string; n: number; title: string }[]; onPartners: (keys: string[]) => void; onLeaveMedley: () => void; onChange: (p: Partial<DSong>) => void; onUp: () => void; onDown: () => void; onRemove: () => void;
}) {
  const setChord = (key: string, p: Partial<DChord>) => onChange({ chords: s.chords.map((c) => (c.key === key ? { ...c, ...p } : c)) });
  const isVersion = !!s.versionOf || (s.libStatus === "PROPOSED" && versionParts(s.title).n !== null); // judul versi diberi nomor otomatis
  return (
    <section className="overflow-hidden rounded-2xl border border-[var(--line)] bg-white">
      <div className="flex items-center gap-2 bg-[#F7F8FC] px-3 py-2">
        <button type="button" aria-expanded={s.open} onClick={() => onChange({ open: !s.open })} className="flex min-h-10 min-w-0 flex-1 items-center gap-2.5 text-left">
          <span className="grid size-7 flex-none place-items-center rounded-full bg-[var(--primary-soft)] text-xs font-extrabold text-[var(--primary-ink)]" title={label === "M" ? "Lanjutan medley, tanpa nomor baru" : undefined}>{label}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-extrabold">{s.category === "HYMN" && s.hymnCode.trim() && <span className="mr-1.5 text-[11px] font-extrabold text-[#6F4304]">{s.hymnCode.trim()}</span>}{s.title.trim() || "Lagu baru"}</span>
            {(s.libStatus === "PROPOSED" || s.versionOf) && <span className="inline-block w-fit rounded-full bg-[var(--gold-soft)] px-2 py-0.5 text-[11px] font-extrabold text-[#6F4304]">{isVersion ? "Versi baru · usulan" : "Lagu baru · usulan"}</span>}
            {(s.medley || !s.open) && <span className="flex min-w-0 items-center gap-1.5">{s.medley && <span className="flex-none rounded-full bg-[var(--gold-soft)] px-2 py-0.5 text-[11px] font-bold text-[#6F4304]">Medley{partners.length ? ` + ${partners.map((p) => p.n).join(", ")}` : ""}</span>}{!s.open && <span className="min-w-0 truncate text-xs font-semibold text-[var(--ink-2)]">{[s.arrangement.length ? `${s.arrangement.length} bagian alur` : "", s.youtubeUrl.trim() ? "YouTube" : "", s.chords.length ? `${s.chords.length} chord` : ""].filter(Boolean).join(" · ") || "Belum ada alur, tautan, atau chord"}</span>}</span>}
          </span>
          <span aria-hidden="true" className={`text-[11px] text-[var(--ink-2)] transition-transform ${s.open ? "rotate-180" : ""}`}>▾</span>
        </button>
        <button type="button" tabIndex={-1} aria-hidden="true" {...drag} className="grid size-9 flex-none select-none place-items-center rounded-lg text-[15px] leading-none text-[var(--ink-2)] hover:bg-white active:cursor-grabbing">⠿</button>
        <button type="button" onClick={onUp} disabled={n === 1} aria-label={`Naikkan lagu ${n}`} className="grid size-9 place-items-center rounded-lg text-[var(--ink-2)] hover:bg-white disabled:opacity-30">▲</button>
        <button type="button" onClick={onDown} disabled={last} aria-label={`Turunkan lagu ${n}`} className="grid size-9 place-items-center rounded-lg text-[var(--ink-2)] hover:bg-white disabled:opacity-30">▼</button>
        <IconButton label={`Hapus lagu ${n}`} icon="trash" tone="danger" onClick={onRemove} />
      </div>
      {s.open && (
        <div className="flex flex-col gap-3.5 p-3.5">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_150px]">
            <label className="flex flex-col gap-1"><span className={lbl}>Judul lagu</span><input className={field} value={s.title} maxLength={LIMIT.title} disabled={isVersion} onChange={(e) => onChange({ title: e.target.value })} placeholder="mis. Judul lagu atau Medley KJ. 99" autoFocus={!s.title} /></label>
            <label className="flex flex-col gap-1"><span className={lbl}>Penyanyi (opsional)</span><input className={field} value={s.artist} maxLength={LIMIT.artist} onChange={(e) => onChange({ artist: e.target.value })} /></label>
            <label className="flex flex-col gap-1"><span className={lbl}>Nada dasar (opsional)</span><KeySelect value={s.songKey} onChange={(k) => onChange({ songKey: k })} /></label>
          </div>
          <div className="flex flex-col gap-1"><span className={lbl}>Kategori</span><CategoryToggle value={s.category} onChange={(c) => onChange({ category: c })} className="sm:max-w-[300px]" /></div>
          <HymnCodeField category={s.category} value={s.hymnCode} onChange={(hymnCode) => onChange({ hymnCode })} />
          {proposing && s.libraryId && !s.libStatus && !s.versionOf && (
            <div className="flex flex-col gap-1.5 rounded-xl bg-[var(--bg)] p-3">
              <AddButton variant="soft" label="Usul arrangement baru" className="w-fit" onClick={() => onChange({ versionOf: s.libraryId, open: true })} />
              <span className="text-xs font-medium leading-snug text-[var(--ink-2)]">Untuk lagu ini dengan alur, tautan referensi, atau nada yang berbeda dari perpustakaan. Jadi versi baru (mis. "{versionParts(s.title).base} v.02") dan masuk perpustakaan setelah Penjadwal menyetujui.</span>
            </div>
          )}
          {(s.versionOf || s.libStatus === "PROPOSED") && (
            <div className="flex flex-col gap-1.5 rounded-xl border border-[#EBD9A8] bg-[#FFFBF2] p-3 text-[12.5px] font-semibold leading-relaxed text-[#6F4304]">
              <span>{isVersion
                ? "Ini usulan versi arrangement baru. Judulnya diberi nomor versi otomatis saat disimpan, dan lagu aslinya ikut menjadi v.01 setelah disetujui. Isi tautan referensi dan alur versi barunya di bawah."
                : "Lagu ini belum ada di perpustakaan. Ia masuk perpustakaan setelah Penjadwal menyetujui usulan ini; sebelum itu hanya terlihat sebagai usulan."}</span>
              {s.versionOf && <button type="button" onClick={() => onChange({ versionOf: null })} className="h-9 w-fit rounded-lg border border-[#E7D6A6] bg-white px-3 text-[12.5px] font-bold">Batalkan versi baru</button>}
            </div>
          )}
          <label className="flex flex-col gap-1"><span className={lbl}>Tautan YouTube (referensi)</span><input className={field} value={s.youtubeUrl} inputMode="url" onChange={(e) => onChange({ youtubeUrl: e.target.value })} placeholder="https://youtu.be/…" /></label>

          <ArrangementEditor value={s.arrangement} onChange={(arrangement) => onChange({ arrangement })} />

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <label className="flex items-center gap-2 text-[13px] font-bold"><input type="checkbox" className="size-[18px] accent-[var(--primary)]" checked={s.medley} onChange={(e) => (e.target.checked ? onChange({ medley: true }) : onLeaveMedley())} />Lagu ini medley</label>
          </div>
          {s.medley && (
            <fieldset className="m-0 flex flex-col gap-2 rounded-xl border border-[#EBD9A8] bg-[#FFFBF2] p-3">
              <legend className="px-1 text-[12px] font-bold text-[#6F4304]">Medley dengan lagu apa?</legend>
              {others.filter((o) => o.title).length === 0
                ? <p className="m-0 text-[12.5px] font-semibold text-[var(--ink-2)]">Tambahkan lagu lain ke daftar dulu, lalu pilih di sini.</p>
                : (
                  <div className="flex flex-wrap gap-2">
                    {others.filter((o) => o.title).map((o) => {
                      const on = partners.some((p) => p.key === o.key);
                      return (
                        <label key={o.key} className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border px-3 text-[13px] font-bold ${on ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-ink)]" : "border-[var(--line)] bg-white"}`}>
                          <input type="checkbox" className="size-[16px] accent-[var(--primary)]" checked={on}
                            onChange={() => onPartners(on ? others.filter((x) => partners.some((p) => p.key === x.key) && x.key !== o.key).map((x) => x.key) : [...others.filter((x) => partners.some((p) => p.key === x.key)).map((x) => x.key), o.key])} />
                          <span className="min-w-0 break-words">{o.n}. {o.title}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              <p className="m-0 text-xs font-semibold text-[var(--ink-2)]">{partners.length ? "Lagu yang dipilih dirapatkan berurutan di daftar." : "Kosongkan bila judulnya sudah memuat semua lagu medley, mis. Medley KJ 99."}</p>
            </fieldset>
          )}
          <label className="flex flex-col gap-1"><span className={lbl}>Catatan untuk tim (opsional)</span><input className={field} value={s.note} maxLength={LIMIT.note} onChange={(e) => onChange({ note: e.target.value })} placeholder="mis. bait 1-2 saja, tempo pelan di akhir" /></label>

          <div className="flex flex-col gap-2 rounded-xl bg-[var(--bg)] p-3">
            <span className={lbl}>Chord PDF per instrumen</span>
            {s.chords.map((c) => (
              <div key={c.key} className="flex flex-wrap items-center gap-2">
                <select className={`${field} !h-10 !w-[120px]`} aria-label="Instrumen" value={c.custom ? "__lain" : c.instrument} onChange={(e) => (e.target.value === "__lain" ? setChord(c.key, { custom: true, instrument: "" }) : setChord(c.key, { custom: false, instrument: e.target.value }))}>
                  <option value="" disabled>Instrumen</option>
                  {INSTRUMENTS.map((i) => <option key={i} value={i}>{i === "Semua" ? "Semua (lengkap)" : i}</option>)}
                  <option value="__lain">Lainnya…</option>
                </select>
                {c.custom && <input className={`${field} !h-10 !w-[120px]`} value={c.instrument} maxLength={LIMIT.instrument} onChange={(e) => setChord(c.key, { instrument: e.target.value })} placeholder="mis. Cello" aria-label="Nama instrumen" />}
                {c.kept ? (
                  <>
                    <span className="min-w-0 flex-1 rounded-xl border border-dashed border-[var(--line)] bg-white px-3 py-2.5 text-[13px] font-semibold text-[var(--ink-2)]">{c.libraryChordId ? "✓ Chord dari perpustakaan" : <>✓ PDF terpasang{canSeeLinks ? "" : " (tautan hanya terlihat Penjadwal)"}</>}</span>
                    <IconButton label="Ganti chord" icon="swap" onClick={() => setChord(c.key, { kept: false, libraryChordId: undefined })} />
                  </>
                ) : (
                  <input className={`${field} !h-10 min-w-[200px] flex-1`} value={c.url} inputMode="url" onChange={(e) => setChord(c.key, { url: e.target.value })} placeholder="Tautan PDF dari Google Drive" aria-label="Tautan PDF Google Drive" />
                )}
                <IconButton label="Hapus chord" icon="trash" tone="danger" onClick={() => onChange({ chords: s.chords.filter((x) => x.key !== c.key) })} />
              </div>
            ))}
            {s.chords.length < MAX_CHORDS_PER_SONG && (
              <AddButton variant="chip" label="Chord instrumen" className="w-fit" onClick={() => onChange({ chords: [...s.chords, { key: nk(), instrument: "", custom: false, url: "", kept: false }] })} />
            )}
            <span className="text-xs font-medium leading-snug text-[var(--ink-2)]">Di Google Drive, buka PDF-nya, pilih Bagikan, ubah akses ke "Siapa saja yang memiliki link", lalu salin tautannya. Pelayan hanya melihat PDF-nya di aplikasi, bukan tautan Drive.</span>
          </div>
        </div>
      )}
    </section>
  );
}

type ShareInfo = { songs: number; shared: boolean; published: boolean; ended: boolean; services: { title: string; status: string }[]; notifiedAt: string | null; audiences: { audience: string; label: string; hint: string; people: number; reachable: number }[] };

/** Dialog "Bagikan ke pelayan": selalu meminta memilih siapa yang diberi tahu (atau tanpa notifikasi). */
function ShareSongs({ eventId, title, approve = false, proposed = [], onClose, onDone }: { eventId: string; title: string; /** lagu usulan di daftar ini: Penjadwal memilih mana yang masuk perpustakaan */ proposed?: { libraryId: string; title: string; isVersion: boolean }[]; /** menyetujui usulan Liturgos/WL: daftar usulan menggantikan yang terbit lalu dibagikan */ approve?: boolean; onClose: () => void; onDone: () => Promise<void> }) {
  const [info, setInfo] = useState<ShareInfo | null>(null);
  const [err, setErr] = useState<string | null>(null); // gagal memuat
  const [postErr, setPostErr] = useState<string | null>(null); // gagal membagikan
  const [busy, setBusy] = useState(false);
  const [skip, setSkip] = useState<Set<string>>(new Set()); // lagu usulan yang tidak dimasukkan ke perpustakaan
  useEffect(() => { void callApi("GET", `/api/v1/events/${eventId}/songs/share`).then((r) => (r.ok ? setInfo(r.data as ShareInfo) : setErr(errMsg(r.data)))); }, [eventId]);

  const audienceList: { value: string; label: string; hint: string }[] = info?.audiences.length ? info.audiences.map((a) => ({ value: a.audience, label: a.label, hint: a.hint })) : [...STAFF_AUDIENCES];
  const options: NotifyOption[] = [
    ...audienceList.map((a) => {
      const c = info?.audiences.find((x) => x.audience === a.value);
      const none = !c || c.people === 0;
      return { value: a.value, label: a.label, hint: a.hint, meta: none ? "Belum ada yang terjadwal" : `${c.people} orang · ${c.reachable} sudah mengaktifkan notifikasi`, disabled: none };
    }),
    { value: "NONE", label: "Tanpa notifikasi", hint: "Daftar langsung terlihat di aplikasi oleh pelayan acara ini, tetapi tidak ada yang dikabari. Cocok bila Anda sudah memberi tahu lewat grup WhatsApp." },
  ];
  const blocked = err ? err : !info ? null : !info.published ? "Acara ini belum terbit. Terbitkan jadwalnya dulu; pelayan baru bisa melihat daftar lagu setelah acaranya terbit." : info.songs === 0 && !approve ? "Isi dan simpan daftar lagu dulu." : info.ended ? "Acara ini sudah selesai, jadi tidak ada yang perlu dikabari." : null;

  const go = async (audience: string) => {
    setBusy(true); setPostErr(null);
    const r = await (approve ? callApi("POST", `/api/v1/events/${eventId}/songs/proposal`, { action: "approve", audience, rejectLibrary: [...skip] }) : callApi("POST", `/api/v1/events/${eventId}/songs/share`, { audience }));
    setBusy(false);
    if (!r.ok) { setPostErr(errMsg(r.data)); return; }
    const d = (approve ? { result: (r.data as { shared?: { result: unknown } }).shared?.result ?? null } : r.data) as { result: { total: number; sent: number; noAccount: number; noDevice: number; off: number; failed: number } | null };
    if (!d.result) showToast("Daftar lagu dibagikan ke pelayan acara ini, tanpa notifikasi.");
    else {
      const skipped = d.result.noAccount + d.result.noDevice + d.result.off;
      showToast(`Daftar lagu dibagikan. Notifikasi terkirim ke ${d.result.sent} dari ${d.result.total} orang.${skipped ? ` ${skipped} orang belum bisa dijangkau (belum punya akun, belum mengaktifkan notifikasi, atau mematikan pesan ini).` : ""}${d.result.failed ? ` ${d.result.failed} gagal terkirim.` : ""}`, d.result.sent > 0 ? "success" : "error");
    }
    await onDone();
  };

  return (
    <NotifyChoice title={approve ? "Setujui dan bagikan" : info?.shared ? "Beri tahu pelayan" : "Bagikan ke pelayan"} options={options} blocked={blocked} busy={busy || (!info && !err)} error={postErr}
      lead={<>
        {approve && proposed.length > 0 && (
          <fieldset className="m-0 mb-2 flex flex-col gap-1.5 rounded-xl border border-[#EBD9A8] bg-[#FFFBF2] p-3">
            <legend className="px-1 text-[12.5px] font-extrabold text-[#6F4304]">Masuk perpustakaan lagu</legend>
            <p className="m-0 text-xs font-semibold leading-snug text-[#6F4304]">Lagu di bawah belum resmi ada di perpustakaan. Yang dicentang menjadi resmi bersama usulan ini; yang tidak dicentang tetap dipakai di daftar acara ini saja.</p>
            {proposed.map((x) => (
              <label key={x.libraryId} className="flex items-start gap-2.5 text-[13px] font-bold text-[var(--ink)]">
                <input type="checkbox" className="mt-0.5 size-[18px] flex-none accent-[var(--primary)]" checked={!skip.has(x.libraryId)}
                  onChange={() => setSkip((o) => { const n = new Set(o); if (n.has(x.libraryId)) n.delete(x.libraryId); else n.add(x.libraryId); return n; })} />
                <span className="min-w-0 break-words">{x.title}<span className="ml-1.5 text-[11px] font-extrabold text-[#6F4304]">{x.isVersion ? "versi baru" : "lagu baru"}</span></span>
              </label>
            ))}
          </fieldset>
        )}
        <p className="m-0">{info?.shared ? <>Daftar lagu <b>{title}</b> sudah dibagikan. Pilih siapa yang dikabari tentang perubahannya.</> : <>Daftar lagu <b>{title}</b> akan terlihat oleh pelayan yang bertugas di acara ini. Pilih siapa yang diberi notifikasi.</>}</p>
        {info?.notifiedAt && <p className="m-0 mt-1 text-xs font-semibold">Terakhir diberi tahu: {fmt(info.notifiedAt)}</p>}
      </>}
      confirmLabel={(v) => (v === "NONE" ? "Bagikan tanpa notifikasi" : "Bagikan dan beri tahu")}
      onConfirm={(v) => void go(v)} onClose={onClose} />
  );
}
