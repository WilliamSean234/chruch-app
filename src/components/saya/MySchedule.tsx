"use client";

import Link from "next/link";
import { Fragment, useMemo, useState } from "react";
import { FilterBar, FSearch, FSelect, listCard } from "@/components/ui/Filters";
import Pager from "@/components/ui/Pager";
import { useClientPaging } from "@/components/ui/usePagedList";
import { hm, MONTHS, REHEARSAL_TONE, toneFor, TZ, ymd } from "@/lib/ui";
import { monthHeading } from "@/lib/seatSections";
import type { RehearsalEvent } from "@/lib/scheduleRows";
import EventDetailDialog, { type DialogTarget } from "./EventDetailDialog";
import type { SwapState } from "./SwapRequestSection";

export type ScheduleRow = {
  key: string; kind: "SERVICE" | "REHEARSAL" | "MEETING" | "COMMUNITY"; eventId: string; title: string; startsAt: string; endsAt: string; room: string;
  role: string; status: string; rehearsalRequired: boolean; canAttend: boolean; attendanceMode: string; note?: string;
  /** Latihan: acara yang memakai sesi ini (Ibadah Minggu 1 dan 2 bisa berbagi satu latihan). */
  events?: RehearsalEvent[];
  /** Hanya baris ibadah: kursi milik sendiri dan status permintaan penggantinya. */
  assignmentId?: string; canSwap?: boolean; swap?: SwapState;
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
      <span className={`font-semibold ${big ? "text-[10px] tracking-[0.04em]" : "text-[9.5px]"}`}>{dow(iso)}</span>
      <span className={`font-extrabold ${big ? "text-2xl" : "text-[19px]"}`}>{dom(iso)}</span>
      {big && <span className="text-[10px] font-bold">{mon(iso)}</span>}
    </div>
  );
}

// warna rapat, sama dengan kalender
const MEETING_TONE = { bg: "#f8e6dd", fg: "#7a3a1e", dot: "#c0562d", short: "Rapat" };
const chip = "whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold";
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase(); // "NOVEMBER 2026" -> "November 2026"

export default function MySchedule({ rows, note, nowIso, myPersonId = null }: { rows: ScheduleRow[]; note?: string; nowIso: string; myPersonId?: string | null }) {
  const [now] = useState(() => Date.parse(nowIso));
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  // Bulan dan tahun dipisah. Keduanya kosong = mendatang (hanya yang belum selesai); selain itu semua jadwal pada bulan dan/atau tahun yang dipilih.
  const [month, setMonth] = useState(""); // "01".."12"
  const [year, setYear] = useState(""); // "YYYY"
  const [role, setRole] = useState("");
  const [open, setOpen] = useState<DialogTarget | null>(null); // jadwal yang rinciannya sedang dibuka
  const show = (r: ScheduleRow) => setOpen({ eventId: r.eventId, title: r.title, kind: r.kind === "REHEARSAL" ? "REHEARSAL" : "SERVICE", startsAt: r.startsAt, endsAt: r.endsAt, room: r.room, status: r.status, canAttend: r.canAttend, assignmentId: r.assignmentId, role: r.role, canSwap: r.canSwap, swap: r.swap, events: r.events ?? [{ id: r.eventId, title: r.title, startsAt: r.startsAt, endsAt: r.endsAt, status: r.status }] });

  const months = useMemo(() => MONTHS.map((n, i) => ({ value: String(i + 1).padStart(2, "0"), label: n })), []);
  // Hanya tahun yang punya jadwal untuk orang ini.
  const years = useMemo(() => [...new Set(rows.map((r) => ymd(r.startsAt).slice(0, 4)))].sort().reverse().map((v) => ({ value: v, label: v })), [rows]);

  const roles = useMemo(() => [...new Set(rows.map((r) => r.role))].sort().map((v) => ({ value: v, label: v })), [rows]);

  // Pelayanan berikutnya: tidak ikut terkena filter, selalu yang terdekat untuk orang ini.
  const next = useMemo(() => rows.find((r) => r.kind === "SERVICE" && Date.parse(r.endsAt) >= now) ?? null, [rows, now]);
  const nextRehearsal = useMemo(() => (next ? rows.find((r) => r.kind === "REHEARSAL" && (r.events?.some((e) => e.id === next.eventId) ?? r.eventId === next.eventId) && Date.parse(r.endsAt) >= now) ?? null : null), [rows, next, now]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out = rows.filter((r) => {
      if (!month && !year) { if (Date.parse(r.endsAt) < now) return false; }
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
  }, [rows, q, kind, month, year, role, now]);

  const pg = useClientPaging(list);
  const moreCount = [kind, role].filter(Boolean).length;
  const filtered = !!(q || month || year || moreCount);
  const reset = () => { setQ(""); setKind(""); setMonth(""); setYear(""); setRole(""); };
  const period = [month ? MONTHS[Number(month) - 1] : "", year].filter(Boolean).join(" ");
  const heading = period || "Mendatang";

  if (note) {
    return <p className="rounded-2xl border border-[var(--line)] bg-white p-5 text-sm font-semibold text-[var(--ink-2)]">{note} Hubungi Penjadwal agar akunmu dihubungkan, lalu jadwal pelayananmu akan tampil di sini.</p>;
  }

  return (
    <>
      {next && (
        <section aria-label="Pelayanan berikutnya" className="relative flex flex-col gap-3.5 overflow-hidden rounded-2xl bg-[var(--primary)] p-5 text-white md:max-w-2xl">
          <svg className="pointer-events-none absolute -bottom-[30px] -right-[18px] opacity-70" width="170" height="160" viewBox="0 0 170 160" fill="none" aria-hidden="true">
            <path d="M20 160V80C20 40 48 16 85 16s65 24 65 64v80" stroke="#E7C27A" strokeWidth="1.4" />
            <path d="M48 160V86c0-24 16-40 37-40s37 16 37 40v74" stroke="#E7C27A" strokeWidth="1.4" opacity="0.7" />
          </svg>
          <span className="relative text-[13px] font-semibold text-[#E7C27A]">Pelayanan berikutnya</span>
          <div className="relative flex items-center gap-3.5">
            <DateChip iso={next.startsAt} bg="#FFFFFF" fg="#2A2F8F" big />
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="text-xl font-extrabold leading-tight">{next.title}</span>
              <span className="text-sm font-semibold opacity-90">{next.role} · {hm(next.startsAt)}–{hm(next.endsAt)} · {next.room}</span>
            </div>
          </div>
          <div className="relative flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-2 rounded-xl bg-white/15 px-3 py-2.5 text-[13px] font-semibold">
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
        <FSelect label="Bulan" value={month} onChange={setMonth} allLabel={year ? "Semua bulan" : "Mendatang"} options={months} width="w-36" />
        <FSelect label="Tahun" value={year} onChange={setYear} allLabel="Semua tahun" options={years} width="w-28" />
      </FilterBar>

      <div className="flex items-center gap-2.5"><span className="text-[13px] font-semibold text-[var(--gold-ink)]">{heading}</span><span className="h-px flex-1 bg-[#E8E4D6]" /></div>

      <div className={listCard}>
        {pg.slice.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm font-semibold text-[var(--ink-2)]">
            {filtered ? ((month || year) && !q && !moreCount ? `Tidak ada jadwal untukmu di ${period}.` : "Tidak ada jadwal yang cocok dengan filter.") : rows.length === 0 ? "Belum ada jadwal pelayanan untukmu dalam 6 bulan ke depan." : "Tidak ada jadwal mendatang. Pilih bulan atau tahun untuk melihat jadwal yang sudah lewat."}
          </p>
        ) : (
          <ul className="m-0 list-none p-0">
            {pg.slice.map((r, i) => {
              const tone = r.kind === "REHEARSAL" ? REHEARSAL_TONE : r.kind === "MEETING" ? MEETING_TONE : toneFor(r.title);
              const rowCls = "-m-1 flex min-w-0 flex-1 items-center gap-3.5 rounded-xl p-1 text-left hover:bg-[var(--bg)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--primary)]";
              const group = ymd(r.startsAt).slice(0, 7);
              const newGroup = i === 0 || ymd(pg.slice[i - 1].startsAt).slice(0, 7) !== group;
              return (
                <Fragment key={r.key}>
                  {newGroup && <li className="border-b border-[var(--line-2)] bg-[#FAF8F1] px-3.5 py-2 text-[13px] font-semibold text-[var(--gold-ink)]">{sentence(monthHeading(`${group}-01`, MONTHS))}</li>}
                  <li className="flex items-center gap-3.5 border-b border-[var(--line-2)] p-3.5 last:border-b-0">
                    {(() => {
                      const body = (<>
                      <DateChip iso={r.startsAt} bg={tone.bg} fg={tone.fg} />
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="text-[15px] font-bold leading-snug">{r.title}</span>
                        <span className="text-[13px] font-medium text-[var(--ink-2)]">{r.kind === "SERVICE" ? `${r.role} · ` : ""}{hm(r.startsAt)}–{hm(r.endsAt)} · {r.room}</span>
                        {r.note && <span className="text-xs font-medium text-[var(--ink-2)]">{r.note}</span>}
                      </span>
                      </>);
                      return r.kind === "MEETING"
                        ? <Link href={`/rapat/${r.eventId}`} title="Buka rapat" className={rowCls}>{body}</Link>
                        : <button type="button" onClick={() => show(r)} aria-haspopup="dialog" title="Lihat petugas dan rincian" className={rowCls}>{body}</button>;
                    })()}
                    <div className="flex flex-none flex-col items-end gap-1.5">
                      {r.kind === "REHEARSAL" && <span className={`${chip} bg-[var(--warn-bg)] text-[var(--warn-ink)]`}>Wajib</span>}
                      {r.kind === "MEETING" && <span className={`${chip} bg-[#f8e6dd] text-[#7a3a1e]`}>Rapat</span>}
                      {r.kind === "COMMUNITY" && <span className={`${chip} bg-[#E3F1EC] text-[#1F5F4A]`}>Komunitas</span>}
                      {r.kind === "SERVICE" && !r.rehearsalRequired && <span className="text-xs font-medium text-[var(--ink-2)]">Tanpa latihan</span>}
                      {r.status === "DRAFT" && <span className={`${chip} bg-[var(--warn-bg)] text-[var(--warn-ink)]`}>Draf</span>}
                      {r.kind === "SERVICE" && r.swap?.status === "PENDING" && <span className={`${chip} bg-[var(--warn-bg)] text-[var(--warn-ink)]`}>Minta ganti</span>}
                      {r.canAttend && <Link href={`/hadir/${r.eventId}`} className={`${chip} bg-[var(--primary-soft)] text-[var(--primary-ink)] hover:brightness-95`}>Isi kehadiran</Link>}
                    </div>
                  </li>
                </Fragment>
              );
            })}
          </ul>
        )}
        <Pager page={pg.page} pageSize={pg.pageSize} total={pg.total} onPage={pg.setPage} onPageSize={pg.setPageSize} noun="jadwal" />
      </div>
      {open && <EventDetailDialog target={open} myPersonId={myPersonId} onClose={() => setOpen(null)} />}
    </>
  );
}
