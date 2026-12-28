"use client";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { AlertDialog } from "./AlertSection";
import type { AlertKind } from "@/lib/alertOptions";
import { sundayPair } from "@/lib/seatRules";
import { FilterBar, FSearch, FSelect, FToggle, FToggles, listCard } from "@/components/ui/Filters";
import Pager from "@/components/ui/Pager";
import { useClientPaging } from "@/components/ui/usePagedList";
import { hm, MONTHS, REHEARSAL_TONE, toneFor, TZ, ymd } from "@/lib/ui";
import { monthHeading } from "@/lib/seatSections";
import type { RehearsalEvent } from "@/lib/scheduleRows";
import EventDetailDialog, { type DialogTarget } from "./EventDetailDialog";
import StaffResponse, { type SeatResponse } from "./StaffResponse";
import type { SwapState } from "./SwapRequestSection";

export type ScheduleRow = {
  key: string; kind: "SERVICE" | "REHEARSAL" | "MEETING" | "COMMUNITY"; eventId: string; title: string; colorKey?: string | null; startsAt: string; endsAt: string; room: string;
  role: string; status: string; rehearsalRequired: boolean; canAttend: boolean; attendanceMode: string; note?: string;
  /** Latihan: acara yang memakai sesi ini (Ibadah Minggu 1 dan 2 bisa berbagi satu latihan). */
  events?: RehearsalEvent[];
  /** Hanya baris ibadah: kursi milik sendiri dan status permintaan penggantinya. */
  assignmentId?: string; canSwap?: boolean; swap?: SwapState;
  /** Petugas kelompoknya masih draf: tampil khusus untuk orangnya dengan pertanyaan bersedia. */
  staffDraft?: boolean; response?: SeatResponse;
  /** Hanya baris latihan: id sesinya (untuk alert). */
  sessionId?: string;
  /** Hanya baris latihan: nomor latihan menurut urutan waktu. */
  number?: number;
  /** Hanya baris latihan: tim yang berlatih; kosong = semua tim. Catatan hasil latihan dan siapa yang boleh menulisnya. */
  teamLabel?: string; rehKind?: string; participantIds?: string[]; resultNote?: string | null; canWriteResult?: boolean;
};

const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("id-ID", { timeZone: TZ, ...o }).format(new Date(iso));
const dow = (iso: string) => fmt(iso, { weekday: "short" }).replace(".", "").toUpperCase();
const dom = (iso: string) => fmt(iso, { day: "numeric" });
const mon = (iso: string) => fmt(iso, { month: "short" }).replace(".", "").toUpperCase();
const dayText = (iso: string) => fmt(iso, { weekday: "long", day: "numeric", month: "short" });

/** Penanda tanggal berbentuk lengkung, seperti di desain. */
function DateChip({ iso, bg, fg, big }: { iso: string; bg: string; fg: string; big?: boolean }) {
  return (
    <div aria-hidden="true" style={{ background: bg, color: fg }}
      className={`flex flex-none flex-col items-center justify-center leading-[1.1] ${big ? "h-[70px] w-[58px] rounded-[29px_29px_9px_9px]" : "h-14 w-[46px] rounded-[23px_23px_8px_8px]"}`}>
      <span className={`font-bold ${big ? "text-[10px] tracking-[0.06em]" : "text-[9.5px]"}`}>{dow(iso)}</span>
      <span className={`font-extrabold ${big ? "text-2xl" : "text-[19px]"}`}>{dom(iso)}</span>
      {big && <span className="text-[10px] font-bold">{mon(iso)}</span>}
    </div>
  );
}

// warna rapat, sama dengan kalender
/** Baris keterangan: peran berwarna sesuai acara, jam tebal berwarna utama, ruangan redup. */
function Meta({ roles, time, room, tone }: { roles: string[]; time: string; room: string; tone: { bg: string; fg: string } }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px]">
      {roles.map((x) => <span key={x} className="rounded-md px-1.5 py-px text-[12.5px] font-bold" style={{ background: tone.bg, color: tone.fg }}>{x}</span>)}
      <span className="font-bold text-[var(--primary-ink)]">{time}</span>
      <span className="font-medium text-[var(--ink-2)]">{room}</span>
    </span>
  );
}

const MEETING_TONE = { bg: "#f8e6dd", fg: "#7a3a1e", dot: "#c0562d", short: "Rapat" };
const chip = "whitespace-nowrap rounded-full px-2.5 py-1 text-[11.5px] font-extrabold";

/** Satu baris tampilan: jadwal biasa, atau kelompok Ibadah Minggu 1 dan 2 di hari yang sama (isinya hanya yang saya pegang). */
type Item = { type: "row"; row: ScheduleRow } | { type: "group"; key: string; title: string; rows: ScheduleRow[] };
const longDay = (iso: string) => fmt(iso, { day: "numeric", month: "long", year: "numeric" });

function groupSundays(rows: ScheduleRow[]): Item[] {
  const out: Item[] = [];
  const at = new Map<string, Extract<Item, { type: "group" }>>();
  for (const r of rows) {
    const p = r.kind === "SERVICE" ? sundayPair(r.title) : null;
    if (!p) { out.push({ type: "row", row: r }); continue; }
    const key = `${p.base}|${ymd(r.startsAt)}`;
    const g = at.get(key);
    if (g) { g.rows.push(r); continue; }
    const n: Extract<Item, { type: "group" }> = { type: "group", key, title: `${r.title.replace(/\s*[-–]?\s*(ii|i|1|2)$/i, "").trim()}, ${longDay(r.startsAt)}`, rows: [r] };
    at.set(key, n);
    out.push(n);
  }
  return out;
}
const itemStart = (i: Item) => (i.type === "row" ? i.row.startsAt : i.rows[0]!.startsAt);

const Bell = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9Z" /><path d="M10 19a2 2 0 0 0 4 0" /></svg>
);
const Chevron = ({ open }: { open: boolean }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`transition-transform ${open ? "rotate-180" : ""}`}><path d="m6 9 6 6 6-6" /></svg>
);

/** Jenis dan id sasaran alert untuk satu baris jadwal. */
const alertTarget = (r: ScheduleRow): { kind: AlertKind; id: string } | null =>
  r.kind === "REHEARSAL" ? (r.sessionId ? { kind: "REHEARSAL", id: r.sessionId } : null) : { kind: r.kind, id: r.eventId };

export default function MySchedule({ rows, note, nowIso, myPersonId = null, focus = null }: { rows: ScheduleRow[]; note?: string; nowIso: string; myPersonId?: string | null; focus?: { eventId: string; tab?: "saya" | "petugas" | "lagu" } | null }) {
  const [now] = useState(() => Date.parse(nowIso));
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  // Bulan dan tahun dipisah. Keduanya kosong = mendatang (hanya yang belum selesai); selain itu semua jadwal pada bulan dan/atau tahun yang dipilih.
  const [month, setMonth] = useState(""); // "01".."12"
  const [year, setYear] = useState(""); // "YYYY"
  const [role, setRole] = useState("");
  const [showPast, setShowPast] = useState(false); // tampilkan juga jadwal yang sudah lewat
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set()); // kelompok Ibadah Minggu yang sedang dibuka; bawaannya tertutup
  const [alertFor, setAlertFor] = useState<{ kind: AlertKind; id: string; title: string; when: string } | null>(null);
  const toggleGroup = (k: string) => setOpenGroups((o) => { const n = new Set(o); if (!n.delete(k)) n.add(k); return n; });
  const [open, setOpen] = useState<DialogTarget | null>(null); // jadwal yang rinciannya sedang dibuka
  const [openTab, setOpenTab] = useState<"saya" | "petugas" | "lagu" | undefined>(undefined);
  const show = (r: ScheduleRow) => setOpen({ eventId: r.eventId, title: r.title, kind: r.kind === "REHEARSAL" ? "REHEARSAL" : "SERVICE", alert: alertTarget(r) ?? undefined, startsAt: r.startsAt, endsAt: r.endsAt, room: r.room, status: r.status, canAttend: r.canAttend, assignmentId: r.assignmentId, role: r.role, canSwap: r.canSwap, swap: r.swap, events: r.events ?? [{ id: r.eventId, title: r.title, startsAt: r.startsAt, endsAt: r.endsAt, status: r.status }], session: r.kind === "REHEARSAL" && r.sessionId ? { id: r.sessionId, teamLabel: r.teamLabel ?? "", participantIds: r.participantIds ?? [], resultNote: r.resultNote ?? null, canWriteResult: !!r.canWriteResult } : undefined });
  // dibuka dari notifikasi (/saya?acara=…&tab=…): langsung tampilkan rincian acaranya, lalu bersihkan alamatnya
  const focused = useRef(false);
  useEffect(() => {
    if (!focus || focused.current) return;
    focused.current = true;
    const r = rows.find((x) => x.kind === "SERVICE" && (x.eventId === focus.eventId || x.events?.some((e) => e.id === focus.eventId)));
    if (r) { setOpenTab(focus.tab); show(r); }
    try { window.history.replaceState(null, "", "/saya"); } catch { /* abaikan */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, rows]);

  const months = useMemo(() => MONTHS.map((n, i) => ({ value: String(i + 1).padStart(2, "0"), label: n })), []);
  // Hanya tahun yang punya jadwal untuk orang ini.
  const years = useMemo(() => [...new Set(rows.map((r) => ymd(r.startsAt).slice(0, 4)))].sort().reverse().map((v) => ({ value: v, label: v })), [rows]);

  const roles = useMemo(() => [...new Set(rows.map((r) => r.role))].sort().map((v) => ({ value: v, label: v })), [rows]);

  // Pelayanan berikutnya: tidak ikut terkena filter, selalu yang terdekat untuk orang ini.
  const next = useMemo(() => rows.find((r) => r.kind === "SERVICE" && !r.staffDraft && Date.parse(r.endsAt) >= now) ?? null, [rows, now]);
  const nextRehearsal = useMemo(() => (next ? rows.find((r) => r.kind === "REHEARSAL" && (r.events?.some((e) => e.id === next.eventId) ?? r.eventId === next.eventId) && Date.parse(r.endsAt) >= now) ?? null : null), [rows, next, now]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out = rows.filter((r) => {
      if (!month && !year) { if (!showPast && Date.parse(r.endsAt) < now) return false; }
      else {
        const d = ymd(r.startsAt);
        if (year && d.slice(0, 4) !== year) return false;
        if (month && d.slice(5, 7) !== month) return false;
      }
      if (kind && r.kind !== kind) return false;
      if (role && r.role !== role) return false;
      if (needle && !`${r.title} ${r.role} ${r.room}`.toLowerCase().includes(needle)) return false;
      return true;
    });
    return out;
  }, [rows, q, kind, month, year, role, now, showPast]);

  // Ibadah Minggu 1 dan 2 di hari yang sama dilipat jadi satu baris; paging dihitung per baris tampilan
  const items = useMemo(() => groupSundays(list), [list]);
  const pg = useClientPaging(items);
  const moreCount = [kind, role].filter(Boolean).length;
  const filtered = !!(q || month || year || moreCount || showPast);
  const reset = () => { setQ(""); setKind(""); setMonth(""); setYear(""); setRole(""); setShowPast(false); };
  const period = [month ? MONTHS[Number(month) - 1] : "", year].filter(Boolean).join(" ");
  const heading = period ? period.toUpperCase() : showPast ? "SEMUA JADWAL" : "MENDATANG";

  if (note) {
    return <p className="rounded-2xl border border-[var(--line)] bg-white p-5 text-sm font-semibold text-[var(--ink-2)]">{note} Hubungi Penjadwal agar akunmu dihubungkan, lalu jadwal pelayananmu akan tampil di sini.</p>;
  }

  const rowCls = "-m-1 flex min-w-0 flex-1 items-center gap-3.5 rounded-xl p-1 text-left hover:bg-[var(--bg)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--primary)]";
  const bellFor = (r: ScheduleRow, title: string, when: string) => {
    const t = alertTarget(r);
    if (!t || r.status !== "PUBLISHED" || Date.parse(r.startsAt) <= now) return null;
    return (
      <button type="button" onClick={() => setAlertFor({ kind: t.kind, id: t.id, title, when })} title="Atur alert" aria-label={`Atur alert: ${title}`}
        className="grid size-9 flex-none place-items-center rounded-full text-[var(--ink-2)] hover:bg-[var(--bg)] hover:text-[var(--primary-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--primary)]">
        <Bell />
      </button>
    );
  };

  const renderRow = (r: ScheduleRow, nested: boolean) => {
    const tone = r.kind === "REHEARSAL" ? REHEARSAL_TONE : r.kind === "MEETING" ? MEETING_TONE : toneFor(r.title, r.colorKey);
    const past = Date.parse(r.endsAt) < now;
    const body = (<>
      <DateChip iso={r.startsAt} bg={tone.bg} fg={tone.fg} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[15px] font-extrabold leading-snug">{r.title}</span>
        <Meta roles={r.kind === "SERVICE" ? [r.role] : []} time={`${hm(r.startsAt)}–${hm(r.endsAt)}`} room={r.room} tone={tone} />
        {r.note && <span className="text-xs font-medium text-[var(--ink-2)]">{r.note}</span>}
      </span>
    </>);
    return (
      <li key={r.key} className={`flex flex-wrap items-center gap-3.5 border-b border-[var(--line-2)] p-3.5 last:border-b-0 ${nested ? "pl-5" : ""} ${past ? "opacity-60" : ""}`}>
        {r.kind === "MEETING"
          ? <Link href={`/rapat/${r.eventId}`} title="Buka rapat" className={rowCls}>{body}</Link>
          : <button type="button" onClick={() => show(r)} aria-haspopup="dialog" title="Lihat petugas dan rincian" className={rowCls}>{body}</button>}
        <div className="flex flex-none items-center gap-1.5">
          <div className="flex flex-col items-end gap-1.5">
            {past && <span className={`${chip} bg-[#ECEEF4] text-[#3A3F58]`}>Selesai</span>}
            {r.kind === "REHEARSAL" && <span className={`${chip} bg-[#F7EBD2] text-[#6F4304]`}>Wajib</span>}
            {r.kind === "MEETING" && <span className={`${chip} bg-[#f8e6dd] text-[#7a3a1e]`}>Rapat</span>}
            {r.kind === "COMMUNITY" && <span className={`${chip} bg-[#E3F1EC] text-[#1F5F4A]`}>Komunitas</span>}
            {r.kind === "SERVICE" && !r.rehearsalRequired && <span className={`${chip} bg-[#ECEEF4] text-[#3A3F58]`}>Tanpa latihan</span>}
            {(r.status === "DRAFT" || r.staffDraft) && <span className={`${chip} bg-[#FBEFD6] text-[#6F4304]`}>Draf</span>}
            {r.staffDraft && r.response === "ACCEPTED" && <span className={`${chip} bg-[#E3F1EC] text-[#1F5F4A]`}>Bersedia</span>}
            {r.kind === "SERVICE" && r.swap?.status === "PENDING" && <span className={`${chip} bg-[#FBEFD6] text-[#6F4304]`}>Minta ganti</span>}
            {r.canAttend && <Link href={`/hadir/${r.eventId}`} className={`${chip} bg-[var(--primary-soft)] text-[var(--primary-ink)] hover:brightness-95`}>Isi kehadiran</Link>}
          </div>
          {!nested && bellFor(r, r.title, `${dayText(r.startsAt)}, ${hm(r.startsAt)}`)}
        </div>
        {r.kind === "SERVICE" && r.staffDraft && r.status === "PUBLISHED" && !past && r.assignmentId && <StaffResponse key={`${r.assignmentId}-${r.response ?? ""}`} assignmentId={r.assignmentId} response={r.response ?? null} />}
      </li>
    );
  };

  const renderGroup = (g: Extract<Item, { type: "group" }>) => {
    const first = g.rows[0]!;
    const isOpen = openGroups.has(g.key);
    const tone = toneFor(first.title, first.colorKey);
    const rooms = [...new Set(g.rows.map((r) => r.room))].join(", ");
    const endsAt = g.rows.reduce((m, r) => (r.endsAt > m ? r.endsAt : m), first.endsAt);
    const nums = g.rows.map((r) => (sundayPair(r.title)!.n === 1 ? "I" : "II")).join(" & ");
    const past = Date.parse(endsAt) < now;
    const draft = g.rows.some((r) => r.status === "DRAFT" || r.staffDraft);
    const swap = g.rows.some((r) => r.swap?.status === "PENDING");
    return (
      <li key={g.key} className={`border-b border-[var(--line-2)] last:border-b-0 ${past ? "opacity-60" : ""}`}>
        <div className="flex items-center gap-3.5 p-3.5">
          <button type="button" onClick={() => toggleGroup(g.key)} aria-expanded={isOpen} aria-controls={`grp-${g.key}`} title={isOpen ? "Sembunyikan ibadahnya" : "Tampilkan ibadahnya"} className={rowCls}>
            <DateChip iso={first.startsAt} bg={tone.bg} fg={tone.fg} />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-[15px] font-extrabold leading-snug">{g.title}</span>
              <Meta roles={[...new Set(g.rows.map((r) => r.role))]} time={`${hm(first.startsAt)}–${hm(endsAt)}`} room={rooms} tone={tone} />
              <span className="text-xs font-semibold text-[var(--ink-2)]">Ibadah {nums}</span>
            </span>
            <span className="grid size-8 flex-none place-items-center rounded-full text-[var(--ink-2)]"><Chevron open={isOpen} /></span>
          </button>
          <div className="flex flex-none items-center gap-1.5">
            <div className="flex flex-col items-end gap-1.5">
              {past && <span className={`${chip} bg-[#ECEEF4] text-[#3A3F58]`}>Selesai</span>}
              {draft && <span className={`${chip} bg-[#FBEFD6] text-[#6F4304]`}>Draf</span>}
              {swap && <span className={`${chip} bg-[#FBEFD6] text-[#6F4304]`}>Minta ganti</span>}
            </div>
            {bellFor(first, g.title, `${dayText(first.startsAt)}, ${hm(first.startsAt)}`)}
          </div>
        </div>
        {isOpen && <ul id={`grp-${g.key}`} className="m-0 list-none border-t border-[var(--line-2)] bg-[#FAFAFD] p-0 pl-5">{g.rows.map((r) => renderRow(r, true))}</ul>}
      </li>
    );
  };

  return (
    <>
      {next && (
        <section aria-label="Pelayanan berikutnya" className="relative flex flex-col gap-3.5 overflow-hidden rounded-[22px] bg-[var(--primary)] p-5 text-white md:max-w-2xl">
          <svg className="pointer-events-none absolute -bottom-[30px] -right-[18px] opacity-70" width="170" height="160" viewBox="0 0 170 160" fill="none" aria-hidden="true">
            <path d="M20 160V80C20 40 48 16 85 16s65 24 65 64v80" stroke="#E7C27A" strokeWidth="1.4" />
            <path d="M48 160V86c0-24 16-40 37-40s37 16 37 40v74" stroke="#E7C27A" strokeWidth="1.4" opacity="0.7" />
          </svg>
          <span className="relative text-xs font-extrabold tracking-[0.08em] text-[#E7C27A]">PELAYANAN BERIKUTNYA</span>
          <div className="relative flex items-center gap-3.5">
            <DateChip iso={next.startsAt} bg="#FFFFFF" fg="#2A2F8F" big />
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="text-xl font-extrabold leading-tight">{next.title}</span>
              <span className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-sm font-semibold"><span className="font-extrabold text-[#E7C27A]">{next.role}</span><span>{hm(next.startsAt)}–{hm(next.endsAt)}</span><span className="opacity-75">{next.room}</span></span>
            </div>
          </div>
          <div className="relative flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-2 rounded-xl bg-white/15 px-3 py-2.5 text-[13px] font-bold">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5" /><path d="M12 7v5l3 2" /></svg>
              {nextRehearsal ? `Wajib latihan · ${dayText(nextRehearsal.startsAt)}, ${hm(nextRehearsal.startsAt)}` : next.rehearsalRequired ? "Wajib latihan, jadwalnya belum ditetapkan" : "Tanpa latihan"}
            </span>
            {next.canAttend && <Link href={`/hadir/${next.eventId}`} className="flex h-10 items-center rounded-xl bg-white px-4 text-[13px] font-extrabold text-[var(--primary-ink)]">Isi kehadiran</Link>}
          </div>
        </section>
      )}

      <FilterBar active={filtered} onReset={reset} moreCount={moreCount}
        more={<>
          <FSelect label="Jenis" value={kind} onChange={setKind} options={[{ value: "SERVICE", label: "Pelayanan" }, { value: "REHEARSAL", label: "Latihan" }, { value: "MEETING", label: "Rapat" }, { value: "COMMUNITY", label: "Komunitas" }]} />
          <FSelect label="Peran" value={role} onChange={setRole} options={roles} />
        </>}>
        <FSearch value={q} onChange={setQ} placeholder="Acara, peran, atau ruangan" />
        <FSelect label="Bulan" value={month} onChange={setMonth} allLabel={year || showPast ? "Semua bulan" : "Mendatang"} options={months} width="w-36" />
        <FSelect label="Tahun" value={year} onChange={setYear} allLabel="Semua tahun" options={years} width="w-28" />
        <FToggles label="Tampilkan"><FToggle on={showPast} onClick={() => setShowPast((v) => !v)} title="Tampilkan juga jadwal yang sudah lewat">Jadwal lampau</FToggle></FToggles>
      </FilterBar>

      <div className="flex items-center gap-2.5"><span className="text-xs font-extrabold tracking-[0.07em] text-[#8A6119]">{heading}</span><span className="h-px flex-1 bg-[#E8E4D6]" /></div>

      <div className={listCard}>
        {pg.slice.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm font-semibold text-[var(--ink-2)]">
            {filtered ? ((month || year) && !q && !moreCount ? `Tidak ada jadwal untukmu di ${period}.` : "Tidak ada jadwal yang cocok dengan filter.") : rows.length === 0 ? "Belum ada jadwal pelayanan untukmu dalam 6 bulan ke depan." : "Tidak ada jadwal mendatang. Pilih bulan atau tahun untuk melihat jadwal yang sudah lewat."}
          </p>
        ) : (
          <ul className="m-0 list-none p-0">
            {pg.slice.map((it, i) => {
              const start = itemStart(it);
              const month = ymd(start).slice(0, 7);
              const newMonth = i === 0 || ymd(itemStart(pg.slice[i - 1]!)).slice(0, 7) !== month;
              return (
                <Fragment key={it.type === "row" ? it.row.key : it.key}>
                  {newMonth && <li className="border-b border-[var(--line-2)] bg-[#FAF8F1] px-3.5 py-2 text-[11.5px] font-extrabold tracking-[0.07em] text-[#8A6119]">{monthHeading(`${month}-01`, MONTHS)}</li>}
                  {it.type === "row" ? renderRow(it.row, false) : renderGroup(it)}
                </Fragment>
              );
            })}
          </ul>
        )}
        <Pager page={pg.page} pageSize={pg.pageSize} total={pg.total} onPage={pg.setPage} onPageSize={pg.setPageSize} noun="jadwal" />
      </div>
      {open && <EventDetailDialog target={open} myPersonId={myPersonId} initialTab={openTab} onClose={() => { setOpen(null); setOpenTab(undefined); }} />}
      {alertFor && <AlertDialog kind={alertFor.kind} targetId={alertFor.id} title={alertFor.title} when={alertFor.when} onClose={() => setAlertFor(null)} />}
    </>
  );
}
