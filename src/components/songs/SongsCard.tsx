"use client";

import { useEffect, useState } from "react";
import type { SetlistView } from "@/lib/setlist";
import { dayShort, hm } from "@/lib/ui";
import SetlistSheet from "./SetlistSheet";
import { CategoryChip } from "./songUi";
import { medleyNumbering } from "@/lib/setlistRules";
import { callApi } from "@/components/jadwal/api";

const seenKey = (eventId: string) => `lagu-dilihat:${eventId}`;
const readSeen = (eventId: string): string | null => { try { return localStorage.getItem(seenKey(eventId)); } catch { return null; } };
const writeSeen = (eventId: string, v: string) => { try { localStorage.setItem(seenKey(eventId), v); } catch { /* penyimpanan peramban dimatikan */ } };

const fmtEdit = (iso: string) => `${dayShort(new Date(iso))} ${hm(iso)}`;

/**
 * Daftar lagu satu ibadah untuk dibaca: urutan, alur tiap lagu, tombol YouTube, dan chord PDF (yang untuk posisi saya paling menonjol).
 * Untuk PIC dan Penjadwal ada tombol "Atur lagu". `songs` null = tidak ada yang ditampilkan.
 */
export default function SongsCard({ songs: initial, eventTitle, startsAt }: { songs: SetlistView | null | undefined; eventTitle: string; startsAt: string }) {
  const [view, setView] = useState<SetlistView | null>(initial ?? null);
  const [edit, setEdit] = useState<false | "live" | "proposal">(false);
  // penanda "Baru" atau "Diperbarui" untuk pembaca: dibandingkan dengan versi yang terakhir saya lihat, dibaca sekali saat dibuka
  const [badge] = useState(() => {
    if (!initial || initial.canWrite || !initial.version) return "";
    const seen = readSeen(initial.eventId);
    return seen === null ? "Baru" : seen !== initial.version ? "Diperbarui" : "";
  });
  useEffect(() => { setView(initial ?? null); }, [initial]);
  useEffect(() => {
    const v = view;
    return () => { if (v?.version) writeSeen(v.eventId, v.version); };
  }, [view]);
  if (!view) return null;
  const refresh = async () => {
    const r = await callApi("GET", `/api/v1/events/${view.eventId}/songs`);
    if (r.ok && r.data.songs) setView(r.data.songs as SetlistView);
  };

  const numbering = medleyNumbering(view.songs); // lanjutan medley tidak bernomor baru
  const mayEdit = view.canWrite;
  const prop = view.proposal;
  // Liturgos/WL: menyusun usulan; Penjadwal: meninjau usulan yang diajukan
  const mayPropose = view.canPropose;
  const mayReview = view.canWrite && view.canSeeLinks && !!prop && prop.status === "SUBMITTED";
  if (!mayEdit && !mayPropose && !prop && view.songs.length === 0) return null;

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        {view.status === "DRAFT" && <span className="rounded-full bg-[#FBEFD6] px-2 py-0.5 text-[11px] font-bold text-[#6F4304]" title="Pelayan belum bisa melihat daftar ini">Draf · belum dibagikan</span>}
        {badge && <span className="rounded-full bg-[var(--primary)] px-2 py-0.5 text-[11px] font-bold text-white">{badge}</span>}
        {view.exists && view.editedAt && <span className="text-xs font-semibold text-[var(--ink-2)]">Diubah {fmtEdit(view.editedAt)}{view.editedBy ? ` · ${view.editedBy}` : ""}</span>}
        <span className="flex-1" />
        {mayEdit && (
          <button type="button" onClick={() => setEdit("live")} className="h-9 rounded-xl bg-[var(--primary)] px-3.5 text-[13px] font-extrabold text-white hover:brightness-110">
            {view.songs.length ? "Atur lagu" : "＋ Atur lagu"}
          </button>
        )}
      </div>

      {(mayPropose || prop) && (
        <div className={`flex flex-wrap items-center gap-2.5 rounded-xl border p-3 ${prop?.status === "RETURNED" ? "border-[#EAD9AE] bg-[#FFFBF0]" : "border-[var(--line)] bg-[var(--bg)]"}`}>
          <div className="min-w-0 flex-1 text-[13px] font-semibold leading-relaxed text-[var(--ink-2)]">
            {!prop ? <>Anda bertugas sebagai Liturgos/WL di ibadah ini. Susun lagunya lalu ajukan ke Penjadwal; daftar baru terbit ke pelayan setelah disetujui.</>
              : prop.status === "SUBMITTED" ? <><b className="text-[var(--ink)]">Usulan lagu menunggu persetujuan</b>{prop.submittedBy ? ` · diajukan ${prop.submittedBy}` : ""}{prop.submittedAt ? ` · ${fmtEdit(prop.submittedAt)}` : ""} ({prop.songs} lagu)</>
              : prop.status === "RETURNED" ? <><b className="text-[#6F4304]">Usulan dikembalikan</b>{prop.reviewNote ? <>: {prop.reviewNote}</> : ". Perbaiki lalu ajukan ulang."}</>
              : <><b className="text-[var(--ink)]">Usulan lagu masih draf</b>{mayPropose ? ". Ajukan ke Penjadwal bila sudah siap." : ": Liturgos/WL belum mengajukannya."} ({prop.songs} lagu)</>}
          </div>
          {mayPropose && <button type="button" onClick={() => setEdit("proposal")} className="h-9 rounded-xl bg-[var(--primary)] px-3.5 text-[13px] font-extrabold text-white hover:brightness-110">{!prop ? "Susun usulan lagu" : prop.status === "SUBMITTED" ? "Lihat usulan" : "Ubah usulan"}</button>}
          {mayReview && <button type="button" onClick={() => setEdit("proposal")} className="h-9 rounded-xl bg-[var(--primary)] px-3.5 text-[13px] font-extrabold text-white hover:brightness-110">Tinjau usulan</button>}
        </div>
      )}

      {view.songs.length === 0 ? (
        <p className="m-0 rounded-xl bg-[var(--bg)] p-3 text-[13px] font-medium leading-relaxed text-[var(--ink-2)]">{mayEdit ? "Belum ada lagu. Isi urutan lagu, alur, tautan YouTube, dan chord." : "Belum ada daftar lagu yang terbit untuk pelayan."}</p>
      ) : (
        <ol className="m-0 flex list-none flex-col gap-2 p-0">
          {view.songs.map((s, i) => {
            const withs = numbering.far[i]!;
            const mine = s.chords.filter((c) => c.mine);
            const others = s.chords.filter((c) => !c.mine);
            const pdf = (id: string) => `/api/v1/events/${view.eventId}/songs/chords/${id}`;
            return (
              <li key={s.id} className="flex flex-col gap-2 rounded-xl border border-[var(--line)] bg-white p-3">
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 grid size-6 flex-none place-items-center rounded-full bg-[var(--primary-soft)] text-xs font-extrabold text-[var(--primary-ink)]">{numbering.nums[i] ?? "M"}</span>
                  <div className="min-w-0 flex-1">
                    <p className="m-0 break-words text-sm font-extrabold leading-snug">{s.title}{s.category === "HYMN" && <span className="ml-2 align-middle"><CategoryChip value="HYMN" code={s.hymnCode} /></span>}{s.medley && <span className="ml-2 align-middle rounded-full bg-[var(--gold-soft)] px-2 py-0.5 text-[11px] font-bold text-[#6F4304]">Medley</span>}</p>
                    {withs.length > 0 && <p className="m-0 text-xs font-bold text-[#6F4304]">Medley dengan lagu no. {withs.join(", ")}</p>}
                    {(s.artist || s.songKey) && <p className="m-0 flex flex-wrap items-center gap-x-2 text-xs font-semibold text-[var(--ink-2)]">{s.artist}{s.songKey && <span className="rounded-md bg-[var(--primary-soft)] px-1.5 py-px text-[11px] font-extrabold text-[var(--primary-ink)]">Nada {s.songKey}</span>}</p>}
                  </div>
                </div>
                {s.arrangement.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-1 gap-y-1 pl-[34px]" aria-label="Alur lagu">
                    {s.arrangement.map((a, k) => (
                      <span key={k} className="flex items-center gap-1">
                        {k > 0 && <span aria-hidden="true" className="text-[11px] text-[var(--ink-2)]">›</span>}
                        <span className="rounded-md bg-[var(--bg)] px-1.5 py-0.5 text-[12px] font-bold text-[#3A3F58]">{a}</span>
                      </span>
                    ))}
                  </div>
                )}
                {s.note && <p className="m-0 pl-[34px] text-[12.5px] font-semibold text-[var(--ink-2)]">{s.note}</p>}
                {(s.youtubeUrl || s.chords.length > 0) && (
                  <div className="flex flex-wrap items-center gap-1.5 pl-[34px]">
                    {mine.map((c) => (
                      <a key={c.id} href={pdf(c.id)} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3 text-[13px] font-extrabold text-[var(--primary-ink)] hover:brightness-95">
                        <span aria-hidden="true">📄</span>Chord {c.instrument === "Semua" ? "lengkap" : c.instrument}
                      </a>
                    ))}
                    {s.youtubeUrl && (
                      <a href={s.youtubeUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--line)] bg-white px-3 text-[13px] font-bold">
                        <span aria-hidden="true" className="text-[#C4302B]">▶</span>YouTube
                      </a>
                    )}
                    {others.map((c) => (
                      <a key={c.id} href={pdf(c.id)} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center rounded-lg px-2.5 text-xs font-bold text-[var(--ink-2)] underline decoration-[var(--line)] underline-offset-2 hover:text-[var(--primary-ink)]">
                        {c.instrument}
                      </a>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
      <p className="m-0 text-[11.5px] font-medium text-[var(--ink-2)]">Hanya terlihat oleh pelayan acara ini dan Penjadwal.</p>

      {edit && <SetlistSheet eventId={view.eventId} eventTitle={eventTitle} startsAt={startsAt} proposal={edit === "proposal"} onSaved={(v) => setView(v)} onRefresh={() => void refresh()} onClose={() => setEdit(false)} />}
    </div>
  );
}
