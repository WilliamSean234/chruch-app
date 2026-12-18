"use client";

import OnlineInfo, { type OnlineDto } from "@/components/online/OnlineInfo";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { seatSections, type SeatLite, type TeamLite } from "@/lib/seatSections";
import type { RehearsalEvent } from "@/lib/scheduleRows";
import SwapRequestSection, { type SwapState } from "./SwapRequestSection";
import AlertSection from "./AlertSection";
import SongsCard from "@/components/songs/SongsCard";
import RehearsalTab, { iAmInSession, REH_BASE, REH_PILL, teamTone } from "@/components/calendar/RehearsalTab";
import type { SetlistView } from "@/lib/setlist";
import type { AlertKind } from "@/lib/alertOptions";
import { dayLong, hm, STATUS_LABEL } from "@/lib/ui";

type Detail = {
  id: string; number: string; title: string; status: string; startsAt: string; endsAt: string; room: { name: string };
  theme?: string | null; padus?: string | null; bandMode?: "BAND" | "NO_BAND"; online?: OnlineDto | null;
  teams: TeamLite[]; seats: SeatLite[];
  rehearsals: { id: string; seq: number; startsAt: string; endsAt: string; room: { name: string }; note: string | null; participantIds?: string[]; teamLabel?: string }[];
  pair?: { id: string; title: string } | null;
  /** Daftar lagu: hanya ada bila saya pelayan acara ini, PIC, atau Penjadwal. */
  songs?: SetlistView | null;
};

export type DialogTarget = {
  eventId: string; title: string; kind: "SERVICE" | "REHEARSAL"; startsAt: string; endsAt: string; room: string; status: string; canAttend: boolean;
  /** Acara yang memakai sesi ini. Untuk ibadah: acaranya sendiri. */
  events: RehearsalEvent[];
  /** Hanya baris ibadah milik sendiri: kursinya, boleh tidaknya minta pengganti, dan status permintaan terakhir. */
  assignmentId?: string; role?: string; canSwap?: boolean; swap?: SwapState;
  /** Hanya latihan: tim yang berlatih (kosong = semua tim), serta catatan hasil latihan dan boleh tidaknya saya menulisnya (Penjadwal atau PIC tim). */
  session?: { id: string; teamLabel: string; participantIds: string[]; resultNote: string | null; canWriteResult: boolean };
  /** Jadwal yang bisa diberi alert: jenisnya dan id sasarannya (acara, atau sesi latihan). */
  alert?: { kind: AlertKind; id: string };
};

type Got = { id: string; res: "ok"; d: Detail } | { id: string; res: "gone" | "error" };
const tabBtn = (on: boolean) => `h-10 flex-1 rounded-full text-[13.5px] font-bold ${on ? "bg-white text-[var(--primary-ink)] shadow-sm" : "text-[var(--ink-2)]"}`;
const sectionTitle = "text-xs font-extrabold uppercase tracking-[0.07em] text-[var(--gold-ink)]";
const get = async (id: string): Promise<Got> => {
  try {
    const r = await fetch(`/api/v1/events/${id}`, { cache: "no-store" });
    if (r.ok) return { id, res: "ok", d: (await r.json()) as Detail };
    return { id, res: r.status === 404 ? "gone" : "error" }; // 404 = masih draf (belum untuk umum) atau sudah dihapus
  } catch { return { id, res: "error" }; }
};

/**
 * Rincian satu jadwal dari daftar Jadwal saya (data yang sama dengan Kalender).
 * Ibadah: waktu, ruangan, petugas per tim. Latihan: acara yang dilatih (Ibadah Minggu 1 dan 2 bila latihannya dipakai bersama)
 * dan semua yang wajib hadir dari acara-acara itu.
 */
export default function EventDetailDialog({ target, myPersonId, initialTab, onClose }: { target: DialogTarget; myPersonId: string | null; initialTab?: "saya" | "petugas" | "lagu"; onClose: () => void }) {
  const [details, setDetails] = useState<Detail[]>([]);
  const [hidden, setHidden] = useState<RehearsalEvent[]>([]); // acara yang detailnya belum bisa dilihat (draf)
  const [state, setState] = useState<"loading" | "ok" | "gone" | "error">("loading");
  const [tab, setTab] = useState<"saya" | "petugas" | "latihan" | "lagu">(initialTab ?? "saya");
  const [openT, setOpenT] = useState<Record<string, boolean>>({}); // tim yang dibuka/ditutup manual; bawaan: hanya tim saya yang terbuka
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose; // supaya efek di bawah tidak berjalan ulang (dan merebut fokus) tiap induknya tampil ulang
  const isRehearsal = target.kind === "REHEARSAL";

  useEffect(() => {
    let live = true;
    setState("loading"); setDetails([]); setHidden([]);
    (async () => {
      const ids = isRehearsal ? target.events.map((e) => e.id) : [target.eventId];
      let all = await Promise.all(ids.map(get));
      if (isRehearsal) {
        // Latihan yang diikuti lewat satu acara bisa dipakai bersama acara pasangannya (jam dan ruangan sama): ikutkan bila memang sama.
        const pair = all.flatMap((x) => (x.res === "ok" ? [x.d.pair] : []))[0];
        if (pair && !ids.includes(pair.id)) {
          const p = await get(pair.id);
          if (p.res === "ok" && p.d.rehearsals.some((r) => r.startsAt === target.startsAt && r.endsAt === target.endsAt && r.room.name === target.room)) all = [...all, p];
        }
      }
      if (!live) return;
      const ok = all.flatMap((x) => (x.res === "ok" ? [x.d] : []));
      const gone = target.events.filter((e) => all.some((x) => x.id === e.id && x.res === "gone"));
      setDetails(ok); setHidden(gone);
      setState(ok.length ? "ok" : all.every((x) => x.res === "error") ? "error" : "gone");
    })();
    return () => { live = false; };
  }, [target, isRehearsal]);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCloseRef.current(); };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = ""; opener?.focus?.(); };
  }, []);

  // Petugas per tim, gabungan semua acara; orang yang sama di kursi yang sama (mis. Bass di Minggu 1 dan 2) hanya satu baris.
  const sections = useMemo(() => {
    const by = new Map<string, { title: string; seats: (SeatLite & { k: string })[] }>();
    const seen = new Set<string>();
    for (const d of details) {
      const seatsHere = isRehearsal && target.session ? d.seats.filter((x) => target.session!.participantIds.includes(x.id)) : d.seats; // latihan: hanya peserta wajib sesi itu
      for (const s of seatSections(d.teams, seatsHere, false)) {
        const g = by.get(s.title) ?? { title: s.title, seats: [] };
        for (const seat of s.seats) {
          const k = `${s.title}|${seat.label}|${seat.person?.id}`;
          if (seen.has(k)) continue;
          seen.add(k);
          g.seats.push({ ...seat, k });
        }
        by.set(s.title, g);
      }
    }
    return [...by.values()];
  }, [details, isRehearsal, target.session]);

  const forEvents = useMemo(() => {
    const rows = [
      ...details.map((d) => ({ id: d.id, title: d.title, startsAt: d.startsAt, endsAt: d.endsAt, room: d.room.name, draft: d.status === "DRAFT" })),
      ...hidden.map((e) => ({ id: e.id, title: e.title, startsAt: e.startsAt, endsAt: e.endsAt, room: "", draft: true })),
    ];
    return rows.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  }, [details, hidden]);

  const st = STATUS_LABEL[target.status] ?? STATUS_LABEL.DRAFT;
  const first = details[0];
  const single = details.length === 1;
  const isMe = (seat: SeatLite) => !!myPersonId && seat.person?.id === myPersonId;
  const d0RehOf = (d: { rehearsals: { participantIds?: string[] }[] }, seatId: string) => d.rehearsals.some((r) => r.participantIds?.includes(seatId)); // kursi ini wajib hadir di salah satu sesi latihan
  const d0Reh = (seatId: string) => details.some((d) => d0RehOf(d, seatId));
  const mine = sections.flatMap((g) => g.seats.filter(isMe).map((seat) => ({ team: g.title, label: seat.label, req: d0Reh(seat.id) })));
  const showSongs = !isRehearsal && single && !!first?.songs && first.status !== "CANCELLED";
  const hasTabs = !isRehearsal && single;
  const hasReh = hasTabs && !!first && first.rehearsals.length > 0;
  const avail: ("saya" | "petugas" | "latihan" | "lagu")[] = hasTabs ? [...(mine.length > 0 ? (["saya"] as const) : []), "petugas", ...(hasReh ? (["latihan"] as const) : []), ...(showSongs ? (["lagu"] as const) : [])] : ["petugas"];
  const view = avail.includes(tab) ? tab : avail[0]!;
  const teamOpen = (g: { title: string; seats: SeatLite[] }) => openT[g.title] ?? (g.seats.some(isMe) || sections.length === 1);
  const myReh = hasReh && first ? first.rehearsals.filter((r) => iAmInSession(r, first.seats, myPersonId)) : [];

  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-[#171a2c]/45 p-4 backdrop-blur-[2px]" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="evd-title"
        className="flex max-h-[88vh] w-full max-w-[480px] flex-col gap-4 overflow-y-auto rounded-[22px] border border-[var(--line)] bg-white p-6 shadow-[0_24px_60px_-20px_rgba(30,34,90,0.5)]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 id="evd-title" className="m-0 text-lg font-extrabold leading-snug">{target.title}</h2>
            <p className="m-0 text-sm font-semibold text-[var(--ink-2)]">{dayLong(target.startsAt)}</p>
            <p className="m-0 text-sm font-semibold text-[var(--ink-2)]">{hm(target.startsAt)}–{hm(target.endsAt)} · {target.room}</p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Tutup"
            className="grid size-9 flex-none place-items-center rounded-full text-[var(--ink-2)] hover:bg-[var(--bg)]">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="whitespace-nowrap rounded-full px-2.5 py-[3px] text-xs font-bold" style={{ background: st.bg, color: st.fg }}>{st.text}</span>
          {!isRehearsal && first && <span className="text-xs font-semibold text-[var(--ink-2)]">{first.number}</span>}
          {!isRehearsal && first?.bandMode === "NO_BAND" && <span className="whitespace-nowrap rounded-full bg-[var(--gold-soft)] px-2.5 py-[3px] text-xs font-bold text-[#6F4304]">No Band</span>}
        </div>

        {!isRehearsal && single && <OnlineInfo online={first?.online} />}

        {state === "loading" && <p className="m-0 py-4 text-center text-sm font-semibold text-[var(--ink-2)]" role="status">Memuat petugas…</p>}
        {state === "gone" && <p className="m-0 rounded-xl bg-[var(--bg)] p-3.5 text-sm font-semibold text-[var(--ink-2)]">Daftar petugas belum bisa dilihat karena jadwal ini masih draf. Setelah diterbitkan Penjadwal, daftarnya muncul di sini.</p>}
        {state === "error" && <p role="alert" className="m-0 rounded-xl bg-[#FFF5F5] p-3.5 text-sm font-semibold text-[#9B1C1C]">Gagal memuat petugas. Tutup lalu coba lagi.</p>}

        {state === "ok" && first && (
          <>
            {isRehearsal && forEvents.length > 0 && (
              <div className="flex flex-col gap-2 rounded-xl bg-[var(--bg)] p-3">
                <span className="text-[11.5px] font-semibold text-[var(--ink-2)]">Latihan untuk acara</span>
                {forEvents.map((e) => (
                  <div key={e.id} className="flex flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-2 text-sm font-extrabold">{e.title}{e.draft && <span className="rounded-full bg-[#FBEFD6] px-2 py-0.5 text-[11px] font-bold text-[#6F4304]">Draf</span>}</span>
                    <span className="text-[13px] font-semibold text-[var(--ink-2)]">{dayLong(e.startsAt)}, {hm(e.startsAt)}–{hm(e.endsAt)}{e.room ? ` · ${e.room}` : ""}</span>
                  </div>
                ))}
              </div>
            )}

            {hasTabs && avail.length > 1 && (
              <div role="tablist" aria-label="Bagian rincian" className="flex gap-1 rounded-full bg-[var(--bg)] p-1">
                {avail.map((k) => (
                  <button key={k} role="tab" type="button" aria-selected={view === k} onClick={() => setTab(k)} className={tabBtn(view === k)}>
                    {k === "saya" ? "Saya" : k === "petugas" ? "Petugas" : k === "latihan" ? `Latihan${(first?.rehearsals.length ?? 0) > 1 ? ` · ${first!.rehearsals.length}` : ""}` : "Lagu"}
                  </button>
                ))}
              </div>
            )}

            {/* Saya: posisi dan latihan saya, lalu tema */}
            {hasTabs && view === "saya" && (
              <>
                <div className="flex flex-col gap-1.5 rounded-xl bg-[var(--primary-soft)] p-3.5">
                  <span className="text-[11px] font-extrabold uppercase tracking-[0.07em] text-[var(--primary-ink)]">Posisi saya</span>
                  {mine.map((m, i) => <span key={i} className="flex flex-wrap items-center gap-2 text-[15px] font-extrabold text-[var(--primary-ink)]"><span>{m.label}<span className="font-semibold"> · {m.team}</span></span>{m.req && hasReh && <span className={REH_PILL}>Wajib latihan</span>}</span>)}
                  {myReh.length > 0 && <button type="button" onClick={() => setTab("latihan")} className="mt-1 self-start rounded-lg py-1 text-left text-[13px] font-bold text-[var(--primary-ink)] hover:underline">Latihan saya: {myReh.length} sesi · lihat jadwal ›</button>}
                </div>
              </>
            )}

            {(!isRehearsal || single) && (!hasTabs || view === "saya" || !avail.includes("saya")) && (first.theme || first.padus) && (
              <div className="flex flex-col gap-2">
                {first.theme && <div className="flex flex-col gap-0.5"><span className="text-[11.5px] font-semibold text-[var(--ink-2)]">Tema</span><span className="whitespace-pre-line break-words text-sm font-bold">{first.theme}</span></div>}
                {first.padus && <div className="flex flex-col gap-0.5"><span className="text-[11.5px] font-semibold text-[var(--ink-2)]">Padus</span><span className="break-words text-sm font-bold">{first.padus}</span></div>}
              </div>
            )}

            {hasTabs && view === "latihan" && first && <RehearsalTab sessions={first.rehearsals} seats={first.seats} teams={first.teams} myPersonId={myPersonId} />}

            {/* Lagu */}
            {showSongs && view === "lagu" && <SongsCard songs={first.songs!} eventTitle={first.title} startsAt={first.startsAt} />}

            {/* Petugas: tim saya terbuka, tim lain dilipat */}
            {view === "petugas" && (
              <>
                {isRehearsal && <p className="m-0 text-[13px] font-semibold text-[var(--ink-2)]">{target.session?.teamLabel ? `Yang wajib hadir di latihan ${target.session.teamLabel}:` : "Yang wajib hadir di latihan ini:"}</p>}
                {sections.length === 0 && <p className="m-0 text-[13px] text-[var(--ink-2)]">{isRehearsal ? "Belum ada petugas yang wajib latihan." : "Belum ada petugas yang dijadwalkan."}</p>}
                {sections.map((g) => {
                  const open = teamOpen(g);
                  const people = g.seats.filter((x) => x.person).length;
                  return (
                    <div key={g.title} className="flex flex-col gap-2">
                      <button type="button" aria-expanded={open} onClick={() => setOpenT((o) => ({ ...o, [g.title]: !open }))} className="flex w-full items-center gap-2.5 text-left">
                        <span className={sectionTitle}>{g.title}</span>
                        {g.seats.some(isMe) && <span className="whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--primary-ink)]">Saya</span>}
                        {hasReh && g.seats.some((x) => d0RehOf(first!, x.id)) && <span className={REH_BASE} style={teamTone(first!.teams, g.seats[0]!.teamTypeId)} title="Ada posisi di tim ini yang wajib latihan">Latihan</span>}
                        <span className="h-px flex-1 bg-[#E8E4D6]" />
                        <span className="whitespace-nowrap text-xs font-semibold text-[var(--ink-2)]">{people} orang <span aria-hidden="true">{open ? "▾" : "▸"}</span></span>
                      </button>
                      {open && g.seats.map((seat) => (
                        <div key={seat.k} className="flex items-center justify-between gap-3 text-sm">
                          <span className="font-medium text-[var(--ink-2)]">{seat.label}</span>
                          <span className="flex items-center gap-2 text-right font-bold">
                            {hasReh && d0RehOf(first!, seat.id) && <span className={REH_BASE} style={teamTone(first!.teams, seat.teamTypeId)}>Latihan</span>}
                            {isMe(seat) && <span className="whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--primary-ink)]">Saya</span>}
                            {seat.person?.name}
                            {seat.person && seat.ministryName === "Pembicara" && (
                              <span className="whitespace-nowrap rounded-full bg-[var(--gold-soft)] px-2 py-0.5 text-[11px] font-bold text-[#6F4304]" title={seat.person.originChurch ?? undefined}>{seat.person.origin === "LUAR" ? "Luar" : "Dalam"}</span>
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                  );
                })}
                {isRehearsal && hidden.length > 0 && <p className="m-0 text-xs font-medium text-[var(--ink-2)]">Petugas {hidden.map((e) => e.title).join(", ")} baru terlihat setelah acaranya diterbitkan.</p>}
              </>
            )}

            {isRehearsal && target.session && <ResultNote key={target.session.id} session={target.session} />}
          </>
        )}

        {target.alert && target.status === "PUBLISHED" && <AlertSection kind={target.alert.kind} targetId={target.alert.id} />}

        {target.kind === "SERVICE" && target.assignmentId && (target.canSwap || target.swap) && (
          <SwapRequestSection assignmentId={target.assignmentId} role={target.role ?? "pelayan"} canSwap={!!target.canSwap} swap={target.swap ?? null} />
        )}

        {target.canAttend && <Link href={`/hadir/${target.eventId}`} className="flex h-11 items-center justify-center rounded-xl bg-[var(--primary)] px-4 text-sm font-extrabold text-white hover:brightness-110">Isi kehadiran</Link>}
      </div>
    </div>
  );
}

/** Catatan hasil latihan (mis. "tempo drum masih kabur"): semua peserta sesi membacanya; Penjadwal dan PIC tim yang berlatih bisa menulisnya. */
function ResultNote({ session }: { session: NonNullable<DialogTarget["session"]> }) {
  const [saved, setSaved] = useState<string | null>(session.resultNote);
  const [text, setText] = useState<string | null>(null); // null = tidak sedang menulis
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    if (text === null) return;
    setBusy(true); setErr("");
    try {
      const r = await fetch(`/api/v1/rehearsals/${session.id}/result`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ note: text }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j?.error?.message ?? "Gagal menyimpan catatan."); return; }
      setSaved(j.resultNote ?? null); setText(null);
    } catch { setErr("Gagal menyimpan catatan."); } finally { setBusy(false); }
  };
  if (!saved && !session.canWriteResult) return null;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2.5"><span className={sectionTitle}>Catatan hasil latihan</span><span className="h-px flex-1 bg-[#E8E4D6]" /></div>
      {text === null ? (
        <>
          {saved ? <p className="m-0 whitespace-pre-line break-words rounded-xl bg-[var(--bg)] p-3 text-sm font-semibold">{saved}</p> : <p className="m-0 text-[13px] text-[var(--ink-2)]">Belum ada catatan.</p>}
          {session.canWriteResult && <button type="button" onClick={() => setText(saved ?? "")} className="self-start text-[13px] font-bold text-[var(--primary-ink)] hover:underline">{saved ? "Ubah catatan" : "＋ Tulis catatan"}</button>}
        </>
      ) : (
        <>
          <textarea rows={4} maxLength={1000} autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="mis. Tempo drum masih kabur, ulangi lagu 2 sebelum ibadah"
            className="w-full rounded-xl border border-[var(--line)] bg-white px-3 py-2.5 text-sm font-medium outline-none focus:border-[var(--primary)]" />
          {err && <p role="alert" className="m-0 text-xs font-semibold text-[#9B1C1C]">{err}</p>}
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void save()} className="h-10 rounded-xl bg-[var(--primary)] px-4 text-sm font-extrabold text-white disabled:opacity-60">{busy ? "Menyimpan…" : "Simpan catatan"}</button>
            <button type="button" disabled={busy} onClick={() => { setText(null); setErr(""); }} className="h-10 rounded-xl border border-[var(--line)] px-4 text-sm font-bold">Batal</button>
          </div>
        </>
      )}
    </div>
  );
}
