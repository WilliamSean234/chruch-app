"use client";

import { MarkerRing, MarkerSticker } from "@/components/ui/EventMarker";
import OnlineInfo, { type OnlineDto } from "@/components/online/OnlineInfo";
import { stickyPage } from "@/components/ui/sticky";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import PersonFilter, { type PersonLite } from "@/components/PersonFilter";
import { FSelect, FToggle, FToggles } from "@/components/ui/Filters";
import ServiceSummary from "./ServiceSummary";
import AssignDropDialog, { type DropPerms, type DropPerson } from "./AssignDropDialog";
import PublishMonthDialog, { PublishMonthButton, type DraftItem } from "./PublishMonth";
import AlertSection from "@/components/saya/AlertSection";
import SongsCard from "@/components/songs/SongsCard";
import type { SetlistView } from "@/lib/setlist";
import { dayLong, dayShort, hm, MONTHS, monthGrid, REHEARSAL_TONE, STATUS_LABEL, toneFor, WEEKDAYS, ymd } from "@/lib/ui";
import { rehearsalTitle } from "@/lib/scheduleRows";
import CountUp from "@/components/ui/CountUp";
import Collapse, { Chevron } from "@/components/ui/Collapse";
import RehearsalTab, { iAmInSession, REH_PILL } from "./RehearsalTab";
import { isGladiKind, kindName } from "@/lib/rehearsalKind";
import { setCalendarDay } from "@/lib/calendarDay";

type CalEvent = {
  id: string; number: string; title: string; status: string; startsAt: string; endsAt: string; room: { id: string; name: string };
  colorKey?: string | null; marker?: string | null; teams: string[]; seatsTotal: number; seatsFilled: number; mySeat: string | null; canAttend?: boolean;
};
type CalRehearsal = { id: string; eventId: string; eventTitle: string; eventStartsAt: string; seq: number; startsAt: string; endsAt: string; room: { name: string }; mine: boolean; teamLabel?: string; rehKind?: string };
type Detail = {
  createdBy: string | null; createdAt: string;
  id: string; number: string; title: string; status: string; startsAt: string; endsAt: string; room: { name: string };
  colorKey?: string | null; theme?: string | null; padus?: string | null; bandMode?: "BAND" | "NO_BAND"; isOnline?: boolean; online?: OnlineDto | null;
  attendance?: { mode: "COUNT" | "NAMES"; total: number; note: string | null; recordedAt: string | null } | null;
  teams: { teamTypeId: string; name: string }[];
  seats: { id: string; teamTypeId: string; label: string; ministryName: string; rehearsalRequired: boolean; person: { id: string; name: string; origin: string; originChurch: string | null } | null }[];
  rehearsals: { id: string; seq: number; startsAt: string; endsAt: string; room: { name: string; external?: boolean }; note: string | null; participantIds?: string[]; teamLabel?: string; rehKind?: string; resultNote?: string | null }[];
  /** Daftar lagu: hanya ada bila saya pelayan acara ini, PIC, atau Penjadwal. */
  songs?: SetlistView | null;
};
type CalMeeting = {
  id: string; number: string; status: string; startsAt: string; endsAt: string; room: { id: string; name: string };
  group: { id: string; name: string }; displayTitle: string; isMember: boolean; canManage: boolean;
};
type CalBirthday = { date: string; personId: string; name: string; fullName: string; communities: string[] };
const bKey = (b: CalBirthday) => `${b.date}|${b.personId}`;
type Team = { id: string; name: string };
type AgendaRow = { key: string; kind: "E" | "R" | "M"; id: string; eventId?: string; title: string; sub: string; start: string; end: string; dot: string; cancelled?: boolean; draft?: boolean };
const RAPAT_TONE = { bg: "#F8E6DD", fg: "#7A3A1E", dot: "#C0562D" };
const MARK_RED = "#C41E3A";
type EvItem = { id: string; startsAt: string; title: string; first: string; last: string };
type EvGroup = { key: string; label: string; items: EvItem[] };
/** Penanda tanggal dari acara pertama di hari itu yang memilikinya (acara batal tidak ikut). Warna lingkaran = warna pilihan acara, atau merah. */
const markerOf = (es: CalEvent[] | undefined) => {
  const e = es?.find((x) => x.marker && x.status !== "CANCELLED");
  return e ? { marker: e.marker, color: e.colorKey ? toneFor(e.title, e.colorKey).dot : MARK_RED } : null;
};
const BIRTHDAY_TONE = { bg: "#FCE7F0", fg: "#9D2352", dot: "#D6336C" };

const nowParts = () => { const [y, m] = ymd(new Date()).split("-").map(Number); return { y, m0: m - 1 }; };

/**
 * Boleh membuka halaman edit acara ini? Penjadwal dan Superadmin: semua acara. Admin Tim: hanya acara yang memuat timnya
 * (acara tanpa tim miliknya tidak ada yang bisa mereka atur, jadi tombolnya tidak ditampilkan).
 */
function canOpenEvent(canEdit: boolean, drop: DropPerms | null, teams: { teamTypeId: string }[]): boolean {
  if (!canEdit) return false;
  if (!drop || drop.addSeat || drop.scope === null) return true;
  const scope = drop.scope;
  return teams.some((t) => scope.includes(t.teamTypeId));
}

/** Nama di keterangan warna: Ibadah Minggu I dan II satu baris ("Ibadah Minggu"), Mandarin dan Fellowship memakai nama pendeknya. */
function legendLabel(title: string) {
  const t = title.toLowerCase();
  if (/^ibadah minggu\s*[-–]?\s*(ii|i|2|1)$/.test(t)) return "Ibadah Minggu";
  if (t.includes("mandarin")) return "Mandarin";
  if (t.includes("fellowship")) return "Fellowship";
  return title;
}
const LEGEND_BASE = ["Ibadah Minggu", "Mandarin", "Fellowship"];
/** Keterangan warna acara: tiga jenis bawaan, ditambah acara lain yang punya warna sendiri (dari template atau per acara). Warna pilihan menggantikan warna bawaan. */
function legendEntries(list: { title: string; colorKey?: string | null; status?: string }[]): string[][] {
  const base: Record<string, string> = { "Ibadah Minggu": "#3037A8", Mandarin: "#B7791F", Fellowship: "#0F766E" };
  const extra = new Map<string, string>();
  for (const e of list) {
    if (!e.colorKey || e.status === "CANCELLED") continue;
    const label = legendLabel(e.title);
    const dot = toneFor(e.title, e.colorKey).dot;
    if (LEGEND_BASE.includes(label)) base[label] = dot; else if (!extra.has(label)) extra.set(label, dot);
  }
  return [...LEGEND_BASE.map((l) => [l, base[l]!]), ...[...extra].sort(([a], [b]) => a.localeCompare(b, "id")).map(([t, c]) => [t, c])];
}

export default function CalendarView({ ownedEventIds = [], canFilter, canEdit, hasPerson, myPersonId, drop = null, canSeeMeetings = false, canSeeCancelled = false, canPublish = false }: {
  /** Boleh melihat rapat? (Penjadwal, Superadmin, anggota kelompok). Kalau tidak: tidak ada rapat dan tidak ada tombolnya. */
  canSeeMeetings?: boolean;
  canSeeCancelled?: boolean; // filter "Acara batal" (hanya admin)
  canPublish?: boolean; // kartu dan dialog "Terbitkan jadwal bulan ini" (izin event.publish)
  ownedEventIds?: string[]; canFilter: boolean; canEdit: boolean; hasPerson: boolean; myPersonId: string | null;
  /** Hak untuk menjadwalkan lewat drag & drop (null = tidak boleh). */
  drop?: DropPerms | null;
}) {
  const start = useMemo(nowParts, []);
  const [year, setYear] = useState(start.y);
  const [month0, setMonth0] = useState(start.m0);
  // arah geser isi kalender saat ganti bulan: maju masuk dari kanan, mundur dari kiri (tetap sampai bulan berganti lagi)
  const slideKey = year * 12 + month0;
  const lastSlideKey = useRef(slideKey);
  const lastDir = useRef(0);
  if (lastSlideKey.current !== slideKey) { lastDir.current = slideKey > lastSlideKey.current ? 1 : -1; lastSlideKey.current = slideKey; }
  const slideCls = lastDir.current > 0 ? "slide-in-right" : lastDir.current < 0 ? "slide-in-left" : "";
  const [mine, setMine] = useState(false);
  const [teamId, setTeamId] = useState("");
  const [person, setPerson] = useState<PersonLite | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [events, setEvents] = useState<CalEvent[]>([]);
  const [rehearsals, setRehearsals] = useState<CalRehearsal[]>([]);
  const [meetings, setMeetings] = useState<CalMeeting[]>([]);
  const [birthdays, setBirthdays] = useState<CalBirthday[]>([]);
  const [meetingGroups, setMeetingGroups] = useState<{ id: string; name: string }[]>([]);
  const [groupId, setGroupId] = useState("");
  // Filter "Acara": pilih kelompok acara (Ibadah Minggu, Natal, ...), lalu tanggalnya bila ada lebih dari satu. Kalender hanya menampilkan acara itu + latihannya.
  const [evGroups, setEvGroups] = useState<EvGroup[]>([]);
  const [evGroup, setEvGroup] = useState("");
  const [evId, setEvId] = useState("");
  const [selMeeting, setSelMeeting] = useState<string | null>(null);
  const [selBirthday, setSelBirthday] = useState<string | null>(null); // kunci ulang tahun yang dibuka di panel samping
  // Tampilkan/sembunyikan rapat di kalender (hanya untuk yang boleh melihat rapat); klik tombol hanya berlaku selama halaman terbuka.
  const [showMeetings, setShowMeetings] = useState(canSeeMeetings);
  const toggleMeetings = () => {
    const next = !showMeetings;
    setShowMeetings(next);
    if (!next) setSelMeeting(null);
  };
  const [showCancelled, setShowCancelled] = useState(false); // acara batal disembunyikan kecuali admin menyalakannya
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedRehearsal, setSelectedRehearsal] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  // Tampilan HP (seperti kalender iPhone): kotak bulan hanya berisi titik warna; ketuk tanggal untuk melihat agenda, ketuk agenda untuk rincian.
  const asideRef = useRef<HTMLElement>(null);
  const [sheet, setSheet] = useState(false); // rincian terbuka (hanya berpengaruh di HP)
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selDayRaw, setSelDayRaw] = useState<string | null>(null);

  // ── drag & drop: orang "belum dijadwalkan" → acara di kalender
  const [dragPerson, setDragPerson] = useState<DropPerson | null>(null);
  const [dropOver, setDropOver] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ person: DropPerson; eventId: string } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [drafts, setDrafts] = useState<DraftItem[]>([]); // acara draf pada bulan yang tampil (hanya untuk yang boleh menerbitkan)
  const [publishOpen, setPublishOpen] = useState(false);
  const [detailKey, setDetailKey] = useState(0);
  const [dTab, setDTab] = useState<"saya" | "petugas" | "latihan" | "lagu">("saya"); // tab rincian ibadah di panel kanan
  const [dOpen, setDOpen] = useState<Record<string, boolean>>({}); // tim yang dibuka/dilipat manual
  useEffect(() => { setDTab("saya"); setDOpen({}); }, [selected]);
  const [flash, setFlash] = useState("");
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(""), 7000);
    return () => clearTimeout(t);
  }, [flash]);

  // Auto-scroll saat menyeret: browser hanya menggulir sedikit di tepi layar, jadi kalender di atas sulit dijangkau
  // dari rekap di bawah. Selama ada kartu yang diseret, dekatkan kursor ke tepi atas/bawah → halaman menggulir sendiri
  // (makin dekat tepi makin cepat).
  useEffect(() => {
    if (!dragPerson) return;
    let y = -1, last = 0, raf = 0;
    const TOP = 130, BOTTOM = 120, MAX = 30; // TOP sudah termasuk header lengket (~88px)
    const onOver = (ev: DragEvent) => { y = ev.clientY; last = Date.now(); };
    const tick = () => {
      // berhenti menggulir jika kursor sudah tidak mengirim kabar (keluar jendela / drag selesai)
      if (y >= 0 && Date.now() - last < 600) {
        const h = window.innerHeight;
        let dy = 0;
        if (y < TOP) dy = -Math.max(3, MAX * Math.pow((TOP - y) / TOP, 2));
        else if (h - y < BOTTOM) dy = Math.max(3, MAX * Math.pow((BOTTOM - (h - y)) / BOTTOM, 2));
        if (dy) window.scrollBy(0, dy);
      }
      raf = requestAnimationFrame(tick);
    };
    document.addEventListener("dragover", onOver);
    raf = requestAnimationFrame(tick);
    return () => { document.removeEventListener("dragover", onOver); cancelAnimationFrame(raf); };
  }, [dragPerson]);

  // Dipanggil dari rekap: klik nama → kalender hanya menampilkan jadwal orang itu. Klik lagi → filter dilepas.
  const pickPerson = useCallback((p: PersonLite | null) => {
    setMine(false); // "Jadwal saya" akan menimpa filter orang, jadi dimatikan
    setPerson(p);
    if (p) toolbarRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const grid =useMemo(() => monthGrid(year, month0), [year, month0]);
  const today = ymd(new Date());

  useEffect(() => {
    if (!canFilter) return;
    fetch("/api/v1/teams", { cache: "no-store" }).then((r) => (r.ok ? r.json() : { items: [] })).then((d) => setTeams((d.items as Team[]).map((t) => ({ id: t.id, name: t.name }))));
  }, [canFilter]);

  useEffect(() => {
    fetch("/api/v1/calendar-options", { cache: "no-store" }).then((r) => (r.ok ? r.json() : { groups: [] })).then((d) => setEvGroups(d.groups ?? []));
  }, [refreshKey]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const p = new URLSearchParams({ from: grid[0].iso, to: grid[grid.length - 1].iso });
    if (mine) p.set("mine", "true");
    if (teamId) p.set("teamTypeId", teamId);
    if (person) p.set("personId", person.id);
    if (evId) p.set("eventId", evId);
    if (canSeeCancelled && showCancelled) p.set("cancelled", "true");
    const r = await fetch(`/api/v1/events?${p}`, { cache: "no-store" });
    if (!r.ok) {
      setError((await r.json().catch(() => null))?.error?.message ?? "Gagal memuat kalender.");
      setEvents([]); setRehearsals([]); setMeetings([]); setBirthdays([]);
    } else {
      const d = await r.json();
      setEvents(d.items); setRehearsals(d.rehearsals ?? []); setMeetings(d.meetings ?? []); setBirthdays(d.birthdays ?? []); setMeetingGroups(d.meetingGroups ?? []); setNote(d.note ?? "");
    }
    setLoading(false);
  }, [grid, mine, teamId, person, evId, canSeeCancelled, showCancelled]);
  useEffect(() => { void load(); }, [load]);

  // pilih otomatis acara terdekat bila pilihan lama tidak ada di bulan ini
  useEffect(() => {
    if (selected && selectedRehearsal && rehearsals.some((r) => r.id === selectedRehearsal)) return; // latihan bisa jatuh di bulan lain dari acaranya
    if (events.length === 0) { setSelected(null); setSelectedRehearsal(null); return; }
    if (selected && !selectedRehearsal && events.some((e) => e.id === selected)) return;
    const upcoming = events.find((e) => ymd(e.startsAt) >= today) ?? events[0];
    setSelected(upcoming.id); setSelectedRehearsal(null);
  }, [events, rehearsals, selected, selectedRehearsal, today]);

  useEffect(() => {
    if (!selected) { setDetail(null); return; }
    let live = true;
    fetch(`/api/v1/events/${selected}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d) => { if (live) setDetail(d); });
    return () => { live = false; };
  }, [selected, detailKey]);

  // filter "kelompok rapat": hanya rapat kelompok terpilih
  const shownMeetings = useMemo(() => (groupId ? meetings.filter((x) => x.group.id === groupId) : meetings), [meetings, groupId]);
  useEffect(() => { if (selMeeting && !shownMeetings.some((x) => x.id === selMeeting)) setSelMeeting(null); }, [shownMeetings, selMeeting]);

  const byDay = useMemo(() => {
    const m = new Map<string, { e: CalEvent[]; r: CalRehearsal[]; m: CalMeeting[]; b: CalBirthday[] }>();
    const get = (k: string) => m.get(k) ?? m.set(k, { e: [], r: [], m: [], b: [] }).get(k)!;
    birthdays.forEach((b) => get(b.date).b.push(b));
    events.forEach((e) => get(ymd(e.startsAt)).e.push(e));
    rehearsals.forEach((r) => get(ymd(r.startsAt)).r.push(r));
    if (canSeeMeetings && showMeetings) shownMeetings.forEach((x) => get(ymd(x.startsAt)).m.push(x));
    return m;
  }, [events, rehearsals, birthdays, shownMeetings, showMeetings, canSeeMeetings]);

  const goMonth = (iso: string) => { const [y, m] = iso.split("-").map(Number); setYear(y); setMonth0(m - 1); setSheet(false); };
  // Acara dipilih → buka bulan yang relevan: bulan ini bila masih di antara awal latihan dan hari acara, kalau tidak bulan terdekat.
  const chooseEvent = (g: EvGroup | undefined, it: EvItem | undefined) => {
    if (!g || !it) { setEvGroup(""); setEvId(""); return; }
    setEvGroup(g.key); setEvId(it.id); setSelected(null); setSelectedRehearsal(null);
    goMonth(today < it.first ? it.first : today > it.last ? it.last : today);
  };
  const pickGroup = (key: string) => {
    const g = evGroups.find((x) => x.key === key);
    if (!g) return chooseEvent(undefined, undefined);
    chooseEvent(g, g.items.find((i) => i.last >= today) ?? g.items[g.items.length - 1]);
  };
  const curGroup = evGroups.find((g) => g.key === evGroup);
  const curItem = curGroup?.items.find((i) => i.id === evId);
  const move = (delta: number) => {
    const d = new Date(Date.UTC(year, month0 + delta, 1));
    setYear(d.getUTCFullYear()); setMonth0(d.getUTCMonth());
    setSheet(false);
  };

  // Tanggal terpilih di tampilan HP: bawaannya hari ini (bila di bulan ini), jika tidak tanggal 1.
  const monthKey = `${year}-${String(month0 + 1).padStart(2, "0")}`;
  const selDay = selDayRaw && selDayRaw.startsWith(monthKey) ? selDayRaw : today.startsWith(monthKey) ? today : `${monthKey}-01`;
  // Tombol plus memakai tanggal terpilih (hanya ada di tampilan HP) sebagai tanggal awal formulir Buat jadwal.
  useEffect(() => {
    setCalendarDay(window.matchMedia("(max-width: 767px)").matches ? selDay : null);
    return () => setCalendarDay(null);
  }, [selDay]);

  useEffect(() => {
    if (!canPublish) return;
    let live = true;
    fetch(`/api/v1/events/drafts?month=${monthKey}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : { items: [] })).then((d) => { if (live) setDrafts(d.items ?? []); });
    return () => { live = false; };
  }, [canPublish, monthKey, refreshKey]);
  const monthLabel = `${MONTHS[month0]} ${year}`;  const agenda = useMemo<AgendaRow[]>(() => {
    const d = byDay.get(selDay);
    if (!d) return [];
    const rows: AgendaRow[] = [];
    d.e.forEach((e) => rows.push({ key: `e-${e.id}`, kind: "E", id: e.id, title: e.title, sub: `${e.room.name}${e.mySeat ? ` · Saya: ${e.mySeat}` : ""}`, start: e.startsAt, end: e.endsAt, dot: toneFor(e.title, e.colorKey).dot, cancelled: e.status === "CANCELLED", draft: e.status === "DRAFT" }));
    d.r.forEach((r) => rows.push({ key: `r-${r.id}`, kind: "R", id: r.id, eventId: r.eventId, title: rehearsalTitle(r.seq, r.eventTitle, r.eventStartsAt, r.teamLabel, r.rehKind), sub: `${r.room.name}${r.mine ? " · Saya wajib hadir" : ""}`, start: r.startsAt, end: r.endsAt, dot: REHEARSAL_TONE.dot }));
    d.m.forEach((x) => rows.push({ key: `m-${x.id}`, kind: "M", id: x.id, title: x.displayTitle, sub: x.room.name, start: x.startsAt, end: x.endsAt, dot: RAPAT_TONE.dot }));
    return rows.sort((a, b) => a.start.localeCompare(b.start));
  }, [byDay, selDay]);
  const openRow = (r: AgendaRow) => {
    if (r.kind === "E") { setSelected(r.id); setSelectedRehearsal(null); setSelMeeting(null); setSelBirthday(null); }
    else if (r.kind === "R") { setSelected(r.eventId ?? null); setSelectedRehearsal(r.id); setSelMeeting(null); setSelBirthday(null); }
    else { setSelMeeting(r.id); setSelBirthday(null); }
    setSheet(true);
    setTimeout(() => asideRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
  };
  const pickBirthday = (b: CalBirthday) => {
    setSelBirthday(bKey(b)); setSelMeeting(null);
    setSheet(true);
    setTimeout(() => asideRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
  };
  const selBirthdayInfo = selBirthday ? birthdays.find((b) => bKey(b) === selBirthday) : undefined;
  const rowOn = (r: AgendaRow) => sheet && (r.kind === "E" ? selected === r.id && !selectedRehearsal && !selMeeting : r.kind === "R" ? selectedRehearsal === r.id && !selMeeting : selMeeting === r.id);
  const activeFilters = [mine, teamId, person, evId, groupId, canSeeMeetings && !showMeetings, canSeeCancelled && showCancelled].filter(Boolean).length;

  const sections = useMemo(() => {
    if (!detail) return [];
    // posisi yang belum diisi tidak ditampilkan; tim tanpa orang sama sekali ikut disembunyikan
    return detail.teams.map((t) => ({ title: t.name, seats: detail.seats.filter((s) => s.teamTypeId === t.teamTypeId && s.person) })).filter((x) => x.seats.length > 0);
  }, [detail]);

  const panelOther = !!selBirthday || !!selMeeting; // panel samping sedang menampilkan ulang tahun atau rapat: acara dan latihan tidak ditandai
  const selEvent = events.find((e) => e.id === selected);
  const selRehearsal = detail && selectedRehearsal ? detail.rehearsals.find((r) => r.id === selectedRehearsal) : undefined;
  const tone = detail ? toneFor(detail.title, detail.colorKey) : null;
  const st = detail ? (STATUS_LABEL[detail.status] ?? STATUS_LABEL.DRAFT) : null;
  const seg = (on: boolean) => `h-9 rounded-[9px] px-4 text-[13px] font-bold max-md:flex-1 ${on ? "bg-white text-[var(--primary-ink)] shadow-sm" : "text-[var(--ink-2)]"}`;
  const viewSwitch = (
    <div className="flex gap-0.5 rounded-xl bg-[#e7e9f3] p-1" role="group" aria-label="Tampilan jadwal">
      <button onClick={() => setMine(false)} className={seg(!mine)}>Semua jadwal</button>
      <button onClick={() => setMine(true)} className={seg(mine)} disabled={!hasPerson} title={hasPerson ? "" : "Akun belum dihubungkan ke data orang"}>Jadwal saya</button>
    </div>
  );
  const resetFilters = () => { setEvGroup(""); setEvId(""); setMine(false); setTeamId(""); setPerson(null); setGroupId(""); setShowMeetings(true); setShowCancelled(false); };

  return (
    <>
      <div ref={toolbarRef} className={`flex flex-col gap-3 ${stickyPage}`}>
        {/* Baris 1: pindah bulan di kiri, cara melihat jadwal di kanan (HP: tombol Filter) */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-xl bg-[#e7e9f3] p-1 max-md:flex-1" role="group" aria-label="Pilih bulan">
            <button onClick={() => move(-1)} className="grid size-9 place-items-center rounded-[9px] font-bold text-[var(--ink-2)] hover:bg-white/70" aria-label="Bulan sebelumnya">‹</button>
            <span className="min-w-36 px-2 text-center text-[14px] font-extrabold max-md:min-w-0 max-md:flex-1">{MONTHS[month0]} {year}</span>
            <button onClick={() => move(1)} className="grid size-9 place-items-center rounded-[9px] font-bold text-[var(--ink-2)] hover:bg-white/70" aria-label="Bulan berikutnya">›</button>
          </div>
          <button onClick={() => { setYear(start.y); setMonth0(start.m0); }} className="h-11 rounded-xl border border-[var(--line)] bg-white px-4 text-[13px] font-bold text-[var(--ink-2)] hover:bg-[#f3f4f9]">Hari ini</button>
          {canPublish && <PublishMonthButton drafts={drafts} monthLabel={monthLabel} onOpen={() => setPublishOpen(true)} />}
          <span className="flex-1 max-md:hidden" />
          <div className="max-md:hidden">{viewSwitch}</div>
          <button type="button" onClick={() => setFiltersOpen((v) => !v)} aria-expanded={filtersOpen}
            className={`flex h-11 items-center gap-2 rounded-xl border px-3.5 text-[13px] font-bold md:hidden ${filtersOpen || activeFilters > 0 ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-ink)]" : "border-[var(--line)] bg-white text-[var(--ink-2)]"}`}>
            Filter{activeFilters > 0 && <span className="grid size-5 place-items-center rounded-full bg-[var(--primary)] text-[11px] font-extrabold text-white">{activeFilters}</span>}
          </button>
        </div>
        {/* Baris 2: filter berlabel, gaya sama dengan halaman daftar lain (HP: terbuka lewat tombol Filter) */}
        <div className={`${filtersOpen ? "flex" : "hidden"} flex-wrap items-end gap-3 md:flex`} role="search">
          <div className="w-full md:hidden">{viewSwitch}</div>
          {evGroups.length > 0 && (
            <>
              <FSelect label="Acara" value={evGroup} onChange={pickGroup} allLabel="Semua acara" options={evGroups.map((g) => ({ value: g.key, label: g.label }))} />
              {curGroup && curGroup.items.length > 1 && (
                <FSelect label="Tanggal" value={evId} onChange={(id) => { if (id) chooseEvent(curGroup, curGroup.items.find((i) => i.id === id)); }}
                  options={curGroup.items.map((i) => ({ value: i.id, label: dayLong(i.last) }))} />
              )}
            </>
          )}
          {canFilter && (
            <>
              <FSelect label="Tim" value={teamId} onChange={setTeamId} allLabel="Semua tim" options={teams.map((t) => ({ value: t.id, label: t.name }))} />
              <PersonFilter value={person} onChange={setPerson} />
            </>
          )}
          {canSeeMeetings && showMeetings && meetingGroups.length > 0 && (
            <FSelect label="Kelompok rapat" value={groupId} onChange={setGroupId} allLabel="Semua kelompok" options={meetingGroups.map((g) => ({ value: g.id, label: g.name }))} />
          )}
          {(canSeeMeetings || canSeeCancelled) && (
            <FToggles label="Tampilkan">
              {canSeeMeetings && (
                <FToggle on={showMeetings} onClick={toggleMeetings} color={RAPAT_TONE.dot} title={showMeetings ? "Sembunyikan rapat dari kalender" : "Tampilkan rapat di kalender"}>
                  Rapat{shownMeetings.length > 0 && <span className="text-xs font-bold opacity-70">({shownMeetings.length})</span>}
                </FToggle>
              )}
              {canSeeCancelled && (
                <FToggle on={showCancelled} onClick={() => setShowCancelled((v) => !v)} color="#B42318" danger title={showCancelled ? "Sembunyikan acara batal" : "Tampilkan acara batal (hanya terlihat oleh admin)"}>Acara batal</FToggle>
              )}
            </FToggles>
          )}
          {activeFilters > 0 && <button type="button" onClick={resetFilters} className="h-11 rounded-xl px-3 text-[13px] font-bold text-[var(--primary-ink)] hover:bg-[var(--primary-soft)]">Atur ulang</button>}
        </div>
      </div>

      {curItem && curGroup && (
        <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-[var(--primary-soft)] px-4 py-3 text-sm font-semibold text-[var(--primary-ink)]">
          <span className="min-w-0 flex-1">
            Hanya menampilkan <b>{curGroup.label}</b>{curGroup.items.length > 1 ? ` · ${dayLong(curItem.last)}` : ""} dan jadwal latihannya.
            {curItem.first < curItem.last && <> Latihan mulai {dayLong(curItem.first)}.</>}
          </span>
          {curItem.first < curItem.last && (
            <span className="flex gap-1.5">
              <button type="button" onClick={() => goMonth(curItem.first)} className="h-8 rounded-lg bg-white px-3 text-xs font-bold hover:brightness-95">Awal latihan</button>
              <button type="button" onClick={() => goMonth(curItem.last)} className="h-8 rounded-lg bg-white px-3 text-xs font-bold hover:brightness-95">Hari acara</button>
            </span>
          )}
        </p>
      )}
      {error && <p role="alert" className="rounded-xl bg-[#FBE4E4] px-4 py-3 text-sm font-semibold text-[#9B1C1C]">{error}</p>}
      {note && mine && <p className="rounded-xl bg-[var(--gold-soft)] px-4 py-3 text-sm font-semibold text-[#6F4304]">{note}</p>}
      {flash && (
        <p role="status" className="flex items-center justify-between gap-3 rounded-xl bg-[#E3F3E7] px-4 py-3 text-sm font-semibold text-[#1B6B34]">
          <span>{flash}</span>
          <button type="button" onClick={() => setFlash("")} className="rounded-lg px-2 py-1 text-xs font-bold hover:bg-white/60">Tutup</button>
        </p>
      )}
      {dragPerson && (
        <>
          <div aria-hidden className="pointer-events-none fixed inset-x-0 top-[var(--header-h)] z-40 flex h-12 items-start justify-center bg-gradient-to-b from-[var(--primary)]/25 to-transparent pt-1">
            <span className="rounded-full bg-[var(--primary)] px-3 py-1 text-[11px] font-bold text-white shadow">▲ Dekatkan ke tepi atas untuk gulir naik</span>
          </div>
          <div aria-hidden className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex h-12 items-end justify-center bg-gradient-to-t from-[var(--primary)]/25 to-transparent pb-1">
            <span className="rounded-full bg-[var(--primary)] px-3 py-1 text-[11px] font-bold text-white shadow">▼ Dekatkan ke tepi bawah untuk gulir turun</span>
          </div>
        </>
      )}
      {dialog && drop && (
        <AssignDropDialog
          person={dialog.person} eventId={dialog.eventId} perms={drop}
          onClose={() => setDialog(null)}
          onDone={(msg) => {
            const id = dialog.eventId;
            setDialog(null); setFlash(msg);
            setSelected(id); setSelectedRehearsal(null); setSelMeeting(null); setSelBirthday(null);
            setDetailKey((k) => k + 1); setRefreshKey((k) => k + 1);
            void load();
          }}
        />
      )}

      {publishOpen && drafts.length > 0 && (
        <PublishMonthDialog drafts={drafts} month0={month0} year={year} onClose={() => setPublishOpen(false)}
          onDone={() => { setDetailKey((k) => k + 1); setRefreshKey((k) => k + 1); void load(); }} />
      )}

      <div className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-5 max-md:contents">
        <section className="overflow-hidden rounded-[20px] border border-[var(--line)] bg-white max-md:order-1 max-md:w-full" aria-busy={loading}>
          {/* HP: hanya titik warna per tanggal, seperti kalender iPhone */}
          <div className="md:hidden">
            <div className="grid grid-cols-7 border-b border-[var(--line)] bg-[var(--surface-2)]">
              {WEEKDAYS.map((w, i) => <div key={w} className={`py-2 text-center text-[11px] font-bold tracking-[0.04em] ${i === 0 ? "text-[var(--gold-ink)]" : "text-[var(--ink-2)]"}`}>{w}</div>)}
            </div>
            <div key={slideKey} className={`grid grid-cols-7 ${slideCls}`}>
              {grid.map((c) => {
                if (!c.inMonth) return <div key={c.iso} className="h-[60px] border-b border-[var(--line-2)]" aria-hidden="true" />;
                const d = byDay.get(c.iso);
                const dots: string[] = [];
                d?.e.forEach((e) => { const col = toneFor(e.title, e.colorKey).dot; if (!dots.includes(col)) dots.push(col); });
                if (d?.r.length && !dots.includes(REHEARSAL_TONE.dot)) dots.push(REHEARSAL_TONE.dot);
                if (d?.m.length && !dots.includes(RAPAT_TONE.dot)) dots.push(RAPAT_TONE.dot);
                if (d?.b.length) dots.push(BIRTHDAY_TONE.dot);
                const count = d ? d.e.length + d.r.length + d.m.length : 0;
                const isToday = c.iso === today;
                const on = c.iso === selDay;
                const mk = markerOf(d?.e);
                return (
                  <button key={c.iso} type="button" onClick={() => { setSelDayRaw(c.iso); setSheet(false); }} aria-pressed={on}
                    aria-label={`${dayLong(c.iso)}${count ? `, ${count} kegiatan` : ""}${d?.b.length ? `, ulang tahun ${d.b.map((x) => x.name).join(", ")}` : ""}`}
                    className="flex h-[60px] flex-col items-center gap-1 border-b border-[var(--line-2)] pt-1.5">
                    <span className="relative"><MarkerRing marker={mk?.marker} color={mk?.color ?? MARK_RED} /><MarkerSticker marker={mk?.marker} className="-right-[4px] -top-[6px] size-[17px]" />
                    <span className={`grid size-8 place-items-center rounded-full text-[15px] font-bold ${isToday ? "bg-[var(--primary)] text-white" : on ? "bg-[var(--primary-soft)] text-[var(--primary-ink)] ring-2 ring-[var(--primary)]" : c.weekday === 0 ? "text-[var(--gold-ink)]" : "text-[var(--ink)]"}`}>{c.day}</span></span>
                    <span className="flex h-[6px] items-center gap-[3px]" aria-hidden="true">
                      {dots.slice(0, 4).map((col) => <span key={col} className="size-[6px] rounded-full" style={{ background: col }} />)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="hidden overflow-x-auto md:block">
            <div className="min-w-[640px]">
              <div className="grid grid-cols-7 border-b border-[var(--line)] bg-[var(--surface-2)]">
                {WEEKDAYS.map((w, i) => (
                  <div key={w} className={`px-3.5 py-3 text-xs font-bold tracking-[0.06em] ${i === 0 ? "text-[var(--gold-ink)]" : "text-[var(--ink-2)]"}`}>{w}</div>
                ))}
              </div>
              <div key={slideKey} className={`grid grid-cols-7 ${slideCls}`}>
                {grid.map((c) => {
                  const d = byDay.get(c.iso);
                  const isToday = c.iso === today;
                  const mk = markerOf(d?.e);
                  return (
                    <div key={c.iso} className={`relative flex min-h-[136px] flex-col gap-[5px] border-b border-r border-[var(--line-2)] p-2 pt-2.5 ${c.inMonth ? (c.weekday === 0 ? "bg-[#FFFCF5]" : "bg-white") : "bg-[var(--surface-2)]"}`}>
                      <span className="relative self-start"><MarkerRing marker={mk?.marker} color={mk?.color ?? MARK_RED} /><MarkerSticker marker={mk?.marker} className="-right-[11px] -top-[9px] size-[22px]" />
                        <span className={`grid h-[26px] min-w-[26px] place-items-center rounded-full px-1 text-[13px] font-bold ${isToday ? "bg-[var(--primary)] text-white" : c.inMonth ? "text-[var(--ink)]" : "text-[#A9ADC3]"}`}>{c.day}</span></span>
                      {d && d.b.length > 0 && (
                        <div className="flex flex-col gap-[3px]">
                          {d.b.map((x) => (
                            <button key={x.personId} type="button" onClick={() => pickBirthday(x)} title={`Ulang tahun: ${x.name}`}
                              className="flex min-h-[24px] w-full items-center gap-1.5 rounded-lg px-2 py-[2px] text-left text-[11.5px] font-bold leading-tight hover:brightness-95"
                              style={{ background: BIRTHDAY_TONE.bg, color: BIRTHDAY_TONE.fg, boxShadow: bKey(x) === selBirthday ? `0 0 0 2px ${BIRTHDAY_TONE.dot}` : undefined, opacity: c.iso < today ? 0.7 : 1 }}>
                              <span aria-hidden="true">🎂</span><span className="min-w-0 truncate">{x.name}</span>
                            </button>
                          ))}
                        </div>
                      )}
                      {d?.e.map((e) => {
                        const t = toneFor(e.title, e.colorKey);
                        const cancelled = e.status === "CANCELLED";
                        const droppable = !!dragPerson && !cancelled;
                        const over = droppable && dropOver === e.id;
                        return (
                          <button key={e.id} onClick={() => { setSelected(e.id); setSelectedRehearsal(null); setSelMeeting(null); setSelBirthday(null); }}
                            onDragOver={(ev) => { if (droppable) { ev.preventDefault(); ev.dataTransfer.dropEffect = "copy"; } }}
                            onDragEnter={() => { if (droppable) setDropOver(e.id); }}
                            onDragLeave={() => setDropOver((cur) => (cur === e.id ? null : cur))}
                            onDrop={(ev) => {
                              ev.preventDefault();
                              setDropOver(null);
                              if (droppable && dragPerson) { setDialog({ person: dragPerson, eventId: e.id }); setDragPerson(null); }
                            }}
                            className={`flex min-h-[30px] w-full items-center gap-1.5 rounded-lg px-2 py-[3px] text-left text-[11.5px] font-bold leading-tight transition-transform hover:brightness-95 ${over ? "scale-[1.04]" : ""} ${cancelled ? "line-through" : ""} ${e.status === "DRAFT" ? "outline-dashed outline-1 outline-offset-[-1px]" : ""} ${dragPerson ? "[&_*]:pointer-events-none" : ""} ${over ? "scale-[1.03]" : ""}`}
                            style={{
                              background: t.bg, color: t.fg, outlineColor: t.dot,
                              boxShadow: over ? `0 0 0 3px ${t.dot}, 0 8px 16px -8px ${t.dot}` : droppable ? `0 0 0 1.5px ${t.dot}99` : e.id === selected && !selectedRehearsal && !panelOther ? `0 0 0 2px ${t.dot}` : undefined,
                              opacity: dragPerson && !cancelled ? 1 : c.iso < today ? 0.62 : 1,
                            }}
                            title={`${e.title} — ${e.room.name}${e.mySeat ? ` · Saya: ${e.mySeat}` : ""}`}>
                            <span className="size-[7px] flex-none rounded-full" style={{ background: t.dot }} aria-hidden="true" />
                            <span className="min-w-0 truncate">{hm(e.startsAt)} {t.short}</span>
                            {e.mySeat && <span className="whitespace-nowrap ml-auto flex-none rounded-full bg-white/70 px-1.5 text-[10px]">Saya</span>}
                          </button>
                        );
                      })}
                      {d?.m.map((x) => (
                        <button key={x.id} onClick={() => { setSelMeeting(x.id); setSelBirthday(null); }} title={`${x.displayTitle} — ${x.room.name}`}
                          className="flex min-h-[30px] w-full items-start gap-1.5 rounded-lg px-2 py-1 text-left text-[11.5px] font-bold leading-tight hover:brightness-95"
                          style={{ background: RAPAT_TONE.bg, color: RAPAT_TONE.fg, boxShadow: x.id === selMeeting ? `0 0 0 2px ${RAPAT_TONE.dot}` : undefined, opacity: c.iso < today ? 0.62 : 1 }}>
                          <span className="mt-[3px] size-[7px] flex-none rounded-full" style={{ background: RAPAT_TONE.dot }} aria-hidden="true" />
                          <span className="min-w-0 break-words">{hm(x.startsAt)} {x.displayTitle}</span>
                        </button>
                      ))}
                      {d?.r.map((r) => {
                        // sesi milik acara yang sedang dibuka: abu lebih tua, huruf tebal, garis tepi paling tua agar semua tanggalnya terlihat
                        const ofSelected = !panelOther && !!detail && (r.eventId === selected || (detail.id === selected && detail.rehearsals.some((x) => x.startsAt === r.startsAt && x.endsAt === r.endsAt)));
                        return (
                        <button key={r.id} onClick={() => { setSelected(r.eventId); setSelectedRehearsal(r.id); setSelMeeting(null); setSelBirthday(null); }} title={`${rehearsalTitle(r.seq, r.eventTitle, r.eventStartsAt, r.teamLabel, r.rehKind)} (${r.room.name})${r.mine ? " · Saya wajib hadir" : ""}`}
                          className={`flex min-h-[30px] w-full items-center gap-1.5 rounded-lg px-2 py-[3px] text-left text-[11.5px] leading-tight hover:brightness-95 ${ofSelected ? "font-extrabold" : "font-bold"}`}
                          style={{ background: ofSelected ? "#D3D6E4" : REHEARSAL_TONE.bg, color: ofSelected ? "#1F2340" : REHEARSAL_TONE.fg, boxShadow: ofSelected ? `0 0 0 ${r.id === selectedRehearsal ? 3 : 2}px #2B2F4A` : r.id === selectedRehearsal && !panelOther ? `0 0 0 2px ${REHEARSAL_TONE.dot}` : undefined, opacity: ofSelected ? 1 : c.iso < today ? 0.62 : 1 }}>
                          <span className="size-[7px] flex-none rounded-full" style={{ background: REHEARSAL_TONE.dot }} aria-hidden="true" />
                          <span className="min-w-0 truncate">{hm(r.startsAt)} {isGladiKind(r.rehKind) ? kindName(r.rehKind) : "Latihan"}</span>
                          {r.mine && <span className="whitespace-nowrap ml-auto flex-none rounded-full bg-white/70 px-1.5 text-[10px]">Saya</span>}
                        </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-[18px] border-t border-[var(--line)] px-[18px] py-3.5 text-[12.5px] font-semibold text-[var(--ink-2)]">
            {[...legendEntries(events), ["Latihan", "#6B7090"], ...(canSeeMeetings && showMeetings ? [["Rapat", "#C0562D"]] : []), ["Ulang tahun", BIRTHDAY_TONE.dot]].map(([l, c]) => (
              <span key={l} className="flex items-center gap-[7px]"><span className="size-[9px] rounded-full" style={{ background: c }} />{l}</span>
            ))}
            <span className="flex-1" />
            <span>{loading ? "Memuat…" : <><CountUp value={events.length} /> acara · <CountUp value={rehearsals.length} /> latihan{canSeeMeetings && showMeetings && shownMeetings.length ? <> · <CountUp value={shownMeetings.length} /> rapat</> : null}{birthdays.length ? <> · <CountUp value={birthdays.length} /> ulang tahun</> : null}</>}</span>
          </div>
        </section>
        {/* HP: agenda untuk tanggal yang diketuk */}
        <section aria-label="Agenda tanggal terpilih" className="flex flex-col gap-2.5 md:hidden max-md:order-2 max-md:w-full">
          <div className="flex items-center gap-2.5">
            <span className="text-xs font-extrabold uppercase tracking-[0.07em] text-[var(--gold-ink)]">{dayLong(selDay)}</span>
            <span className="h-px flex-1 bg-[#E8E4D6]" />
          </div>
          {(byDay.get(selDay)?.b.length ?? 0) > 0 && <BirthdayCard items={byDay.get(selDay)!.b} />}
          {agenda.length === 0 ? (
            (byDay.get(selDay)?.b.length ?? 0) === 0 && <p className="rounded-2xl border border-[var(--line)] bg-white px-4 py-6 text-center text-sm font-semibold text-[var(--ink-2)]">{loading ? "Memuat…" : "Tidak ada kegiatan pada tanggal ini."}</p>
          ) : (
            <ul className="m-0 flex list-none flex-col overflow-hidden rounded-2xl border border-[var(--line)] bg-white p-0">
              {agenda.map((r) => (
                <li key={r.key} className="border-b border-[var(--line-2)] last:border-b-0">
                  <button type="button" onClick={() => openRow(r)} aria-pressed={rowOn(r)}
                    className={`flex w-full items-stretch gap-3 px-4 py-3 text-left ${rowOn(r) ? "bg-[var(--primary-soft)]" : ""}`}>
                    <span className="w-1 flex-none rounded-full" style={{ background: r.dot, opacity: r.cancelled ? 0.4 : 1 }} aria-hidden="true" />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className={`text-[15px] font-extrabold leading-snug ${r.cancelled ? "line-through" : ""}`}>{r.title}</span>
                      <span className="text-[13px] font-medium text-[var(--ink-2)]">{r.sub}{r.draft ? " · Draf" : ""}{r.cancelled ? " · Dibatalkan" : ""}</span>
                    </span>
                    <span className="flex flex-none flex-col items-end text-[13.5px] font-semibold tabular-nums"><span>{hm(r.start)}</span><span className="text-[var(--ink-2)]">{hm(r.end)}</span></span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <div className="max-md:order-4 max-md:w-full">
          <ServiceSummary year={year} month0={month0} teamId={canFilter ? teamId : ""} myPersonId={myPersonId} activePersonId={person?.id ?? null} onPickPerson={pickPerson}
            canDrag={!!drop} onDragPerson={setDragPerson} refreshKey={refreshKey} />
        </div>
        </div>

        <aside ref={asideRef} className={`${sheet ? "" : "max-md:hidden"} lg:sticky lg:top-[calc(var(--header-h)+16px)] lg:max-h-[calc(100vh-var(--header-h)-32px)] lg:self-start lg:overflow-y-auto flex min-w-[300px] max-md:min-w-0 max-w-[400px] flex-[1_1_320px] flex-col gap-[18px] rounded-[20px] border border-[var(--line)] bg-white p-[22px] max-md:order-3 max-md:w-full max-md:min-w-0 max-md:max-w-none max-md:scroll-mt-28`} aria-live="polite">
          <button type="button" onClick={() => setSheet(false)} className="-mb-2 flex h-9 items-center gap-1.5 self-end rounded-lg px-2.5 text-[13px] font-bold text-[var(--primary-ink)] hover:bg-[var(--primary-soft)] md:hidden">Tutup ✕</button>
          {selBirthdayInfo ? (
            <BirthdayPanel b={selBirthdayInfo} />
          ) : selMeeting ? (
            <MeetingPanel id={selMeeting} onClose={() => setSelMeeting(null)} />
          ) : !detail || !tone || !st ? (
            <p className="py-10 text-center text-sm font-semibold text-[var(--ink-2)]">{events.length === 0 && (!canSeeMeetings || !showMeetings || shownMeetings.length === 0) && !loading ? "Tidak ada acara pada tampilan ini." : "Pilih acara di kalender untuk melihat detailnya."}</p>
          ) : selRehearsal ? (
            <RehearsalPanel detail={detail} reh={selRehearsal} label={(() => { const c = rehearsals.find((x) => x.id === selRehearsal.id); return c ? rehearsalTitle(c.seq, c.eventTitle, c.eventStartsAt, c.teamLabel, c.rehKind) : rehearsalTitle(selRehearsal.seq, detail.title, detail.startsAt, selRehearsal.teamLabel, selRehearsal.rehKind); })()} myPersonId={myPersonId} canEdit={canOpenEvent(canEdit, drop, detail.teams) || ownedEventIds.includes(detail.id)} onBack={() => setSelectedRehearsal(null)} />
          ) : (
            <>
              <div className="flex items-center gap-4">
                <div className="flex h-[76px] w-16 flex-none flex-col items-center justify-center rounded-t-[32px] rounded-b-[10px] leading-[1.1]" style={{ background: tone.bg, color: tone.fg, border: `1.5px solid ${tone.dot}` }}>
                  <span className="text-[11px] font-bold uppercase tracking-[0.06em]">{WEEKDAYS[new Date(`${ymd(detail.startsAt)}T00:00:00Z`).getUTCDay()]}</span>
                  <span className="text-[26px] font-extrabold">{ymd(detail.startsAt).slice(8)}</span>
                  <span className="text-[11px] font-bold">{MONTHS[Number(ymd(detail.startsAt).slice(5, 7)) - 1].slice(0, 3)}</span>
                </div>
                <div className="flex min-w-0 flex-col gap-1.5">
                  <h2 className="text-[19px] font-extrabold leading-tight tracking-tight">{detail.title}</h2>
                  <span className="whitespace-nowrap self-start rounded-full px-2.5 py-[3px] text-xs font-bold" style={{ background: st.bg, color: st.fg }}>{st.text}</span>
                </div>
              </div>
              <div className="flex flex-col gap-2 text-sm">
                <div className="grid grid-cols-2 gap-2">
                  <div className="flex flex-col gap-0.5 rounded-xl bg-[var(--bg)] px-3 py-2"><span className="text-[11.5px] font-semibold text-[var(--ink-2)]">Waktu</span><span className="font-bold">{hm(detail.startsAt)}–{hm(detail.endsAt)}</span></div>
                  {detail.attendance && <div className="flex flex-col gap-0.5 rounded-xl bg-[var(--bg)] px-3 py-2"><span className="text-[11.5px] font-semibold text-[var(--ink-2)]">Kehadiran</span><span className="font-bold"><CountUp value={detail.attendance.total} /> orang</span></div>}
                  <div className={`flex flex-col gap-0.5 rounded-xl bg-[var(--bg)] px-3 py-2 ${detail.attendance ? "col-span-2" : ""}`}><span className="text-[11.5px] font-semibold text-[var(--ink-2)]">Ruangan</span><span className="break-words font-bold">{detail.room.name}</span></div>
                </div>
                {detail.attendance?.note && <p className="m-0 break-words text-xs font-medium text-[var(--ink-2)]">{detail.attendance.note}</p>}
              </div>
              <OnlineInfo online={detail.online} />
              {(detail.theme || detail.padus || detail.bandMode === "NO_BAND") && (
                <div className="flex flex-col gap-2 rounded-xl bg-[var(--bg)] px-3 py-2">
                  {detail.theme && <ThemeText key={detail.id} text={detail.theme} />}
                  {detail.padus && <div className="flex flex-col gap-0.5"><span className="text-[11.5px] font-semibold text-[var(--ink-2)]">Padus</span><span className="break-words text-sm font-bold">{detail.padus}</span></div>}
                  {detail.bandMode === "NO_BAND" && <span className="self-start whitespace-nowrap rounded-full bg-[var(--gold-soft)] px-2.5 py-[3px] text-xs font-bold text-[#6F4304]">No Band</span>}
                </div>
              )}

              {(() => {
                const isMe = (x: { person: { id: string } | null }) => !!myPersonId && x.person?.id === myPersonId;
                const mine = sections.flatMap((g) => g.seats.filter(isMe).map((x) => ({ team: g.title, label: x.label, req: detail.rehearsals.some((r) => r.participantIds?.includes(x.id)) })));
                const hasReh = detail.rehearsals.length > 0;
                const myReh = detail.rehearsals.filter((r) => iAmInSession(r, detail.seats, myPersonId));
                const showSongs = !!detail.songs && detail.status !== "CANCELLED";
                const avail: ("saya" | "petugas" | "latihan" | "lagu")[] = [...(mine.length > 0 ? (["saya"] as const) : []), "petugas", ...(hasReh ? (["latihan"] as const) : []), ...(showSongs ? (["lagu"] as const) : [])];
                const view = avail.includes(dTab) ? dTab : avail[0]!;
                const tabBtn = (on: boolean) => `h-9 flex-1 rounded-full text-[13px] font-bold ${on ? "bg-white text-[var(--primary-ink)] shadow-sm" : "text-[var(--ink-2)]"}`;
                return (
                  <>
                    {avail.length > 1 && (
                      <div role="tablist" aria-label="Bagian rincian" className="flex gap-1 rounded-full bg-[var(--bg)] p-1">
                        {avail.map((k) => <button key={k} role="tab" type="button" aria-selected={view === k} onClick={() => setDTab(k)} className={tabBtn(view === k)}>{k === "saya" ? "Saya" : k === "petugas" ? "Petugas" : k === "latihan" ? `Latihan${detail.rehearsals.length > 1 ? ` · ${detail.rehearsals.length}` : ""}` : "Lagu"}</button>)}
                      </div>
                    )}

                    {view === "saya" && mine.length > 0 && (
                      <div className="flex flex-col gap-1.5 rounded-xl bg-[var(--primary-soft)] p-3.5">
                        <span className="text-[11px] font-extrabold uppercase tracking-[0.07em] text-[var(--primary-ink)]">Posisi saya</span>
                        {mine.map((m, i) => <span key={i} className="flex flex-wrap items-center gap-2 text-[15px] font-extrabold text-[var(--primary-ink)]"><span>{m.label}<span className="font-semibold"> · {m.team}</span></span>{m.req && hasReh && <span className={REH_PILL}>Wajib latihan</span>}</span>)}
                        {myReh.length > 0 && <button type="button" onClick={() => setDTab("latihan")} className="mt-1 self-start rounded-lg py-1 text-left text-[13px] font-bold text-[var(--primary-ink)] hover:underline">Latihan saya: {myReh.length} sesi · lihat jadwal ›</button>}
                      </div>
                    )}

                    {view === "latihan" && hasReh && <RehearsalTab sessions={detail.rehearsals} seats={detail.seats} teams={detail.teams} myPersonId={myPersonId} eventStartsAt={detail.startsAt} onOpen={(id) => setSelectedRehearsal(id)} />}

                    {view === "lagu" && showSongs && <SongsCard songs={detail.songs!} eventTitle={detail.title} startsAt={detail.startsAt} />}

                    {view === "petugas" && (
                      <>
                        {sections.length === 0 && <p className="text-[13px] text-[var(--ink-2)]">Belum ada personel yang dijadwalkan.</p>}
                        {sections.map((s) => {
                          const open = dOpen[s.title] ?? (s.seats.some(isMe) || sections.length === 1);
                          return (
                            <div key={s.title} className="flex flex-col">
                              <button type="button" aria-expanded={open} onClick={() => setDOpen((o) => ({ ...o, [s.title]: !open }))} className="flex w-full items-center gap-2.5 text-left">
                                <span className="text-xs font-extrabold uppercase tracking-[0.07em] text-[var(--gold-ink)]">{s.title}</span>
                                {s.seats.some(isMe) && <span className="whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--primary-ink)]">Saya</span>}
                                <span className="h-px flex-1 bg-[#E8E4D6]" />
                                <span className="whitespace-nowrap text-xs font-semibold text-[var(--ink-2)]">{s.seats.length} orang <Chevron open={open} /></span>
                              </button>
                              <Collapse open={open}>{s.seats.map((seat) => (
                                <div key={seat.id} className="flex items-center justify-between gap-3 text-sm">
                                  <span className="font-medium text-[var(--ink-2)]">{seat.label}</span>
                                  <span className="flex items-center gap-2 text-right font-bold">
                                    {isMe(seat) && <span className="whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--primary-ink)]">Saya</span>}
                                    {seat.person?.name}
                                    {seat.person && seat.ministryName === "Pembicara" && (
                                      <span className="whitespace-nowrap rounded-full bg-[var(--gold-soft)] px-2 py-0.5 text-[11px] font-bold text-[#6F4304]" title={seat.person.originChurch ?? undefined}>{seat.person.origin === "LUAR" ? "Luar" : "Dalam"}</span>
                                    )}
                                  </span>
                                </div>
                              ))}</Collapse>
                            </div>
                          );
                        })}
                      </>
                    )}

                  </>
                );
              })()}
              {myPersonId && detail.status === "PUBLISHED" && sections.some((s) => s.seats.some((x) => x.person?.id === myPersonId)) && <AlertSection key={detail.id} kind="SERVICE" targetId={detail.id} />}
              {selEvent && <p className="text-xs font-semibold text-[var(--ink-2)]">{selEvent.seatsFilled} dari {selEvent.seatsTotal} kursi terisi</p>}
              {selEvent?.canAttend && !detail.attendance && <Link href={`/hadir/${detail.id}`} className="flex h-[46px] items-center justify-center rounded-xl bg-[var(--primary)] text-sm font-bold text-white hover:brightness-110">Isi kehadiran</Link>}
              {(canOpenEvent(canEdit, drop, detail.teams) || ownedEventIds.includes(detail.id)) && <Link href={`/jadwal/${detail.id}`} className="flex h-[46px] items-center justify-center rounded-xl border border-[#D0D3E8] text-sm font-bold text-[var(--primary-ink)] hover:bg-[#f3f4f9]">Buka &amp; edit jadwal</Link>}
            </>
          )}
        </aside>
      </div>
    </>
  );
}

/** Detail satu sesi latihan di panel kanan: tanggal, ruangan, catatan, dan siapa saja yang wajib hadir. */
/** HP: kartu merah muda "Ulang tahun" pada tanggal terpilih; satu baris per orang, nama di kiri dan gelembung biru komunitasnya di ujung kanan. Tanpa detail. */
function BirthdayCard({ items }: { items: CalBirthday[] }) {
  return (
    <div className="flex flex-col overflow-hidden rounded-2xl border pb-1" style={{ background: BIRTHDAY_TONE.bg, borderColor: BIRTHDAY_TONE.dot + "55", color: BIRTHDAY_TONE.fg }}>
      <span className="px-4 pt-3 text-xs font-extrabold uppercase tracking-[0.06em]">Ulang tahun</span>
      {items.map((b) => (
        <div key={b.personId} className="flex items-center gap-3 px-4 py-2.5">
          <span aria-hidden="true" className="text-lg leading-none">🎂</span>
          <span className="min-w-0 flex-1 break-words text-[15px] font-bold leading-snug">{b.name}</span>
          {b.communities.length > 0 && (
            <span className="flex max-w-[55%] flex-none flex-wrap justify-end gap-1.5">
              {b.communities.map((c) => (
                <span key={c} className="rounded-full bg-[var(--primary-soft)] px-2.5 py-1 text-[12.5px] font-bold leading-tight text-[var(--primary-ink)]">{c}</span>
              ))}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

/** Rincian satu ulang tahun di panel samping: tanggal, nama lengkap, dan komunitas yang diikuti. Usia sengaja tidak ditampilkan. */
function BirthdayPanel({ b }: { b: CalBirthday }) {
  const tone = BIRTHDAY_TONE;
  return (
    <>
      <div className="flex items-center gap-4">
        <div className="flex h-[76px] w-16 flex-none flex-col items-center justify-center rounded-t-[32px] rounded-b-[10px] leading-[1.1]" style={{ background: tone.bg, color: tone.fg, border: `1.5px solid ${tone.dot}` }}>
          <span className="text-[11px] font-bold uppercase tracking-[0.06em]">{WEEKDAYS[new Date(`${b.date}T00:00:00Z`).getUTCDay()]}</span>
          <span className="text-[26px] font-extrabold">{b.date.slice(8)}</span>
          <span className="text-[11px] font-bold">{MONTHS[Number(b.date.slice(5, 7)) - 1].slice(0, 3)}</span>
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <h2 className="break-words text-[19px] font-extrabold leading-tight tracking-tight">{b.name}</h2>
          <span className="self-start rounded-full px-2.5 py-[3px] text-xs font-bold" style={{ background: tone.bg, color: tone.fg }}>🎂 Ulang tahun</span>
        </div>
      </div>
      <p className="-mt-2 text-xs font-semibold text-[var(--ink-2)]">{dayLong(b.date)}</p>
      {b.fullName !== b.name && (
        <div className="flex flex-col gap-0.5 rounded-xl bg-[var(--bg)] px-3 py-2.5"><span className="text-[11.5px] font-semibold text-[var(--ink-2)]">Nama lengkap</span><span className="break-words text-sm font-bold">{b.fullName}</span></div>
      )}
      <div className="flex flex-col gap-2 rounded-xl bg-[var(--bg)] px-3 py-2.5">
        <span className="text-[11.5px] font-semibold text-[var(--ink-2)]">Komunitas</span>
        {b.communities.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {b.communities.map((c) => <span key={c} className="rounded-full bg-white px-2.5 py-1 text-[13px] font-bold text-[var(--primary-ink)] ring-1 ring-[var(--line)]">{c}</span>)}
          </div>
        ) : <span className="text-sm font-semibold text-[var(--ink-2)]">Belum tergabung dalam komunitas.</span>}
      </div>
    </>
  );
}

function RehearsalPanel({ detail, reh, label, myPersonId, canEdit, onBack }: { detail: Detail; reh: Detail["rehearsals"][number]; label: string; myPersonId: string | null; canEdit: boolean; onBack: () => void }) {
  const tone = REHEARSAL_TONE;
  const required = detail.seats.filter((s) => reh.participantIds?.includes(s.id)); // peserta wajib sesi ini
  const sections = detail.teams.map((t) => ({ title: t.name, seats: required.filter((s) => s.teamTypeId === t.teamTypeId && s.person) })).filter((x) => x.seats.length > 0);
  const mine = !!myPersonId && required.some((s) => s.person?.id === myPersonId);
  const filled = required.filter((s) => s.person).length;
  const [secOpen, setSecOpen] = useState<Record<string, boolean>>({}); // bawaan: terlipat, kecuali tim saya atau bila hanya ada satu tim
  return (
    <>
      <div className="flex items-center gap-4">
        <div className="flex h-[76px] w-16 flex-none flex-col items-center justify-center rounded-t-[32px] rounded-b-[10px] leading-[1.1]" style={{ background: tone.bg, color: tone.fg, border: `1.5px solid ${tone.dot}` }}>
          <span className="text-[11px] font-bold uppercase tracking-[0.06em]">{WEEKDAYS[new Date(`${ymd(reh.startsAt)}T00:00:00Z`).getUTCDay()]}</span>
          <span className="text-[26px] font-extrabold">{ymd(reh.startsAt).slice(8)}</span>
          <span className="text-[11px] font-bold">{MONTHS[Number(ymd(reh.startsAt).slice(5, 7)) - 1].slice(0, 3)}</span>
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <h2 className="text-[19px] font-extrabold leading-tight tracking-tight">{label}</h2>
          <div className="flex flex-wrap gap-1.5">
            <span className="whitespace-nowrap rounded-full px-2.5 py-[3px] text-xs font-bold" style={{ background: tone.bg, color: tone.fg }}>{kindName(reh.rehKind)}</span>
            {mine && <span className="whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2.5 py-[3px] text-xs font-bold text-[var(--primary-ink)]">Saya wajib hadir</span>}
          </div>
        </div>
      </div>
      <p className="-mt-2 text-xs font-semibold text-[var(--ink-2)]">{dayLong(reh.startsAt)}</p>
      <button type="button" onClick={onBack} className="-mt-3 self-start rounded-lg py-1 text-left text-xs font-bold text-[var(--primary-ink)] hover:underline">Untuk {detail.title} · {dayShort(detail.startsAt)} ›</button>
      <div className="flex gap-2.5">
        <div className="flex flex-1 flex-col gap-0.5 rounded-xl bg-[var(--bg)] px-3 py-2.5"><span className="text-[11.5px] font-semibold text-[var(--ink-2)]">Waktu</span><span className="text-sm font-bold">{hm(reh.startsAt)}–{hm(reh.endsAt)}</span></div>
        <div className="flex flex-1 flex-col gap-0.5 rounded-xl bg-[var(--bg)] px-3 py-2.5"><span className="text-[11.5px] font-semibold text-[var(--ink-2)]">Ruangan</span><span className="text-sm font-bold">{reh.room.name}</span></div>
      </div>
      {reh.note && (
        <div className="rounded-xl bg-[var(--gold-soft)] px-3.5 py-2.5 text-sm font-semibold text-[#6F4304]">{reh.note}</div>
      )}
      {reh.resultNote && (
        <div className="flex flex-col gap-0.5 rounded-xl bg-[var(--bg)] px-3.5 py-2.5"><span className="text-[11.5px] font-semibold text-[var(--ink-2)]">Catatan hasil latihan</span><span className="whitespace-pre-line break-words text-sm font-bold">{reh.resultNote}</span></div>
      )}

      {sections.map((s) => {
        const isMine = !!myPersonId && s.seats.some((x) => x.person?.id === myPersonId);
        const open = secOpen[s.title] ?? (isMine || sections.length === 1);
        return (
          <div key={s.title} className="flex flex-col">
            <button type="button" aria-expanded={open} onClick={() => setSecOpen((o) => ({ ...o, [s.title]: !open }))} className="flex w-full items-center gap-2.5 text-left">
              <span className="text-xs font-extrabold uppercase tracking-[0.07em] text-[var(--gold-ink)]">{s.title}</span>
              {isMine && <span className="whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--primary-ink)]">Saya</span>}
              <span className="h-px flex-1 bg-[#E8E4D6]" />
              <span className="whitespace-nowrap text-xs font-semibold text-[var(--ink-2)]">{s.seats.length} orang <Chevron open={open} /></span>
            </button>
            <Collapse open={open}>{s.seats.map((seat) => (
              <div key={seat.id} className="flex items-center justify-between gap-3 text-sm">
                <span className="font-medium text-[var(--ink-2)]">{seat.label}</span>
                <span className="flex items-center gap-2 text-right font-bold">
                  {seat.person && myPersonId && seat.person.id === myPersonId && <span className="whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--primary-ink)]">Saya</span>}
                  {seat.person?.name}
                </span>
              </div>
            ))}</Collapse>
          </div>
        );
      })}
      {sections.length === 0 && <p className="text-[13px] text-[var(--ink-2)]">{required.length === 0 ? "Belum ada kursi yang diwajibkan latihan di acara ini." : "Belum ada personel wajib latihan yang dijadwalkan."}</p>}
      {required.length > 0 && <p className="text-xs font-semibold text-[var(--ink-2)]">{filled} dari {required.length} kursi wajib latihan sudah terisi</p>}
      {canEdit && <Link href={`/jadwal/${detail.id}`} className="flex h-[46px] items-center justify-center rounded-xl border border-[#D0D3E8] text-sm font-bold text-[var(--primary-ink)] hover:bg-[#f3f4f9]">Buka &amp; edit jadwal</Link>}
    </>
  );
}

type MeetingInfo = {
  id: string; number: string; status: string; startsAt: string; endsAt: string; room: { name: string }; group: { id: string; name: string };
  displayTitle: string; locked: boolean; viewer: { isMember: boolean; canManage: boolean }; online?: OnlineDto | null;
  participants?: { id: string; name: string; isGuest: boolean; status: string }[];
  attendance?: { invited: number; present: number; percent: number; quorumMin: number | null; quorumMet: boolean | null } | null;
  attendeesPublic?: string[] | null;
};

/** Detail rapat di panel kanan. Anggota kelompok bisa membuka rapatnya; orang lain hanya melihat waktu dan ruangan. */
function MeetingPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const [m, setM] = useState<MeetingInfo | null>(null);
  useEffect(() => {
    let live = true;
    setM(null);
    fetch(`/api/v1/meetings/${id}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d) => { if (live) setM(d); });
    return () => { live = false; };
  }, [id]);
  if (!m) return <p className="py-10 text-center text-sm font-semibold text-[var(--ink-2)]">Memuat…</p>;
  const d = ymd(m.startsAt);
  const tone = RAPAT_TONE;
  return (
    <>
      <div className="flex items-center gap-4">
        <div className="flex h-[76px] w-16 flex-none flex-col items-center justify-center rounded-t-[32px] rounded-b-[10px] leading-[1.1]" style={{ background: tone.bg, color: tone.fg, border: `1.5px solid ${tone.dot}` }}>
          <span className="text-[11px] font-bold uppercase tracking-[0.06em]">{WEEKDAYS[new Date(`${d}T00:00:00Z`).getUTCDay()]}</span>
          <span className="text-[26px] font-extrabold">{d.slice(8)}</span>
          <span className="text-[11px] font-bold">{MONTHS[Number(d.slice(5, 7)) - 1].slice(0, 3)}</span>
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <h2 className="text-[19px] font-extrabold leading-tight tracking-tight">{m.displayTitle}</h2>
          <span className="self-start rounded-full px-2.5 py-[3px] text-xs font-bold" style={{ background: tone.bg, color: tone.fg }}>Rapat {m.group.name}</span>
        </div>
      </div>
      <div className="flex flex-col text-[13.5px]">
        {([["Tanggal", dayLong(m.startsAt)], ["Waktu", `${hm(m.startsAt)}–${hm(m.endsAt)}`], ["Ruangan", m.room.name]] as const).map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 border-t border-[var(--line-2)] py-2.5 last:border-b"><span className="font-medium text-[var(--ink-2)]">{k}</span><span className="text-right font-bold">{v}</span></div>
        ))}
      </div>
      <OnlineInfo online={m.online} showTheme />
      {m.locked && (
        <div className="flex items-start gap-3 rounded-[14px] border border-dashed border-[#c4c8dc] bg-[var(--bg)] p-3.5">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#565B76" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mt-px flex-none"><rect x="5" y="11" width="14" height="9" rx="2.5" /><path d="M8 11V8a4 4 0 018 0v3" /></svg>
          <span className="flex flex-col gap-1"><span className="text-[13.5px] font-extrabold text-[#3a3f58]">Isi rapat tertutup</span>
            <span className="text-[12.5px] font-medium leading-relaxed text-[var(--ink-2)]">Peserta, notulen, dan dokumen hanya untuk anggota {m.group.name}. Anda hanya melihat waktu dan ruangan.</span></span>
        </div>
      )}
      {m.viewer.isMember && m.participants && (
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center gap-2.5">
            <span className="text-xs font-extrabold uppercase tracking-[0.07em] text-[var(--gold-ink)]">Peserta{m.participants.length ? ` (${m.participants.length})` : ""}</span>
            <span className="h-px flex-1 bg-[#E8E4D6]" />
          </div>
          {m.participants.length === 0 && <p className="text-[13px] font-medium text-[var(--ink-2)]">Belum ada peserta yang diundang.</p>}
          {m.attendance && m.participants.length > 0 && (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] font-semibold text-[var(--ink-2)]">
              <span>{m.attendance.present} dari {m.attendance.invited} anggota hadir ({m.attendance.percent}%)</span>
              {m.attendance.quorumMin != null && m.attendance.quorumMet != null && (
                <span className="whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-extrabold" style={m.attendance.quorumMet ? { background: "#E3F3E7", color: "#1B6B34" } : { background: "#FBF0D9", color: "#6F4304" }}>
                  {m.attendance.quorumMet ? `Kuorum ${m.attendance.quorumMin}% terpenuhi` : `Belum kuorum ${m.attendance.quorumMin}%`}
                </span>
              )}
            </p>
          )}
          <div className="flex flex-wrap gap-1.5">
            {m.participants.slice(0, 12).map((p) => {
              const c = p.status === "PRESENT" ? "#2F9E57" : p.status === "EXCUSED" ? "#B7791F" : p.status === "ABSENT" ? "#C0392B" : "#A9ADC3";
              return (
                <span key={p.id} className="whitespace-nowrap flex items-center gap-1.5 rounded-full bg-[#eceef4] px-[10px] py-[3px] text-[12px] font-bold text-[#3a3f58]" title={p.isGuest ? "Tamu" : undefined}>
                  <span className="size-[7px] rounded-full" style={{ background: c }} aria-hidden="true" />{p.name}{p.isGuest ? " (tamu)" : ""}
                </span>
              );
            })}
            {m.participants.length > 12 && <span className="whitespace-nowrap rounded-full px-2 py-[3px] text-[12px] font-bold text-[var(--ink-2)]">+{m.participants.length - 12} lainnya</span>}
          </div>
        </div>
      )}
      {!m.viewer.isMember && m.attendeesPublic && m.attendeesPublic.length > 0 && (
        <div className="flex flex-col gap-1.5 border-t border-[var(--line-2)] pt-2.5 text-[13.5px]">
          <span className="font-medium text-[var(--ink-2)]">Peserta</span>
          <span className="font-bold leading-relaxed">{m.attendeesPublic.join(", ")}</span>
        </div>
      )}
      {(m.viewer.isMember || m.viewer.canManage) && (
        <Link href={`/rapat/${m.id}`} className="flex h-[46px] items-center justify-between rounded-xl bg-[var(--primary)] px-4 text-sm font-bold text-white hover:brightness-110">{m.viewer.isMember ? "Buka rapat" : "Kelola jadwal rapat"}<span aria-hidden="true">→</span></Link>
      )}
      <button type="button" onClick={onClose} className="self-center text-xs font-bold text-[var(--ink-2)] hover:underline">Tutup</button>
    </>
  );
}

/** Tema ibadah: dipotong dua baris; "Selengkapnya" di sisi kanan muncul hanya bila teksnya memang terpotong. */
function ThemeText({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const [over, setOver] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && !open) setOver(el.scrollHeight > el.clientHeight + 1);
  }, [text, open]);
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[11.5px] font-semibold text-[var(--ink-2)]">Tema ibadah</span>
        {(over || open) && <button type="button" className="text-xs font-bold text-[var(--primary-ink)]" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? "Ringkas" : "Selengkapnya"}</button>}
      </div>
      <span ref={ref} className={`whitespace-pre-line break-words text-sm font-bold ${open ? "" : "line-clamp-2"}`}>{text}</span>
    </div>
  );
}
