"use client";

import { AddButton, IconButton, RowActions } from "@/components/ui/Actions";
import { isEbmFixedTeam } from "@/lib/ebmAccess";
import Fab from "@/components/ui/Fab";
import Link from "next/link";
import { askConfirm } from "@/components/ui/Confirm";
import { showToast } from "@/components/ui/Toast";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { stickyPage } from "@/components/ui/sticky";
import RehearsalParticipants from "./RehearsalParticipants";
import SeatPicker from "./SeatPicker";
import { HintIcon, HintPanel, hintWarning } from "./LoadHint";
import type { LoadHint } from "@/lib/loadStats";
import { addToTime, btnDanger, btnGhost, btnPrimary, callApi, card, diffMin, errMsg, hmInput, inputCls } from "./api";
import { colorLabel, dayLong, dayShort, EVENT_MARKERS, hm, initials, MONTHS, STATUS_LABEL, teamTone, toneFor, WEEKDAYS, ymd } from "@/lib/ui";
import { hMinus, isGladiKind, kindName, KINDS } from "@/lib/rehearsalKind";
import SaveSummary, { type SummaryChange, type SummaryData, type SummaryEffect } from "@/components/ui/SaveSummary";
import RoomOptions from "@/components/ui/RoomOptions";
import NotifyStaff from "./NotifyStaff";
import SongsCard from "@/components/songs/SongsCard";
import type { SetlistView } from "@/lib/setlist";
import PublishPair, { type PublishChoice, type PublishPreview } from "./PublishPair";
import EventLook from "./EventLook";
import VenueInput from "./VenueInput";
import { EXTERNAL_ROOM, cleanVenue, venueProblem } from "@/lib/venueRules";
import OnlineFields from "@/components/online/OnlineFields";
import AudienceFields from "@/components/online/AudienceFields";
import { audienceBody, audienceFromIds, audienceProblem, emptyAudience, type AudienceValue } from "@/lib/audienceForm";
import { emptyOnline, onlineBody, onlineFromDto, onlineProblem, type OnlineValue } from "@/lib/onlineForm";

type Seat = {
  id: string; teamTypeId: string; ministryId: string; ministryName: string; slotNo: number; label: string; rehearsalRequired: boolean; bandOnly?: boolean;
  person: { id: string; name: string; origin: string; originChurch: string | null } | null;
  /** Kelompok penerbit petugas; jawaban bersedia dan ada tidaknya akun hanya terisi bagi pengatur (dan petugasnya sendiri). */
  group?: "TKI" | "EBM"; response?: "ACCEPTED" | "DECLINED" | null; hasAccount?: boolean;
};
type Detail = {
  createdBy: string | null; createdAt: string;
  id: string; number: string; title: string; status: string; attendanceMode: string; theme: string | null; padus: string | null; colorKey: string | null; marker: string | null; bandMode: "BAND" | "NO_BAND"; songs?: SetlistView | null; locked?: boolean; attendanceOpen?: boolean; attendance?: { mode: "COUNT" | "NAMES"; total: number; note: string | null; recordedAt: string | null } | null; startsAt: string; endsAt: string; durationMin: number;
  room: { id: string; name: string; isExternal?: boolean }; teams: { teamTypeId: string; name: string; extra?: boolean; committee?: boolean; group?: "TKI" | "EBM" }[]; seats: Seat[];
  /** Petugas terbit per kelompok (waktu terbit; null = draf) dan kelompok yang boleh diterbitkan akun ini. */
  staff?: { TKI: string | null; EBM: string | null }; canStaff?: ("TKI" | "EBM")[];
  isOnline?: boolean;
  audience?: { id: string; name: string }[]; // komunitas tujuan acara khusus; kosong = acara umum
  online?: { isOnline: boolean; url: string | null; canSeeLink: boolean; speaker: { personId: string | null; name: string } | null; communities: { id: string; name: string }[]; visibleTo: string } | null;
  /** Ibadah pasangan di hari yang sama (Minggu 1 dan 2): personelnya biasanya sama. */
  pair: { id: string; number: string; title: string; startsAt: string; filled: number; sessions: number; seats: { ministryId: string; slotNo: number; personId: string | null }[] } | null;
};
/** "2026-12-20", 3 → "2026-12-17" */
const daysBefore = (ymdText: string, n: number) => {
  const [y, m, dd] = ymdText.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, dd! - n)).toISOString().slice(0, 10);
};
type RehSession = { id: string; seq: number; startsAt: string; endsAt: string; room: { id: string; name: string; external?: boolean }; kind?: string; note: string | null; shared?: boolean; participantIds: string[]; teamLabel: string; resultNote: string | null; canWriteResult: boolean };
type Reh = { sessions: RehSession[]; participants: { assignmentId: string; teamTypeId: string; label: string; person: { id: string; name: string }; rehearsalRequired: boolean }[] };
type TeamFull = { id: string; name: string; ministries: { id: string; name: string; rehearsalRequiredDefault?: boolean }[] };
type Room = { id: string; name: string; floor?: number | null; isActive: boolean };
type Banner = { kind: "error" | "info"; title: string; message: string; override?: (reason: string) => Promise<void> };

export type Perms = { editEvent: boolean; assign: boolean; rehearsal: boolean; publish: boolean; override: boolean; addPerson: boolean; /** boleh mengubah Band atau No Band (bukan orang EBM) */ band: boolean; scope: string[] | null; /** tim EBM: diatur semua orang EBM, Admin Tim EBM, dan Superadmin (Penjadwal hanya melihat); ebmAll = semua tim EBM, ebmTeams = id tim EBM yang boleh diatur */ ebmAll: boolean; ebmTeams: string[] };

export default function EventEditor({ eventId, perms }: { eventId: string; perms: Perms }) {
  const [d, setD] = useState<Detail | null>(null);
  const [reh, setReh] = useState<Reh | null>(null);
  const [openSess, setOpenSess] = useState<Set<string>>(new Set()); // sesi latihan yang daftar pesertanya dibuka; bawaan tertutup
  const [teams, setTeams] = useState<TeamFull[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [overrideReason, setOverrideReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [picker, setPicker] = useState<string | null>(null);
  const [hints, setHints] = useState<{ rule: { mediumDays: number }; byPerson: Record<string, LoadHint> } | null>(null); // info jeda tiap orang yang dijadwalkan
  const [hintOpen, setHintOpen] = useState<Set<string>>(new Set());
  const [addSeatTeam, setAddSeatTeam] = useState<string | null>(null);
  const [extraOpen, setExtraOpen] = useState(false); // formulir "Tim khusus acara ini"
  const [cancelOpen, setCancelOpen] = useState(false);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [saved, setSaved] = useState(false); // popup "berhasil disimpan"
  const [tab, setTab] = useState("info"); // "info" | "petugas" | "latihan" | "lagu" | "hadir"; "team:<id>" membuka tab Petugas pada tim itu
  const [sub, setSub] = useState("dasar"); // sub-tab Info: "dasar" | "ibadah" | "tampilan" | "akses"
  const [petTeam, setPetTeam] = useState(""); // tim yang sedang dibuka di tab Petugas
  const openTeam = (id: string) => { setTab("petugas"); setPetTeam(id); };
  const [summary, setSummary] = useState<{ data: SummaryData; resolve: (r: { alsoPair: boolean } | null) => void } | null>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const [cancelReason, setCancelReason] = useState("");
  // form info
  const [f, setF] = useState<{ title: string; date: string; start: string; end: string; roomId: string; venue: string; mode: string; theme: string; padus: string; colorKey: string; marker: string; onl: OnlineValue; aud: AudienceValue }>({ title: "", date: "", start: "", end: "", roomId: "", venue: "", mode: "COUNT", theme: "", padus: "", colorKey: "", marker: "", onl: emptyOnline, aud: emptyAudience });
  const [base, setBase] = useState(f); // isi form terakhir dari server, untuk mengetahui ada perubahan atau tidak
  // form latihan
  const [rf, setRf] = useState<{ open: boolean; editId: string | null; date: string; start: string; dur: number; roomId: string; venue: string; kind: string; note: string; ids: string[] }>({ open: false, editId: null, date: "", start: "19:00", dur: 120, roomId: "", venue: "", kind: "LATIHAN", note: "", ids: [] });
  const [resNote, setResNote] = useState<{ id: string; text: string } | null>(null); // catatan hasil latihan yang sedang ditulis

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([callApi("GET", `/api/v1/events/${eventId}`), callApi("GET", `/api/v1/events/${eventId}/rehearsals`)]);
    if (!a.ok) { setBanner({ kind: "error", title: "Gagal memuat", message: errMsg(a.data) }); return; }
    const det = a.data as Detail;
    setD(det);
    if (b.ok) setReh(b.data);
    const form = { title: det.title, date: ymd(det.startsAt), start: hmInput(det.startsAt), end: hmInput(det.endsAt), roomId: det.isOnline ? "" : det.room.isExternal ? EXTERNAL_ROOM : det.room.id, venue: det.room.isExternal ? det.room.name : "", mode: det.attendanceMode, theme: det.theme ?? "", padus: det.padus ?? "", colorKey: det.colorKey ?? "", marker: det.marker ?? "", onl: onlineFromDto(det.online), aud: audienceFromIds(det.audience) };
    setF(form); setBase(form);
  }, [eventId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    callApi("GET", "/api/v1/teams").then((r) => r.ok && setTeams(r.data.items));
    callApi("GET", "/api/v1/lookups/rooms").then((r) => r.ok && setRooms(r.data.items));
  }, []);

  // HP: tab yang aktif ikut tergeser ke tengah baris tab, dan halaman kembali ke awal konten bila sudah tergulir jauh
  useEffect(() => {
    document.getElementById(`etab-${tab.startsWith("team:") ? "petugas" : tab}`)?.scrollIntoView({ inline: "center", block: "nearest" });
    const top = topRef.current;
    if (top && top.getBoundingClientRect().top < 0) top.scrollIntoView({ block: "start" });
  }, [tab]);

  const canHints = perms.assign || perms.ebmAll || perms.ebmTeams.length > 0;
  // Info jeda: dimuat ulang tiap daftar orang atau waktu acara berubah. Hanya untuk yang boleh mengatur petugas.
  const hintKey = d && canHints ? `${d.startsAt}|${d.seats.map((s) => s.person?.id ?? "").filter(Boolean).sort().join(",")}` : "";
  useEffect(() => {
    if (!hintKey || !hintKey.split("|")[1]) { setHints(null); return; }
    let live = true;
    callApi("GET", `/api/v1/events/${eventId}/load-hints`).then((r) => {
      if (live && r.ok) setHints({ rule: r.data.rule, byPerson: r.data.hints });
    });
    return () => { live = false; };
  }, [eventId, hintKey]);
  const toggleHint = (id: string) => setHintOpen((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const editable = !!d && d.status !== "CANCELLED" && !d.locked;
  const infoDirty = JSON.stringify(f) !== JSON.stringify(base);
  /** Tim EBM diatur Admin Tim Petugas EBM dan Superadmin; Penjadwal, anggota EBM biasa, dan lainnya hanya melihat. */
  const ebmTeam = (teamTypeId: string) => { const t = d?.teams.find((x: { teamTypeId: string }) => x.teamTypeId === teamTypeId); return !!t && isEbmFixedTeam({ name: t.name, eventId: t.extra ? "x" : null }); };
  const ebmMay = (teamTypeId: string) => perms.ebmAll || perms.ebmTeams.includes(teamTypeId);
  const viewOnlyTeam = (teamTypeId: string) => ebmTeam(teamTypeId) && !ebmMay(teamTypeId);
  const inScope = (teamTypeId: string) => perms.scope === null || perms.scope.includes(teamTypeId);
  /** Isi, ganti, kosongkan, dan wajib latihan per kursi: tim EBM oleh Admin Tim Petugas EBM; tim lain oleh pengatur petugas sesuai timnya. */
  const teamEditable = (teamTypeId: string) => editable && (ebmTeam(teamTypeId) ? ebmMay(teamTypeId) : perms.assign && inScope(teamTypeId));
  const seatEditable = (s: Seat) => teamEditable(s.teamTypeId);
  /** Mewajibkan atau membebaskan peserta sesi latihan: tim EBM oleh Admin Tim Petugas EBM; tim lain oleh pengatur latihan sesuai timnya. */
  const partEditable = (teamTypeId: string) => editable && (ebmTeam(teamTypeId) ? ebmMay(teamTypeId) : perms.rehearsal && inScope(teamTypeId));
  /** Peserta wajib satu sesi per tim (gladi: semua petugas). Tim tanpa peserta tidak tampil. */
  const sessionGroups = (s: RehSession) => {
    const all = (reh?.participants ?? []) as { teamTypeId: string; assignmentId: string; label: string; person: { name: string } }[];
    const gladi = isGladiKind(s.kind);
    return ((d?.teams ?? []) as { teamTypeId: string; name: string }[])
      .map((t) => ({ id: t.teamTypeId, name: t.name, tone: teamTone(t.name), people: all.filter((p) => p.teamTypeId === t.teamTypeId && (gladi || s.participantIds.includes(p.assignmentId))) }))
      .filter((g) => g.people.length > 0);
  };
  /** Tambah atau hapus posisi: Penjadwal untuk tim biasa; untuk tim EBM Admin Tim Petugas EBM. */
  const seatsStructEditable = (teamTypeId: string) => editable && (ebmTeam(teamTypeId) ? ebmMay(teamTypeId) : perms.editEvent && inScope(teamTypeId));

  /** Jalankan aksi; tampilkan pesan bila gagal. `override` dipakai bila Superadmin boleh menembus bentrok. */
  async function run(fn: () => Promise<{ ok: boolean; status: number; data: any }>, onOk?: (data: any) => void, retry?: (reason: string) => Promise<void>): Promise<boolean> {
    setBusy(true);
    const r = await fn();
    setBusy(false);
    if (r.ok) {
      setBanner(r.data?.warnings?.length ? { kind: "info", title: "Catatan", message: r.data.warnings.join(" ") } : null);
      onOk?.(r.data);
      await load();
      return true;
    }
    const code = r.data?.error?.code as string | undefined;
    const canOv = r.data?.error?.details?.canOverride && perms.override && retry;
    setBanner({
      kind: "error",
      title: code === "PERSON_CONFLICT" || code === "REHEARSAL_CONFLICT" || code === "SEAT_RULE" ? "Tidak bisa dijadwalkan" : "Gagal",
      message: errMsg(r.data),
      override: canOv ? retry : undefined,
    });
    setOverrideReason("");
    return false;
  }

  // ───────── ringkasan sebelum menyimpan
  /** Tampilkan "Periksa sebelum menyimpan". Hasil null = kembali mengedit; selain itu alsoPair = pilihan untuk ibadah pasangan. */
  const askSummary = (data: SummaryData) => new Promise<{ alsoPair: boolean } | null>((resolve) => setSummary({ data, resolve }));
  const closeSummary = (r: { alsoPair: boolean } | null) => setSummary((cur) => { cur?.resolve(r); return null; });
  const roomName = (id: string) => (id === EXTERNAL_ROOM ? `Di luar gereja: ${cleanVenue(f.venue)}` : rooms.find((r) => r.id === id)?.name ?? (id === d?.room.id ? d.room.name : ""));
  const roomLabel = (roomId: string, venue: string) => (roomId === EXTERNAL_ROOM ? `Di luar gereja: ${cleanVenue(venue)}` : roomName(roomId));
  const dateText = (ymdText: string) => (ymdText ? dayLong(`${ymdText}T12:00:00Z`) : "");
  const colorName = (k: string) => colorLabel(k);
  const markerName = (k: string) => (k && k in EVENT_MARKERS ? EVENT_MARKERS[k as keyof typeof EVENT_MARKERS] : "Polos");
  const assignedCount = d ? d.seats.filter((x) => x.person).length : 0;

  /** Perubahan isian Info dibanding yang tersimpan, dalam kata-kata (dipakai ringkasan sebelum simpan). */
  const infoChanges = (): SummaryChange[] => {
    const out: SummaryChange[] = [];
    if (f.title !== base.title) out.push({ label: "Judul", from: base.title, to: f.title });
    if (f.date !== base.date) out.push({ label: "Tanggal", from: dateText(base.date), to: dateText(f.date) });
    if (f.start !== base.start || f.end !== base.end) out.push({ label: "Jam", from: `${base.start}–${base.end}`, to: `${f.start}–${f.end}` });
    if ((f.roomId !== base.roomId || (f.roomId === EXTERNAL_ROOM && cleanVenue(f.venue) !== cleanVenue(base.venue))) && !f.onl.online) out.push({ label: "Ruangan", from: roomLabel(base.roomId, base.venue), to: roomLabel(f.roomId, f.venue) });
    if (JSON.stringify(f.onl) !== JSON.stringify(base.onl)) out.push({ label: "Online", from: base.onl.online ? "Online" : "Tatap muka", to: f.onl.online ? "Online (tautan dan pembicara diperbarui)" : "Tatap muka" });
    if (JSON.stringify(f.aud) !== JSON.stringify(base.aud)) out.push({ label: "Tujuan acara", to: "Peserta atau komunitas tujuan diubah" });
    if (f.theme !== base.theme) out.push({ label: "Tema", from: base.theme, to: f.theme });
    if (f.padus !== base.padus) out.push({ label: "Padus", from: base.padus, to: f.padus });
    if (f.mode !== base.mode) out.push({ label: "Kehadiran dicatat", from: base.mode === "NAMES" ? "Per nama" : "Jumlah saja", to: f.mode === "NAMES" ? "Per nama" : "Jumlah saja" });
    if (f.colorKey !== base.colorKey) out.push({ label: "Warna", from: colorName(base.colorKey), to: colorName(f.colorKey) });
    if (f.marker !== base.marker) out.push({ label: "Penanda", from: markerName(base.marker), to: markerName(f.marker) });
    return out;
  };

  // ───────── info acara
  const saveInfo = async () => {
    if (!d) return;
    const dur = diffMin(f.start, f.end);
    if (dur <= 0) return setBanner({ kind: "error", title: "Waktu tidak valid", message: "Jam selesai harus setelah jam mulai." });
    const problem = onlineProblem(f.onl, "IBADAH") ?? audienceProblem(f.aud) ?? (!f.onl.online && !f.roomId ? "Pilih ruangan." : !f.onl.online && f.roomId === EXTERNAL_ROOM ? venueProblem(f.venue) : null);
    if (problem) return setBanner({ kind: "error", title: "Belum lengkap", message: problem });
    const changes = infoChanges();
    if (changes.length === 0) return;
    const timeMoved = f.date !== base.date || f.start !== base.start || f.end !== base.end;
    const effects: SummaryEffect[] = [];
    if (timeMoved && assignedCount > 0) effects.push({ tone: "warn", text: `${assignedCount} petugas yang sudah dijadwalkan ikut pindah jam. Perubahan ditolak bila ada yang bentrok.` });
    if (f.roomId !== base.roomId && !f.onl.online) effects.push({ tone: "info", text: f.roomId === EXTERNAL_ROOM ? "Acara di luar gereja: tidak memakai ruangan, jadi tidak ada cek bentrok ruangan." : "Ruangan dicek terhadap acara lain pada jam yang sama." });
    // tema dan padus biasanya sama untuk kedua ibadah: tanyakan apakah ikut disimpan di ibadah satunya
    const sharedChanged = f.theme !== base.theme || f.padus !== base.padus;
    const res = await askSummary({
      title: "Periksa sebelum menyimpan", subtitle: base.title || d.title, changes, effects,
      ...(d.pair && sharedChanged ? { pair: { title: "Ibadah Minggu pasangan", question: `Tema atau catatan padus diubah. Simpan juga di ${d.pair.title}? Judul, jam, dan ruangan tidak ikut diubah.` } } : {}),
    });
    if (!res) return;
    const alsoPair = !!d.pair && sharedChanged && res.alsoPair;
    return run(() => callApi("PATCH", `/api/v1/events/${eventId}`, { title: f.title, date: f.date, startTime: f.start, durationMin: dur, ...(f.onl.online ? {} : f.roomId === EXTERNAL_ROOM ? { venue: cleanVenue(f.venue) } : { roomId: f.roomId }), ...onlineBody(f.onl, "IBADAH"), audienceCommunityIds: audienceBody(f.aud), attendanceMode: f.mode, theme: f.theme, padus: f.padus, colorKey: f.colorKey || null, marker: f.marker || null, alsoPair }), () => setSaved(true));
  };

  /** Pilihan untuk Ibadah Minggu 1 dan 2: true = berlaku di kedua ibadah, false = hanya ibadah ini (juga bila ditutup dengan Esc). */
  const askPair = (message: string) => askConfirm(message, { title: "Ibadah Minggu pasangan", confirmLabel: "Kedua ibadah", cancelLabel: "Hanya ini" });

  // ───────── status
  const STATUS_AFTER = { publish: "Terbit", unpublish: "Draf", reopen: "Aktif lagi" } as const;
  const STATUS_EFFECT: Record<"publish" | "reopen" | "unpublish", SummaryEffect> = {
    publish: { tone: "info", text: "Jadwal ini muncul bagi pelayan yang bertugas. Tombol \"Beri tahu pelayan\" bisa dipakai sesudahnya." },
    unpublish: { tone: "warn", text: "Jadwal ini tidak lagi tampil bagi pelayan sampai diterbitkan lagi." },
    reopen: { tone: "info", text: "Acara yang tadinya dibatalkan menjadi aktif lagi." },
  };
  const changeStatus = async (action: "publish" | "reopen" | "unpublish", _ask: string, confirmLabel: string, done: string) => {
    const from = STATUS_LABEL[d?.status ?? "DRAFT"]?.text ?? "";
    const res = await askSummary({ title: "Periksa sebelum menyimpan", subtitle: d?.title, changes: [{ label: "Status", from, to: STATUS_AFTER[action] }], effects: [STATUS_EFFECT[action]], confirmLabel });
    if (!res) return;
    if (await run(() => callApi("POST", `/api/v1/events/${eventId}/${action}`))) showToast(done);
  };
  const [publishPreview, setPublishPreview] = useState<PublishPreview | null>(null);
  /** Ibadah Minggu 1/2 yang pasangannya masih draf: tampilkan perbedaan dan tanyakan apakah pasangannya ikut terbit. Selain itu, konfirmasi biasa. */
  const publish = async () => {
    if (d?.pair) {
      const r = await callApi("GET", `/api/v1/events/${eventId}/publish-preview`);
      if (r.ok && r.data?.pair) { setPublishPreview(r.data as PublishPreview); return; }
    }
    await changeStatus("publish", "Terbitkan jadwal ini? Status acara menjadi terbit.", "Terbitkan", "Jadwal diterbitkan");
  };
  const publishWithPair = async (c: PublishChoice) => {
    const ok = await run(() => callApi("POST", `/api/v1/events/${eventId}/publish`, { alsoPair: c !== "ONLY", syncPair: c === "SYNC" }), (data) => showToast(data?.pairPublished ? "Kedua jadwal diterbitkan" : "Jadwal diterbitkan"));
    if (ok) setPublishPreview(null);
  };
  /** Terbitkan atau tarik petugas satu kelompok (TKI atau EBM), terpisah dari status acara. */
  const staffToggle = async (group: "TKI" | "EBM", publishIt: boolean) => {
    const res = await askSummary({
      title: "Periksa sebelum menyimpan", subtitle: d?.title, confirmLabel: publishIt ? "Terbitkan" : "Tarik ke draf",
      changes: [{ label: `Petugas ${group}`, from: publishIt ? "Draf" : "Terbit", to: publishIt ? "Terbit" : "Draf" }],
      effects: [publishIt
        ? { tone: "info", text: `Daftar petugas ${group} tampil bagi semua pelayan. Sebelum itu hanya terlihat oleh orangnya sendiri.` }
        : { tone: "warn", text: `Petugas ${group} tidak lagi tampil bagi pelayan lain; orangnya ditanya bersedia lagi.` }],
    });
    if (!res) return;
    if (await run(() => callApi("POST", `/api/v1/events/${eventId}/staff/${group.toLowerCase()}`, { publish: publishIt }))) showToast(publishIt ? `Petugas ${group} diterbitkan` : `Petugas ${group} ditarik ke draf`);
  };
  const reopen = () => changeStatus("reopen", "Aktifkan kembali acara ini? Acara yang tadinya dibatalkan menjadi aktif lagi.", "Aktifkan", "Acara diaktifkan kembali");
  const unpublish = () => changeStatus("unpublish", "Tarik jadwal ini ke draf? Status acara kembali menjadi draf.", "Tarik ke draf", "Jadwal ditarik ke draf");
  const cancel = async () => {
    const res = await askSummary({
      title: "Periksa sebelum menyimpan", subtitle: d?.title, confirmLabel: "Ya, batalkan acara", danger: true,
      changes: [{ label: "Status", from: STATUS_LABEL[d?.status ?? "DRAFT"]?.text ?? "", to: "Dibatalkan" }, { label: "Alasan", to: cancelReason.trim() }],
      effects: [{ tone: "warn", text: "Acara ini tidak lagi aktif dan tidak bisa diubah. Penjadwal bisa mengaktifkannya kembali." }],
    });
    if (!res) return;
    await run(() => callApi("POST", `/api/v1/events/${eventId}/cancel`, { reason: cancelReason }), () => { setCancelOpen(false); setCancelReason(""); });
  };

  // ───────── kursi & orang
  const assign = (seatId: string, personId: string | null, ov?: { reason: string }, mirror = false): Promise<boolean> =>
    run(() => callApi("PUT", `/api/v1/events/${eventId}/seats/${seatId}/person`, { personId, override: ov, mirror }), () => setPicker(null), personId ? (reason) => assign(seatId, personId, { reason }, mirror).then(() => undefined) : undefined);

  /** Isi, ganti, atau kosongkan satu kursi. Mengganti atau mengosongkan orang yang sudah ada meminta konfirmasi dulu. */
  async function assignSeat(s: Seat, personId: string | null, pick?: { name: string; load: LoadHint | null }): Promise<boolean> {
    if (s.person) {
      const clearing = personId === null;
      const q = clearing ? `Kosongkan ${s.label}? ${s.person.name} dilepas dari posisi ini.` : `Ganti ${s.person.name} di ${s.label}? Orang yang dipilih akan menggantikannya.`;
      if (!(await askConfirm(q, { danger: clearing, confirmLabel: clearing ? "Kosongkan" : "Ganti" }))) { setPicker(null); return false; }
    }
    // orang yang sudah melayani dalam 7/14 hari sebelum atau sesudah acara ini (termasuk jadwal draf): minta konfirmasi dulu
    if (personId && pick?.load && pick.load.level !== "WAJAR") {
      const high = pick.load.level === "TINGGI";
      if (!(await askConfirm(hintWarning(pick.name, pick.load), { title: high ? "Perlu jeda" : "Jeda singkat", confirmLabel: "Tetap tambahkan", cancelLabel: "Batal", danger: high }))) { return false; }
    }
    // kursi yang sama di ibadah pasangan masih sama dengan sebelum diubah: tanyakan apakah ikut diubah
    const twin = d?.pair?.seats.find((x) => x.ministryId === s.ministryId && x.slotNo === s.slotNo);
    let mirror = false;
    if (d?.pair && twin && twin.personId === (s.person?.id ?? null) && (personId ?? null) !== (s.person?.id ?? null)) {
      const what = personId === null ? `Kosongkan ${s.label} juga di ${d.pair.title}?` : `Isi ${s.label} yang sama juga di ${d.pair.title}?`;
      setPicker(null);
      mirror = await askPair(what);
    } else if (d?.pair && !twin && personId) {
      // posisi ini belum ada di ibadah pasangan: tawarkan menambahkannya sekalian mengisi orangnya
      setPicker(null);
      mirror = await askPair(`Posisi ${s.label} belum ada di ${d.pair.title}. Tambahkan posisinya dan isi orang yang sama juga di sana?`);
    }
    const ok = await assign(s.id, personId, undefined, mirror);
    if (ok) showToast(personId === null ? `${s.label} dikosongkan` : `${s.label} diperbarui`);
    return ok;
  }

  /** Isi kursi kosong dengan personel ibadah pasangannya. Kursi yang sudah terisi tidak diubah. */
  async function copyFromPair() {
    if (!d?.pair) return;
    const from = d.pair;
    if (!(await askConfirm(`Samakan dengan ${from.title}? Posisi yang belum ada di sini ditambahkan, kursi yang masih kosong diisi dengan personelnya, dan sesi latihan yang belum ada ditambahkan (jam dan ruangan sama). Kursi yang sudah terisi tidak diubah, dan tiap kursi tetap bisa diubah satu per satu.`))) return;
    setBusy(true);
    const r = await callApi("POST", `/api/v1/events/${eventId}/copy-personnel`, { sourceEventId: from.id });
    setBusy(false);
    if (!r.ok) return setBanner({ kind: "error", title: "Gagal menyalin", message: errMsg(r.data) });
    const skipped = r.data.skipped as { label: string; person: string; reason: string }[];
    const notes = r.data.notes as string[];
    const reh = r.data.rehearsals as { added: number; skipped: string[] };
    const lines = [...skipped.map((x) => `${x.label} (${x.person}): ${x.reason}`), ...notes, ...reh.skipped];
    const parts = [
      r.data.seatsAdded > 0 ? `${r.data.seatsAdded} posisi ditambahkan` : "",
      r.data.filled > 0 ? `${r.data.filled} kursi terisi` : "",
      reh.added > 0 ? `${reh.added} sesi latihan ditambahkan` : "",
    ].filter(Boolean);
    setBanner({
      kind: "info",
      title: parts.length === 0 && skipped.length === 0 && reh.skipped.length === 0 ? "Sudah sama, tidak ada yang perlu disalin" : `${parts.join(", ") || "Tidak ada yang disalin"} dari ${from.title}${skipped.length + reh.skipped.length ? `, ${skipped.length + reh.skipped.length} dilewati` : ""}`,
      message: lines.length ? lines.join(" ") : "Selesai. Kursi yang sudah terisi tidak diubah.",
    });
    await load();
  }

  const removeSeat = async (seatId: string, label: string) => {
    if (!(await askConfirm(`Hapus posisi ${label} dari acara ini?`))) return;
    // kursi yang sama di ibadah pasangan dan isinya sama: tanyakan apakah ikut dihapus
    const s = d?.seats.find((x) => x.id === seatId);
    const twin = s ? d?.pair?.seats.find((x) => x.ministryId === s.ministryId && x.slotNo === s.slotNo) : undefined;
    const alsoPair = !!d?.pair && !!twin && twin.personId === (s?.person?.id ?? null) && (await askPair(`Hapus posisi ${label} juga di ${d.pair.title}?`));
    void run(() => callApi("DELETE", `/api/v1/events/${eventId}/seats/${seatId}${alsoPair ? "?alsoPair=1" : ""}`));
  };
  const setBand = async (bandMode: "BAND" | "NO_BAND") => {
    const label = bandMode === "NO_BAND" ? "No Band" : "Band";
    const bandSeats = d?.seats.filter((x) => x.bandOnly) ?? [];
    const effects: SummaryEffect[] = bandMode === "NO_BAND"
      ? [{ tone: bandSeats.some((x) => x.person) ? "warn" : "info", text: bandSeats.length === 0 ? "Tidak ada posisi band di acara ini." : `${bandSeats.length} posisi band dihapus dari acara.${bandSeats.some((x) => x.person) ? ` Orang yang dilepas: ${bandSeats.filter((x) => x.person).map((x) => x.person!.name).join(", ")}.` : ""}` }]
      : [{ tone: "info", text: "Posisi band dikembalikan sesuai template. Orangnya perlu dipilih lagi." }];
    const res = await askSummary({
      title: "Periksa sebelum menyimpan", subtitle: d?.title, changes: [{ label: "Mode musik", from: d?.bandMode === "NO_BAND" ? "No Band" : "Band", to: label }], effects,
      ...(d?.pair ? { pair: { title: "Ibadah Minggu pasangan", question: `Ubah ke ${label} juga untuk ${d.pair.title}?` } } : {}),
    });
    if (!res) return;
    const alsoPair = !!d?.pair && res.alsoPair;
    return run(() => callApi("POST", `/api/v1/events/${eventId}/band-mode`, { bandMode, alsoPair }), (r) => {
      const gone: string[] = r?.released ?? [];
      const own = bandMode === "NO_BAND"
        ? `${r?.removed ?? 0} posisi band dihapus dari acara.${gone.length ? ` Orang yang dilepas: ${gone.join(", ")}.` : ""}`
        : (r?.restored ?? 0) > 0 ? `${r.restored} posisi band dikembalikan sesuai template.` : "Tidak ada posisi band yang perlu dikembalikan. Tambahkan lewat tombol tambah posisi bila perlu.";
      setBanner({ kind: "info", title: bandMode === "NO_BAND" ? "Diubah ke No Band" : "Diubah ke Band", message: r?.pairNote ? `${own} ${r.pairNote}` : own });
    });
  };
  const addSeat = async (ministryId: string, count: number) => {
    const name = teams.flatMap((t) => t.ministries).find((m) => m.id === ministryId)?.name ?? "ini";
    const alsoPair = !!d?.pair && (await askPair(`Tambahkan posisi ${name}${count > 1 ? ` (${count} kursi)` : ""} juga di ${d.pair.title}?`));
    return run(() => callApi("POST", `/api/v1/events/${eventId}/seats`, { ministryId, count, alsoPair }), () => setAddSeatTeam(null));
  };
  const addNewSeat = async (teamTypeId: string, name: string, required: boolean, count: number) => {
    const known = teams.find((t) => t.id === teamTypeId)?.ministries.find((m) => m.name.toLowerCase() === name.trim().toLowerCase());
    let ministryId = known?.id;
    if (!ministryId) {
      setBusy(true);
      const r = await callApi("POST", "/api/v1/ministries", { teamTypeId, name: name.trim(), rehearsalRequiredDefault: required });
      setBusy(false);
      if (!r.ok) return setBanner({ kind: "error", title: "Posisi baru gagal dibuat", message: errMsg(r.data) });
      ministryId = r.data.id as string;
      const t = await callApi("GET", "/api/v1/teams");
      if (t.ok) setTeams(t.data.items);
    }
    await addSeat(ministryId, count);
  };
  const addTeam = async (teamTypeId: string) => {
    const name = teams.find((t) => t.id === teamTypeId)?.name ?? "tim";
    if (!(await askConfirm(`Tambahkan tim ${name} ke acara ini? Posisi bawaan tim ikut ditambahkan.`, { confirmLabel: "Tambahkan" }))) return;
    const alsoPair = !!d?.pair && (await askPair(`Tambahkan tim ${name} juga di ${d.pair.title}?`));
    if (await run(() => callApi("POST", `/api/v1/events/${eventId}/teams`, { teamTypeId, alsoPair }))) { showToast(`Tim ${name} ditambahkan`); openTeam(teamTypeId); }
  };
  const addExtraTeam = async (name: string, positions: { name: string; count: number }[]) => {
    let id = "";
    const ok = await run(() => callApi("POST", `/api/v1/events/${eventId}/extra-teams`, { name, positions }), (r) => { id = r.teamTypeId; });
    if (ok) { showToast(`Tim ${name} dibuat`); setExtraOpen(false); if (id) openTeam(id); }
    return ok;
  };
  const addExtraSeat = async (teamTypeId: string, name: string, required: boolean, count: number) =>
    run(() => callApi("POST", `/api/v1/events/${eventId}/extra-teams/${teamTypeId}/positions`, { name: name.trim(), count, rehearsalRequired: required }), () => setAddSeatTeam(null));
  const [renaming, setRenaming] = useState<{ id: string; value: string } | null>(null);
  const saveRename = async () => {
    if (!renaming) return;
    const next = renaming.value.trim();
    if (!next) return;
    if (await run(() => callApi("PATCH", `/api/v1/events/${eventId}/extra-teams/${renaming.id}`, { name: next }))) { showToast("Nama tim diganti"); setRenaming(null); }
  };
  const removeTeam = async (teamTypeId: string, name: string) => {
    const extra = !!d?.teams.find((x) => x.teamTypeId === teamTypeId)?.extra;
    if (!(await askConfirm(extra ? `Hapus tim ${name}? Posisi, orang yang bertugas, dan latihan khusus tim ini ikut dihapus. Tim ini hanya ada di acara ini.` : `Hapus tim ${name} beserta semua posisinya dari acara ini?`))) return;
    const alsoPair = !extra && !!d?.pair && (await askPair(`Hapus tim ${name} juga di ${d.pair.title}? Ikut dihapus hanya bila posisi dan orangnya di sana sama dengan di sini.`));
    void run(() => callApi("DELETE", `/api/v1/events/${eventId}/teams/${teamTypeId}${alsoPair ? "?alsoPair=1" : ""}`));
  };

  // ───────── latihan
  const openRehearsal = (s?: RehSession) => {
    setTimeout(() => document.getElementById("form-latihan")?.scrollIntoView({ behavior: "smooth", block: "center" }), 60); // form terbuka di tempatnya; layar ikut ke sana
    setRf(s ? { open: true, editId: s.id, date: ymd(s.startsAt), start: hmInput(s.startsAt), dur: Math.round((new Date(s.endsAt).getTime() - new Date(s.startsAt).getTime()) / 60000), roomId: s.room.external ? EXTERNAL_ROOM : s.room.id, venue: s.room.external ? s.room.name : "", kind: s.kind ?? "LATIHAN", note: s.note ?? "", ids: s.participantIds }
      : { open: true, editId: null, date: d ? daysBefore(ymd(d.startsAt), 3) : "", start: "19:00", dur: 120, roomId: (d && !d.room.isExternal ? d.room.id : rooms[0]?.id) ?? "", venue: "", kind: "LATIHAN", note: "", ids: (reh?.participants ?? []).filter((p) => p.rehearsalRequired).map((p) => p.assignmentId) }); // bawaan: 3 hari sebelum ibadah (Kamis); peserta bawaan = posisi yang wajib latihan (mis. Soundman), bisa diubah per sesi
  };
  const saveRehearsal = (ov?: { reason: string }): Promise<boolean> => {
    const body = { date: rf.date, startTime: rf.start, durationMin: rf.dur, ...(rf.roomId === EXTERNAL_ROOM ? { venue: cleanVenue(rf.venue) } : { roomId: rf.roomId }), kind: rf.kind, note: rf.note || null, ...(isGladiKind(rf.kind) ? {} : { assignmentIds: rf.ids }), override: ov };
    return run(
      () => (rf.editId ? callApi("PATCH", `/api/v1/events/${eventId}/rehearsals/${rf.editId}`, body) : callApi("POST", `/api/v1/events/${eventId}/rehearsals`, body)),
      () => setRf((x) => ({ ...x, open: false })),
      (reason) => saveRehearsal({ reason }).then(() => undefined),
    );
  };
  /** Tombol "Simpan sesi": tampilkan ringkasan dulu, baru simpan. */
  const submitRehearsal = async () => {
    const old = rf.editId ? reh?.sessions.find((x) => x.id === rf.editId) : undefined;
    const who = (ids: string[]) => {
      const names = (reh?.participants ?? []).filter((p) => ids.includes(p.assignmentId)).map((p) => p.person.name);
      return names.length === 0 ? "Tidak ada" : names.length > 6 ? `${names.slice(0, 6).join(", ")} +${names.length - 6}` : names.join(", ");
    };
    const newTime = `${rf.start}–${addToTime(rf.start, rf.dur)}`;
    const changes: SummaryChange[] = [];
    if (!old) {
      changes.push({ label: "Jenis", to: kindName(rf.kind) }, { label: "Tanggal", to: `${dateText(rf.date)}${d ? ` (${hMinus(rf.date, ymd(d.startsAt))})` : ""}` }, { label: "Jam", to: `${newTime} (${rf.dur} menit)` }, { label: "Ruangan", to: roomLabel(rf.roomId, rf.venue) }, { label: "Wajib hadir", to: isGladiKind(rf.kind) ? "Semua petugas (gladi)" : who(rf.ids) });
      if (rf.note.trim()) changes.push({ label: "Catatan", to: rf.note.trim() });
    } else {
      const oldDur = Math.round((new Date(old.endsAt).getTime() - new Date(old.startsAt).getTime()) / 60000);
      if ((old.kind ?? "LATIHAN") !== rf.kind) changes.push({ label: "Jenis", from: kindName(old.kind), to: kindName(rf.kind) });
      if (rf.date !== ymd(old.startsAt)) changes.push({ label: "Tanggal", from: dateText(ymd(old.startsAt)), to: dateText(rf.date) });
      if (rf.start !== hmInput(old.startsAt) || rf.dur !== oldDur) changes.push({ label: "Jam", from: `${hmInput(old.startsAt)}–${hmInput(old.endsAt)}`, to: `${newTime} (${rf.dur} menit)` });
      const oldRoomId = old.room.external ? EXTERNAL_ROOM : old.room.id;
      if (rf.roomId !== oldRoomId || (rf.roomId === EXTERNAL_ROOM && cleanVenue(rf.venue) !== cleanVenue(old.room.name))) changes.push({ label: "Ruangan", from: roomLabel(oldRoomId, old.room.name), to: roomLabel(rf.roomId, rf.venue) });
      if (!isGladiKind(rf.kind) && JSON.stringify([...rf.ids].sort()) !== JSON.stringify([...old.participantIds].sort())) changes.push({ label: "Wajib hadir", from: who(old.participantIds), to: who(rf.ids) });
      if ((rf.note.trim() || "") !== (old.note ?? "")) changes.push({ label: "Catatan", from: old.note ?? "", to: rf.note.trim() });
      if (changes.length === 0) { setRf((x) => ({ ...x, open: false })); return; }
    }
    const effects: SummaryEffect[] = [];
    const n = reh ? reh.participants.filter((p) => rf.ids.includes(p.assignmentId)).length : 0;
    if (isGladiKind(rf.kind)) effects.push({ tone: "info", text: "Gladi: semua petugas acara ini wajib hadir. Ditolak bila ada yang bentrok." });
    else if (n > 0) effects.push({ tone: "info", text: `${n} peserta wajib hadir di sesi ini. Ditolak bila ada yang bentrok.` });
    if (rf.roomId === EXTERNAL_ROOM) effects.push({ tone: "info", text: "Di luar gereja: tidak memakai ruangan, jadi tidak ada cek bentrok ruangan." });
    if (d?.pair) effects.push({ tone: "info", text: `Sesi latihan otomatis berlaku juga untuk ${d.pair.title}.` });
    const res = await askSummary({ title: "Periksa sebelum menyimpan", subtitle: `${old ? "Ubah" : "Tambah"} sesi latihan · ${d?.title ?? ""}`, changes, effects });
    if (res) await saveRehearsal();
  };
  const saveResultNote = async () => {
    if (!resNote) return;
    const r = await callApi("PUT", `/api/v1/rehearsals/${resNote.id}/result`, { note: resNote.text });
    if (!r.ok) return setBanner({ kind: "error", title: "Gagal menyimpan catatan", message: errMsg(r.data) });
    setResNote(null); showToast(resNote.text.trim() ? "Catatan hasil latihan tersimpan" : "Catatan hasil latihan dihapus"); void load();
  };
  const delRehearsal = async (id: string) => { if (await askConfirm("Hapus sesi latihan ini?")) void run(() => callApi("DELETE", `/api/v1/events/${eventId}/rehearsals/${id}`)); };

  const sections = useMemo(() => (d ? d.teams.map((t) => ({ ...t, seats: d.seats.filter((s) => s.teamTypeId === t.teamTypeId) })) : []), [d]);
  /** Selisih susunan dengan ibadah pasangan: posisi yang hanya ada di salah satunya, dan kursi yang orangnya berbeda. Pengingat supaya tidak terlewat. */
  const pairDiff = useMemo(() => {
    if (!d?.pair) return null;
    const names = new Map(teams.flatMap((t) => t.ministries.map((m) => [m.id, m.name] as const)));
    const key = (x: { ministryId: string; slotNo: number }) => `${x.ministryId}:${x.slotNo}`;
    const mine = new Set(d.seats.map(key));
    const theirs = new Map(d.pair.seats.map((x) => [key(x), x] as const));
    const onlyHere = d.seats.filter((x) => !theirs.has(key(x))).map((x) => x.label);
    const onlyThere = d.pair.seats.filter((x) => !mine.has(key(x))).map((x) => `${names.get(x.ministryId) ?? "Posisi lain"}${x.slotNo > 1 ? ` ${x.slotNo}` : ""}`);
    const people = d.seats.filter((x) => { const t = theirs.get(key(x)); return !!t && !!x.person && !!t.personId && t.personId !== x.person.id; }).length;
    return onlyHere.length || onlyThere.length || people ? { onlyHere, onlyThere, people } : null;
  }, [d, teams]);
  const filled = d ? d.seats.filter((s) => s.person).length : 0;
  const total = d ? d.seats.length : 0;
  const unusedTeams = teams.filter((t) => d && !d.teams.some((x) => x.teamTypeId === t.id));

  if (!d) return <p className="rounded-xl bg-white p-6 text-sm font-semibold text-[var(--ink-2)]">{banner ? banner.message : "Memuat…"}</p>;

  const tone = toneFor(d.title, d.colorKey);
  const st = STATUS_LABEL[d.status] ?? STATUS_LABEL.DRAFT;
  const dt = new Date(`${ymd(d.startsAt)}T00:00:00Z`);
  const timeLabel = `${hm(d.startsAt)}–${hm(d.endsAt)}`;

  // Tab di desktop dan HP: Info, Petugas, Latihan, Lagu, Kehadiran (yang tidak relevan tidak ditampilkan). Isi tab yang tidak aktif hanya disembunyikan
  // (tidak dilepas), jadi isian yang belum disimpan tetap ada.
  const hasSongs = !!d.songs && d.status !== "CANCELLED";
  const hasHadir = !!(d.attendance || (d.status === "PUBLISHED" && perms.editEvent));
  const avail = ["info", "petugas", ...(d.isOnline ? [] : ["latihan"]), ...(hasSongs ? ["lagu"] : []), ...(hasHadir ? ["hadir"] : [])]; // acara online tanpa latihan
  const active = avail.includes(tab) ? tab : "info";
  const hid = (k: string) => (active === k ? "" : "hidden");
  const curTeam = sections.find((t) => t.teamTypeId === petTeam)?.teamTypeId ?? sections[0]?.teamTypeId ?? "";
  const bandTab = sections.find((t) => t.seats.some((x) => x.bandOnly)); // kartu Band/No Band ikut tim pemusik
  const bandShown = active === "petugas" && (!bandTab || bandTab.teamTypeId === curTeam);
  const dirtyOf = (keys: (keyof typeof f)[]) => keys.some((k) => JSON.stringify(f[k]) !== JSON.stringify(base[k])) && perms.editEvent && editable;
  const subTabs = [
    { key: "dasar", label: "Dasar", dirty: dirtyOf(["title", "date", "start", "end", "roomId", "venue"]) },
    { key: "ibadah", label: "Ibadah", dirty: dirtyOf(["theme", "padus", "mode"]) },
    { key: "tampilan", label: "Tampilan", dirty: dirtyOf(["colorKey", "marker"]) },
    { key: "akses", label: "Akses", dirty: dirtyOf(["onl", "aud"]) },
  ];
  const showSub = (k: string) => (sub === k ? "" : "hidden");
  const tabs = [
    { key: "info", label: "Info", badge: infoDirty && perms.editEvent && editable ? "•" : "", state: "" },
    { key: "petugas", label: "Petugas", badge: `${filled}/${total}`, state: total > 0 && filled === total ? "ok" : "warn" },
    ...(d.isOnline ? [] : [{ key: "latihan", label: "Latihan", badge: String(reh?.sessions.length ?? 0), state: "" }]),
    ...(hasSongs ? [{ key: "lagu", label: "Lagu", badge: String(d.songs!.songs.length), state: "" }] : []),
    ...(hasHadir ? [{ key: "hadir", label: "Kehadiran", badge: "", state: "" }] : []),
  ];

  /** Form tambah/ubah sesi latihan: sesi yang diubah dibuka di tempat kartunya, sesi baru di bawah daftar. */
  const rehForm = rf.open ? (
    <div id="form-latihan" className="flex flex-col gap-3 rounded-2xl border border-[#D0D3E8] bg-[#FAFAFF] p-4">
      <span className="text-sm font-extrabold">{rf.editId ? "Ubah sesi" : "Tambah sesi"} · {kindName(rf.kind)}</span>
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2 flex gap-0.5 self-start rounded-xl bg-[#e7e9f3] p-1" role="group" aria-label="Jenis sesi">
          {KINDS.map(([k, label]) => (
            <button key={k} type="button" onClick={() => setRf((x) => ({ ...x, kind: k }))} className={`h-[34px] flex-1 rounded-[9px] px-3 text-[13px] font-bold ${rf.kind === k ? "bg-white text-[var(--primary-ink)] shadow-sm" : "text-[var(--ink-2)]"}`}>{label}</button>
          ))}
        </div>
        <label className="col-span-2 flex flex-col gap-1.5 text-[13px] font-bold">
          <span>Tanggal{rf.date && d ? <span className="ml-2 rounded-md bg-[var(--primary-soft)] px-1.5 py-0.5 text-[11.5px] font-extrabold text-[var(--primary-ink)]">{hMinus(rf.date, ymd(d.startsAt))}</span> : null}</span>
          <input type="date" className={inputCls} value={rf.date} max={d ? ymd(d.startsAt) : undefined} onChange={(e) => setRf({ ...rf, date: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1.5 text-[13px] font-bold">Mulai<input type="time" className={inputCls} value={rf.start} onChange={(e) => setRf({ ...rf, start: e.target.value })} /></label>
        <label className="flex flex-col gap-1.5 text-[13px] font-bold">Durasi (menit)<input type="number" min={15} max={480} step={15} className={inputCls} value={rf.dur} onChange={(e) => setRf({ ...rf, dur: Number(e.target.value) })} /></label>
        <label className="col-span-2 flex flex-col gap-1.5 text-[13px] font-bold">Ruangan
          <select className={inputCls} value={rf.roomId} onChange={(e) => setRf({ ...rf, roomId: e.target.value })}><RoomOptions rooms={rooms.filter((r) => r.isActive || r.id === rf.roomId)} /><option value={EXTERNAL_ROOM}>Di luar gereja…</option></select>
        </label>
        {rf.roomId === EXTERNAL_ROOM && <VenueInput className="col-span-2" value={rf.venue} onChange={(v) => setRf({ ...rf, venue: v })} />}
        {isGladiKind(rf.kind)
          ? <p className="col-span-2 m-0 rounded-xl bg-white px-3 py-2.5 text-[13px] font-bold text-[var(--ink)]">Gladi: semua petugas acara ini wajib hadir.</p>
          : <RehearsalParticipants teams={d?.teams ?? []} seats={reh?.participants ?? []} value={rf.ids} onChange={(ids) => setRf((x) => ({ ...x, ids }))} canEdit={partEditable} />}
        <label className="col-span-2 flex flex-col gap-1.5 text-[13px] font-bold">Catatan<input className={inputCls} value={rf.note} onChange={(e) => setRf({ ...rf, note: e.target.value })} placeholder="opsional" /></label>
      </div>
      <p className="text-xs font-medium text-[var(--ink-2)]">Latihan harus sebelum ibadah dimulai.{d?.pair && !rf.editId ? ` Cukup dibuat sekali: otomatis berlaku juga untuk ${d.pair.title}.` : ""}{d?.pair && rf.editId ? ` Perubahan ikut ke ${d.pair.title} bila latihannya sama.` : ""}</p>
      <div className="flex gap-2.5">
        <button className={btnPrimary} disabled={busy || !rf.date || !rf.roomId || (rf.roomId === EXTERNAL_ROOM && !!venueProblem(rf.venue))} onClick={() => void submitRehearsal()}>Simpan sesi</button>
        <button className={btnGhost} onClick={() => setRf({ ...rf, open: false })}>Batal</button>
      </div>
    </div>
  ) : null;

  return (
    <div className="flex flex-col gap-5">
      {/* Kepala */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Link href="/jadwal" aria-label="Kembali ke daftar jadwal" className="grid size-10 place-items-center rounded-xl border border-[var(--line)] bg-white text-lg font-bold">‹</Link>
          <div className="flex h-[68px] w-14 flex-none flex-col items-center justify-center rounded-t-[28px] rounded-b-[10px] leading-[1.1]" style={{ background: tone.bg, color: tone.fg, border: `1.5px solid ${tone.dot}` }} aria-hidden="true">
            <span className="text-[10.5px] font-bold tracking-[0.06em]">{WEEKDAYS[dt.getUTCDay()]}</span>
            <span className="text-[22px] font-extrabold">{ymd(d.startsAt).slice(8)}</span>
            <span className="text-[10.5px] font-bold">{MONTHS[dt.getUTCMonth()].slice(0, 3).toUpperCase()}</span>
          </div>
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-[24px] font-extrabold leading-tight tracking-tight">{d.title}</h2>
              <span className="whitespace-nowrap rounded-full px-2.5 py-[3px] text-xs font-bold" style={{ background: st.bg, color: st.fg }}>{st.text}</span>
            </div>
            <span className="text-[13px] font-semibold text-[var(--ink-2)]">{d.number} · {dayLong(d.startsAt)}{d.createdBy ? ` · dibuat oleh ${d.createdBy}` : ""}</span>
          </div>
        </div>
        {perms.publish && d.status === "CANCELLED" && (
          <div className="flex flex-wrap gap-2.5 max-md:hidden">
            <button className={btnPrimary} disabled={busy} onClick={reopen}>Aktifkan kembali</button>
          </div>
        )}
        {perms.publish && editable && (
          <div className="flex flex-wrap gap-2.5 max-md:hidden">
            {d.status === "DRAFT" && <button className={btnPrimary} disabled={busy} onClick={publish}>Terbitkan jadwal</button>}
            {d.status === "PUBLISHED" && <button className={btnPrimary} disabled={busy} onClick={() => setNotifyOpen(true)}>Beri tahu pelayan</button>}
            {d.status === "PUBLISHED" && <button className={btnGhost} disabled={busy} onClick={unpublish}>Tarik ke draf</button>}
            <button className={btnDanger} onClick={() => setCancelOpen((v) => !v)}>Batalkan acara</button>
          </div>
        )}
      </div>

      <Fab dot={infoDirty && perms.editEvent && editable} quick={perms.editEvent && editable && infoDirty ? "save" : undefined} actions={[
        ...(perms.editEvent && editable ? [{ key: "save", label: "Simpan perubahan", icon: "save" as const, tone: "primary" as const, disabled: busy || !infoDirty, busy, onClick: () => { void saveInfo(); } }] : []),
        ...(perms.publish && editable && d.status === "DRAFT" ? [{ key: "publish", label: "Terbitkan jadwal", icon: "publish" as const, tone: "gold" as const, disabled: busy, onClick: () => { void publish(); } }] : []),
        ...(perms.publish && editable && d.status === "PUBLISHED" ? [{ key: "notify", label: "Beri tahu pelayan", icon: "bell" as const, tone: "gold" as const, disabled: busy, onClick: () => setNotifyOpen(true) }] : []),
        ...(perms.publish && editable && d.status === "PUBLISHED" ? [{ key: "unpublish", label: "Tarik ke draf", icon: "unpublish" as const, tone: "neutral" as const, disabled: busy, onClick: () => { void unpublish(); } }] : []),
        ...(perms.publish && d.status === "CANCELLED" ? [{ key: "reopen", label: "Aktifkan kembali", icon: "check" as const, tone: "primary" as const, disabled: busy, busy, onClick: () => { void reopen(); } }] : []),
        ...(perms.publish && editable ? [{ key: "cancel", label: "Batalkan acara", icon: "cancel" as const, tone: "danger" as const, onClick: () => { setCancelOpen(true); setTimeout(() => document.getElementById("batalkan-acara")?.scrollIntoView({ behavior: "smooth", block: "center" }), 50); } }] : []),
      ]} />

      {notifyOpen && <NotifyStaff eventId={eventId} title={d.title} onClose={() => setNotifyOpen(false)} />}
      {publishPreview && <PublishPair preview={publishPreview} busy={busy} onChoose={(c) => void publishWithPair(c)} onClose={() => setPublishPreview(null)} />}

      {cancelOpen && (
        <div id="batalkan-acara" className="flex flex-wrap items-end gap-3 rounded-2xl border border-[#F0C9C9] bg-[#FFF8F8] p-4">
          <label className="flex min-w-60 flex-1 flex-col gap-1.5 text-[13px] font-bold">Alasan pembatalan
            <input className={inputCls} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="mis. gedung dipakai acara lain" />
          </label>
          <button className="h-11 rounded-xl bg-[#B42318] px-5 text-sm font-bold text-white disabled:opacity-50" disabled={busy || cancelReason.trim().length < 3} onClick={cancel}>Ya, batalkan</button>
        </div>
      )}

      {banner && (
        <>
        {/* HP: kartu ini menjadi dialog melayang di tengah layar, jadi tidak terlewat saat halaman digulir */}
        <div className="fixed inset-0 z-[74] bg-[#171a2c]/45 backdrop-blur-[2px] md:hidden" onClick={() => setBanner(null)} aria-hidden="true" />
        <div role="alert" data-keep className={`flex flex-col gap-3 rounded-2xl border p-4 max-md:fixed max-md:inset-x-4 max-md:top-1/2 max-md:z-[75] max-md:max-h-[80vh] max-md:-translate-y-1/2 max-md:overflow-y-auto max-md:shadow-[0_24px_60px_-20px_rgba(30,34,90,0.5)] ${banner.kind === "error" ? "border-[#F0C9C9] bg-[#FFF5F5]" : "border-[#EAD9AE] bg-[#FFFBF0]"}`}>
          <div className="flex items-start gap-3">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className={`text-sm font-extrabold ${banner.kind === "error" ? "text-[#9B1C1C]" : "text-[#6F4304]"}`}>{banner.title}</span>
              <span className="text-sm font-medium text-[#3A3F58]">{banner.message}</span>
            </div>
            <button onClick={() => setBanner(null)} className="rounded-lg px-2.5 py-1 text-xs font-bold text-[var(--ink-2)] hover:bg-white">Tutup</button>
          </div>
          {banner.override && (
            <div className="flex flex-wrap items-end gap-3 border-t border-[#F0C9C9] pt-3">
              <label className="flex min-w-60 flex-1 flex-col gap-1.5 text-[13px] font-bold">Tembus bentrok sebagai Superadmin — alasan wajib dicatat
                <input className={inputCls} value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} placeholder="min. 5 karakter" />
              </label>
              <button className="h-11 rounded-xl bg-[#B42318] px-5 text-sm font-bold text-white disabled:opacity-50" disabled={busy || overrideReason.trim().length < 5} onClick={() => banner.override!(overrideReason.trim())}>Tembus bentrok</button>
            </div>
          )}
        </div>
        </>
      )}

      {d.locked && (
        <div role="status" className="rounded-2xl border border-[#EAD9AE] bg-[#FFFBF0] px-4 py-3 text-sm font-semibold text-[#6F4304]">Ibadah ini sudah lewat 2 bulan, jadi hanya bisa dilihat dan tidak bisa diubah lagi.</div>
      )}

      {/* ringkasan terisi dan tab (Info, Petugas, Latihan, Lagu, Kehadiran) */}
      <div ref={topRef} className="scroll-mt-2" aria-hidden="true" />
      <div className="-mb-3 flex items-center gap-3 rounded-2xl border border-[var(--line)] bg-white px-4 py-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className={`text-[13px] font-extrabold ${filled === total && total > 0 ? "text-[#1B6B34]" : "text-[#6F4304]"}`}>{filled === total && total > 0 ? "Semua posisi terisi" : `${total - filled} posisi belum terisi`}</span>
          <div className="h-1.5 overflow-hidden rounded-full bg-[#ECEEF4]"><div className="h-full rounded-full bg-[var(--primary)]" style={{ width: `${total ? (filled / total) * 100 : 0}%` }} /></div>
        </div>
        <span className="flex-none text-sm font-extrabold tabular-nums">{filled}<span className="font-semibold text-[var(--ink-2)]"> / {total}</span></span>
      </div>
      {/* baris tab menempel di atas layar saat digulir; harus anak langsung dari kolom halaman supaya tetap menempel sepanjang halaman */}
      <div className={`${stickyPage} -mb-2`}>
        <div role="tablist" aria-label="Bagian jadwal" className="flex gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {tabs.map((t) => {
            const on = active === t.key;
            return (
              <button key={t.key} id={`etab-${t.key}`} role="tab" type="button" aria-selected={on} onClick={() => setTab(t.key)}
                className={`flex h-11 flex-none items-center gap-2 whitespace-nowrap rounded-xl border px-4 text-sm font-bold ${on ? "border-[var(--primary)] bg-[var(--primary)] text-white" : "border-[var(--line)] bg-white text-[var(--primary-ink)]"}`}>
                {t.label}
                {t.badge && (
                  <span className={`rounded-full px-2 py-0.5 text-[11.5px] font-extrabold tabular-nums ${on ? "bg-white/25 text-white" : t.state === "ok" ? "bg-[#E3F3E7] text-[#1B6B34]" : t.state === "warn" ? "bg-[#FBEFD6] text-[#6F4304]" : "bg-[var(--bg)] text-[var(--ink-2)]"}`}>{t.badge}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-5">
        <div className="flex min-w-0 flex-col gap-5">
          <section className={`${card} ${hid("info")}`}>
            <SectionTitle>Informasi acara</SectionTitle>
            {!perms.editEvent ? (
              <dl className="m-0 mt-3 grid grid-cols-[auto_1fr] gap-x-5 gap-y-2.5 text-sm">
                {([
                  ["Tanggal", dayLong(d.startsAt)],
                  ["Waktu", `${hm(d.startsAt)}–${hm(d.endsAt)}`],
                  ["Ruangan", f.onl.online ? "Online" : roomLabel(f.roomId, f.venue)],
                  ["Tema", f.theme],
                  ["Padus", f.padus],
                ] as const).filter(([, v]) => v).map(([k, v]) => (
                  <div key={k} className="contents"><dt className="font-bold text-[var(--ink-2)]">{k}</dt><dd className="m-0 font-semibold">{v}</dd></div>
                ))}
              </dl>
            ) : (<>
            <div role="tablist" aria-label="Bagian informasi" className="mt-3 flex gap-1.5 overflow-x-auto border-b border-[var(--line-2)] pb-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {subTabs.map((t) => (
                <button key={t.key} role="tab" type="button" aria-selected={sub === t.key} onClick={() => setSub(t.key)}
                  className={`relative h-10 flex-none whitespace-nowrap rounded-full px-4 text-[13.5px] font-bold ${sub === t.key ? "bg-[var(--primary-soft)] text-[var(--primary-ink)]" : "text-[var(--ink-2)] hover:bg-[var(--bg)]"}`}>
                  {t.label}
                  {t.dirty && <span className="absolute right-2 top-2 size-1.5 rounded-full bg-[var(--gold-ink)]" role="img" aria-label="ada perubahan" />}
                </button>
              ))}
            </div>

            {/* Dasar */}
            <div className={`mt-4 grid grid-cols-2 gap-3.5 lg:grid-cols-3 ${showSub("dasar")}`}>
              <label className="col-span-2 flex flex-col gap-1.5 text-[13px] font-bold lg:col-span-3">Judul
                <input className={inputCls} value={f.title} disabled={!perms.editEvent || !editable} onChange={(e) => setF({ ...f, title: e.target.value })} />
              </label>
              <label className="col-span-2 flex flex-col gap-1.5 text-[13px] font-bold lg:col-span-1">Tanggal
                <input type="date" className={inputCls} value={f.date} disabled={!perms.editEvent || !editable} onChange={(e) => setF({ ...f, date: e.target.value })} />
              </label>
              <label className="flex flex-col gap-1.5 text-[13px] font-bold">Mulai
                <input type="time" className={inputCls} value={f.start} disabled={!perms.editEvent || !editable} onChange={(e) => setF({ ...f, start: e.target.value, end: addToTime(e.target.value, Math.max(diffMin(f.start, f.end), 15)) })} />
              </label>
              <label className="flex flex-col gap-1.5 text-[13px] font-bold">Selesai
                <input type="time" className={inputCls} value={f.end} disabled={!perms.editEvent || !editable} onChange={(e) => setF({ ...f, end: e.target.value })} />
              </label>
              {!f.onl.online ? (
                <label className="col-span-2 flex flex-col gap-1.5 text-[13px] font-bold lg:col-span-1">Ruangan
                  <select className={inputCls} value={f.roomId} disabled={!perms.editEvent || !editable} onChange={(e) => setF({ ...f, roomId: e.target.value })}>
                    {!f.roomId && <option value="">Pilih ruangan…</option>}
                    <RoomOptions rooms={rooms.filter((r) => r.isActive || r.id === f.roomId)} />
                    <option value={EXTERNAL_ROOM}>Di luar gereja…</option>
                  </select>
                </label>
              ) : <p className="col-span-2 m-0 self-end rounded-xl bg-[var(--bg)] px-3.5 py-2.5 text-[13px] font-semibold text-[var(--ink-2)]">Acara online, tidak memakai ruangan. Tautan ada di bagian Akses.</p>}
              {!f.onl.online && f.roomId === EXTERNAL_ROOM && <VenueInput className="col-span-2" value={f.venue} disabled={!perms.editEvent || !editable} onChange={(v) => setF({ ...f, venue: v })} />}
            </div>

            {/* Ibadah */}
            <div className={`mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2 ${showSub("ibadah")}`}>
              <label className="flex flex-col gap-1.5 text-[13px] font-bold sm:col-span-2">Tema ibadah <span className="font-medium text-[var(--ink-2)]">(opsional)</span>
                <textarea rows={2} maxLength={600} className={`${inputCls} h-auto min-h-[44px] py-2.5`} value={f.theme} disabled={!perms.editEvent || !editable} onChange={(e) => setF({ ...f, theme: e.target.value })} placeholder="mis. Hidup dalam terang kasih Kristus" />
              </label>
              {!f.onl.online && (
              <label className="flex flex-col gap-1.5 text-[13px] font-bold sm:col-span-2">Padus <span className="font-medium text-[var(--ink-2)]">(opsional, catatan saja)</span>
                <input maxLength={200} className={inputCls} value={f.padus} disabled={!perms.editEvent || !editable} onChange={(e) => setF({ ...f, padus: e.target.value })} placeholder="mis. Padus Rayon 3 membawakan 2 lagu" />
              </label>
              )}
              <label className="flex flex-col gap-1.5 text-[13px] font-bold">Kehadiran dicatat
                <select className={inputCls} value={f.mode} disabled={!perms.editEvent || !editable} onChange={(e) => setF({ ...f, mode: e.target.value })}>
                  <option value="COUNT">Jumlah saja</option>
                  <option value="NAMES">Per nama</option>
                </select>
              </label>
            </div>

            {/* Tampilan */}
            <div className={`mt-4 ${showSub("tampilan")}`}>
              <EventLook title={f.title} value={{ colorKey: f.colorKey, marker: f.marker }} onChange={(v) => setF({ ...f, ...v })} disabled={!perms.editEvent || !editable} showMarker={!d.pair} />
            </div>

            {/* Akses */}
            <div className={`mt-4 flex flex-col gap-3.5 ${showSub("akses")}`}>
              <OnlineFields kind="IBADAH" value={f.onl} onChange={(onl) => setF({ ...f, onl })} disabled={!perms.editEvent || !editable} />
              <AudienceFields value={f.aud} onChange={(aud) => setF({ ...f, aud })} disabled={!perms.editEvent || !editable} />
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-semibold text-[var(--ink-2)]">Waktu dan ruangan bisa diubah untuk acara ini saja. Orang yang sudah dijadwalkan ikut pindah jam, dan ditolak bila bentrok.</span>
              {perms.editEvent && editable && <button className={`${btnPrimary} max-md:hidden`} disabled={busy || !infoDirty} onClick={saveInfo}>Simpan perubahan</button>}
            </div>
            </>)}
          </section>

          {(d.attendance || (d.status === "PUBLISHED" && perms.editEvent)) && (
            <section className={`${card} ${hid("hadir")}`}>
              <div className="flex flex-wrap items-center gap-3">
                <SectionTitle>Kehadiran</SectionTitle>
                <span className="flex-1" />
                {perms.editEvent && d.attendanceOpen && <Link href={`/hadir/${d.id}`} className={btnGhost}>{d.attendance ? "Ubah kehadiran" : "Isi kehadiran"}</Link>}
              </div>
              {d.attendance ? (
                <p className="mt-2 text-sm font-semibold">
                  <span className="text-[22px] font-extrabold">{d.attendance.total}</span> orang hadir
                  {d.attendance.mode === "NAMES" && <span className="text-xs font-medium text-[var(--ink-2)]"> (dicatat per nama)</span>}
                  {d.attendance.note && <span className="mt-1 block text-xs font-medium text-[var(--ink-2)]">Catatan: {d.attendance.note}</span>}
                </p>
              ) : <p className="mt-2 text-sm font-medium text-[var(--ink-2)]">Belum ada kehadiran yang dicatat.</p>}
              <p className="mt-2 text-xs font-semibold text-[var(--ink-2)]">Bisa diisi atau diubah mulai tanggal ibadah sampai 1 bulan sesudahnya.</p>
            </section>
          )}

          {d.pair && editable && perms.assign && (
            <div className={`flex flex-wrap items-center gap-3 rounded-2xl border border-[#D0D3E8] bg-[#FAFAFF] px-5 py-3.5 max-md:px-4 ${hid("petugas")}`}>
              <span className="min-w-0 flex-1 text-sm font-semibold text-[#3A3F58]">
                Hari ini juga ada <Link href={`/jadwal/${d.pair.id}`} className="font-extrabold text-[var(--primary-ink)] underline">{d.pair.title}</Link>
                {d.pair.filled > 0 ? ` (${d.pair.filled} kursi terisi).` : " (belum ada personel)."} Perubahan posisi, tim, kursi, dan mode band akan ditanyakan: juga berlaku di sana atau tidak.
                {pairDiff && (
                  <span className="mt-1.5 block rounded-lg bg-[#FBEFD6] px-3 py-2 text-[13px] font-semibold text-[#6F4304]">
                    Susunan berbeda dengan {d.pair.title}:
                    {pairDiff.onlyHere.length > 0 && <> hanya ada di sini: {pairDiff.onlyHere.join(", ")}.</>}
                    {pairDiff.onlyThere.length > 0 && <> hanya ada di sana: {pairDiff.onlyThere.join(", ")}.</>}
                    {pairDiff.people > 0 && <> {pairDiff.people} kursi orangnya berbeda.</>}
                    {pairDiff.onlyHere.length > 0 && " Buka ibadah satunya lalu pilih \"Isi dari\" untuk menyamakan."}
                  </span>
                )}
              </span>
              {(d.pair.filled > 0 || d.pair.sessions > 0 || (pairDiff?.onlyThere.length ?? 0) > 0) && (
                <button type="button" className={`${btnGhost} whitespace-nowrap max-md:w-full`} disabled={busy} onClick={copyFromPair}>
                  <span className="max-md:hidden">Isi dari {d.pair.title}</span>
                  <span className="md:hidden">Isi dari {d.pair.title.replace(/^ibadah\s+/i, "")}</span>
                </button>
              )}
            </div>
          )}

          {d.songs && d.status !== "CANCELLED" && (
            <section className={`${card} ${hid("lagu")}`}>
              <div className="mb-3 flex flex-wrap items-center gap-3">
                <SectionTitle>Lagu ibadah</SectionTitle>
                <span className="whitespace-nowrap rounded-full bg-[var(--bg)] px-2.5 py-0.5 text-xs font-bold text-[var(--ink-2)]">{d.songs.songs.length} lagu</span>
              </div>
              <SongsCard songs={d.songs} eventTitle={d.title} startsAt={d.startsAt} />
            </section>
          )}

          {active === "petugas" && sections.length > 0 && (
            <div role="tablist" aria-label="Tim pelayanan" className="-mb-1 flex gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {sections.map((t) => {
                const n = t.seats.length, ok = t.seats.filter((x) => x.person).length, on = curTeam === t.teamTypeId;
                return (
                  <button key={t.teamTypeId} role="tab" type="button" aria-selected={on} onClick={() => setPetTeam(t.teamTypeId)}
                    className={`flex h-10 flex-none items-center gap-2 whitespace-nowrap rounded-full border px-3.5 text-[13.5px] font-bold ${on ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-ink)]" : "border-[var(--line)] bg-white text-[var(--ink-2)]"}`}>
                    {d.staff && <span aria-hidden="true" className={`size-2 flex-none rounded-full ${d.staff[t.group ?? "TKI"] ? "bg-[#639922]" : "bg-[#EF9F27]"}`} />}
                    {t.name.replace(/^tim\s+/i, "")}
                    <span className={`rounded-full px-2 py-0.5 text-[11.5px] font-extrabold tabular-nums ${n > 0 && ok === n ? "bg-[#E3F3E7] text-[#1B6B34]" : "bg-[#FBEFD6] text-[#6F4304]"}`}>{ok}/{n}</span>
                  </button>
                );
              })}
            </div>
          )}

          {(d.bandMode === "NO_BAND" || d.seats.some((x) => x.bandOnly)) && (
            <section className={`${card} ${bandShown ? "" : "hidden"}`}>
              <div className="flex flex-wrap items-center gap-3">
                <SectionTitle>Band atau No Band</SectionTitle>
                <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold ${d.bandMode === "NO_BAND" ? "bg-[var(--gold-soft)] text-[#6F4304]" : "bg-[var(--primary-soft)] text-[var(--primary-ink)]"}`}>{d.bandMode === "NO_BAND" ? "No Band" : "Band"}</span>
                <span className="flex-1" />
                {perms.band && editable && (
                  d.bandMode === "BAND"
                    ? <button className={btnGhost} disabled={busy} onClick={() => void setBand("NO_BAND")}>Jadikan No Band</button>
                    : <button className={btnGhost} disabled={busy} onClick={() => void setBand("BAND")}>Kembalikan ke Band</button>
                )}
              </div>
              <p className="mt-2 text-xs font-semibold text-[var(--ink-2)]">{d.bandMode === "NO_BAND" ? "No Band: hanya piano, keyboard, atau PSR. Posisi bass, gitar, drum dan sejenisnya tidak dipakai." : "Band: lengkap dengan bass, gitar, drum dan sejenisnya."}</p>
            </section>
          )}

          {sections.map((t) => {
            const extra = !!t.extra;
            // tim khusus acara tidak ada di master: posisinya diambil dari kursi yang sudah ada
            const teamMin = extra ? [...new Map(t.seats.map((x) => [x.ministryId, { id: x.ministryId, name: x.ministryName }])).values()] : teams.find((x) => x.id === t.teamTypeId)?.ministries ?? [];
            return (
              <section key={t.teamTypeId} className={`${card} ${active === "petugas" && curTeam === t.teamTypeId ? "" : "hidden"}`}>
                <div className="flex flex-wrap items-center gap-3">
                  {renaming?.id === t.teamTypeId ? (
                    <span className="flex items-center gap-2">
                      <input className={`${inputCls} !h-10 w-48`} value={renaming.value} maxLength={40} autoFocus aria-label="Nama tim"
                        onChange={(e) => setRenaming({ id: t.teamTypeId, value: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") void saveRename(); if (e.key === "Escape") setRenaming(null); }} />
                      <button className={btnPrimary} disabled={busy || !renaming.value.trim()} onClick={() => void saveRename()}>Simpan</button>
                      <button className={btnGhost} onClick={() => setRenaming(null)}>Batal</button>
                    </span>
                  ) : <SectionTitle>{t.name}</SectionTitle>}
                  <span className="whitespace-nowrap rounded-full bg-[var(--bg)] px-2.5 py-0.5 text-xs font-bold text-[var(--ink-2)]">{t.seats.filter((s) => s.person).length}/{t.seats.length}</span>
                  {d.staff && (() => {
                    const g = t.group ?? "TKI", out = !!d.staff[g], may = !!d.canStaff?.includes(g) && editable;
                    return (
                      <>
                        <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold ${out ? "bg-[#E3F3E7] text-[#1B6B34]" : "bg-[#FBEFD6] text-[#6F4304]"}`}>{g} {out ? "terbit" : "draf"}</span>
                        {may && <button type="button" className={btnGhost} disabled={busy} onClick={() => void staffToggle(g, !out)}>{out ? "Tarik ke draf" : "Terbitkan"}</button>}
                      </>
                    );
                  })()}
                  {extra && <span className="whitespace-nowrap rounded-full bg-[var(--gold-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[#6F4304]" title="Tim ini hanya ada di acara ini dan tidak masuk daftar tim tetap">Khusus acara ini</span>}
                  {extra && perms.editEvent && editable && <IconButton label="Ganti nama tim" icon="edit" size="sm" onClick={() => setRenaming({ id: t.teamTypeId, value: t.name })} />}
                  <span className="flex-1" />
                  {perms.editEvent && editable && !viewOnlyTeam(t.teamTypeId) && (ebmTeam(t.teamTypeId) || inScope(t.teamTypeId)) && <IconButton label="Hapus tim" icon="trash" tone="danger" size="sm" onClick={() => removeTeam(t.teamTypeId, t.name)} />}
                </div>

                <div className="mt-3 flex flex-col divide-y divide-[var(--line-2)]">
                  {t.seats.length === 0 && <p className="py-3 text-sm text-[var(--ink-2)]">Belum ada posisi di tim ini.</p>}
                  {t.seats.map((s) => (
                    <div key={s.id} className="flex flex-col gap-2.5 py-2.5">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="flex-none text-sm font-semibold text-[var(--ink-2)] max-md:order-1 max-md:flex-1 md:w-32">{s.label}</span>
                        {s.person ? (
                          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5 max-md:order-3 max-md:basis-full">
                            <span className="grid size-8 flex-none place-items-center rounded-full bg-[var(--primary-soft)] text-xs font-bold text-[var(--primary-ink)]" aria-hidden="true">{initials(s.person.name)}</span>
                            <span className="min-w-0 break-words text-sm font-bold">{s.person.name}</span>
                            {d.staff && s.group && !d.staff[s.group] && s.hasAccount && (
                              <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11.5px] font-bold ${s.response === "ACCEPTED" ? "bg-[#E3F3E7] text-[#1B6B34]" : s.response === "DECLINED" ? "bg-[#FCE8EC] text-[#9B1C3A]" : "bg-[var(--bg)] text-[var(--ink-2)]"}`}>{s.response === "ACCEPTED" ? "Bersedia" : s.response === "DECLINED" ? "Tidak bersedia" : "Belum dijawab"}</span>
                            )}
                            {canHints && hints && <HintIcon hint={hints.byPerson[s.person.id]} open={hintOpen.has(s.id)} onToggle={() => toggleHint(s.id)} label={s.person.name} />}
                            {s.ministryName === "Pembicara" && <span className="whitespace-nowrap rounded-full bg-[var(--gold-soft)] px-2 py-0.5 text-[11px] font-bold text-[#6F4304]" title={s.person.originChurch ?? undefined}>{s.person.origin === "LUAR" ? <>Luar{s.person.originChurch && <span className="hidden md:inline"> · {s.person.originChurch}</span>}</> : "Dalam"}</span>}
                          </div>
                        ) : (
                          <div className="flex-1 max-md:order-3 max-md:basis-full">
                            {seatEditable(s) ? (
                              <AddButton variant="chip" className="whitespace-nowrap" onClick={() => setPicker(picker === s.id ? null : s.id)} label={<>Pilih<span className="hidden md:inline"> orang</span></>} />
                            ) : <span className="text-sm font-semibold italic text-[#B7791F]">Belum diisi</span>}
                          </div>
                        )}
                        {s.person && seatEditable(s) && (
                          <div className="flex items-center gap-1 max-md:order-4 max-md:flex-1">
                            <IconButton label="Ganti orang" icon="swap" size="sm" onClick={() => setPicker(picker === s.id ? null : s.id)} />
                            <IconButton label="Kosongkan posisi" icon="x" size="sm" onClick={() => void assignSeat(s, null)} />
                          </div>
                        )}
                        {seatsStructEditable(t.teamTypeId) && <span className="flex-none max-md:order-2"><IconButton label={`Hapus posisi ${s.label}`} icon="trash" tone="danger" size="sm" onClick={() => removeSeat(s.id, s.label)} /></span>}
                      </div>
                      {s.person && hints && hintOpen.has(s.id) && hints.byPerson[s.person.id] && <HintPanel hint={hints.byPerson[s.person.id]!} mediumDays={hints.rule.mediumDays} />}
                      {picker === s.id && (
                        <SeatPicker canAddPerson={perms.addPerson} eventId={eventId} seatId={s.id} seatLabel={s.label} timeLabel={timeLabel} onClose={() => setPicker(null)} onPick={(pid, info) => void assignSeat(s, pid, info)} />
                      )}
                    </div>
                  ))}
                </div>

                {t.committee && <p className="m-0 mt-3 rounded-xl bg-[var(--primary-soft)] px-3.5 py-2.5 text-[12.5px] font-semibold text-[var(--primary-ink)]">Yang bertugas di tim panitia otomatis jadi penjadwal acara ini (semua kecuali tab EBM).</p>}
                
                {seatsStructEditable(t.teamTypeId) && (
                  addSeatTeam === t.teamTypeId ? (
                    <AddSeatForm extra={extra} ministries={teamMin} canCreate={ebmTeam(t.teamTypeId) ? true : perms.editEvent} onAdd={addSeat} onCreate={(name, req, n) => (extra ? addExtraSeat(t.teamTypeId, name, req, n) : addNewSeat(t.teamTypeId, name, req, n))} onClose={() => setAddSeatTeam(null)} busy={busy} />
                  ) : (
                    <AddButton variant="soft" label="Tambah posisi" className="mt-3" onClick={() => setAddSeatTeam(t.teamTypeId)} />
                  )
                )}
              </section>
            );
          })}

          {perms.editEvent && editable && (
            <div className={`rounded-[20px] border border-dashed border-[#B9BDDA] p-4 ${hid("petugas")}`}>
              {extraOpen ? (
                <ExtraTeamForm busy={busy} onSave={addExtraTeam} onClose={() => setExtraOpen(false)} />
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <span className="min-w-0 flex-1 text-sm font-bold text-[var(--ink-2)]">Tim khusus acara ini · mis. Drama, Solo Performance, Handmime, Dekor untuk Natal</span>
                  <AddButton variant="soft" label="Buat tim khusus" onClick={() => setExtraOpen(true)} />
                </div>
              )}
            </div>
          )}

          {perms.editEvent && editable && perms.scope === null && unusedTeams.length > 0 && (
            <div className={`flex flex-wrap items-center gap-3 rounded-[20px] border border-dashed border-[#B9BDDA] p-4 ${hid("petugas")}`}>
              <span className="text-sm font-bold text-[var(--ink-2)]">Tambah tim untuk acara ini · mis. bagi roti &amp; anggur</span>
              <select aria-label="Pilih tim" className="h-10 rounded-xl border border-[var(--line)] bg-white px-3 text-sm font-semibold" defaultValue="" onChange={(e) => { if (e.target.value) { void addTeam(e.target.value); e.target.value = ""; } }}>
                <option value="">Pilih tim…</option>
                {unusedTeams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
          )}
        </div>


          {!d?.isOnline && (
          <section className={`${card} ${hid("latihan")}`}>
            <div className="flex items-center gap-3"><SectionTitle>Jadwal latihan</SectionTitle><span className="flex-1" /><span className="whitespace-nowrap rounded-full bg-[var(--bg)] px-2.5 py-0.5 text-xs font-bold text-[var(--ink-2)]">{reh?.sessions.length ?? 0} kali</span></div>
            <div className="mt-3 flex flex-col gap-2.5">
              {reh?.sessions.length === 0 && <p className="text-sm text-[var(--ink-2)]">Belum ada sesi latihan.</p>}
              {reh?.sessions.map((s) => rf.open && rf.editId === s.id ? <div key={s.id}>{rehForm}</div> : (
                <div key={s.id} className="rounded-xl bg-[var(--bg)] p-2.5">
                  <div className="flex items-center gap-3">
                  <div className="grid h-12 w-11 flex-none place-items-center rounded-lg bg-white text-center text-[10px] font-bold leading-tight text-[var(--ink-2)]" aria-hidden="true">
                    <span>{WEEKDAYS[new Date(`${ymd(s.startsAt)}T00:00:00Z`).getUTCDay()]}<br /><span className="text-[17px] font-extrabold text-[var(--ink)]">{ymd(s.startsAt).slice(8)}</span></span>
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col leading-tight">
                    <span className="text-sm font-bold">{isGladiKind(s.kind) ? kindName(s.kind) : `Latihan ke-${s.seq}`}{d && !(new Date(s.startsAt).getTime() >= new Date(d.startsAt).getTime()) && <span className="ml-2 whitespace-nowrap rounded-md bg-[var(--primary-soft)] px-1.5 py-0.5 text-[11px] font-extrabold text-[var(--primary-ink)]">{hMinus(ymd(s.startsAt), ymd(d.startsAt))}</span>}{d && new Date(s.startsAt).getTime() >= new Date(d.startsAt).getTime() && <span className="ml-2 rounded-md bg-[#FDECEC] px-1.5 py-0.5 text-[11px] font-extrabold text-[#A12B2B]">Sesudah ibadah, ubah</span>}</span>
                    <span className="text-xs font-semibold text-[var(--ink-2)]">{dayShort(s.startsAt)} · {hm(s.startsAt)}–{hm(s.endsAt)} · {s.room.external ? `Di luar gereja: ${s.room.name}` : s.room.name}</span>
                    {s.shared && d?.pair && <span className="text-xs font-semibold text-[#1B6B34]">Juga berlaku untuk {d.pair.title}</span>}
                    {s.note && <span className="truncate text-xs text-[var(--ink-2)]">{s.note}</span>}
                    {resNote?.id === s.id ? (
                      <div className="mt-1.5 flex flex-col gap-1.5">
                        <textarea rows={3} maxLength={1000} autoFocus className={`${inputCls} h-auto py-2 text-[13px]`} value={resNote.text} onChange={(e) => setResNote({ id: s.id, text: e.target.value })} placeholder="mis. Tempo drum masih kabur, ulangi lagu 2 sebelum ibadah" />
                        <div className="flex gap-2"><button className={`${btnPrimary} !h-9 !px-3 text-[13px]`} onClick={() => void saveResultNote()}>Simpan catatan</button><button className={`${btnGhost} !h-9 !px-3 text-[13px]`} onClick={() => setResNote(null)}>Batal</button></div>
                      </div>
                    ) : s.resultNote ? (
                      <span className="mt-1 whitespace-pre-line rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)]"><span className="font-extrabold text-[var(--ink-2)]">Hasil latihan: </span>{s.resultNote}</span>
                    ) : null}
                    {s.canWriteResult && resNote?.id !== s.id && <button onClick={() => setResNote({ id: s.id, text: s.resultNote ?? "" })} className="mt-1 self-start text-xs font-bold text-[var(--primary-ink)] hover:underline">{s.resultNote ? "Ubah catatan hasil" : "＋ Catatan hasil latihan"}</button>}
                  </div>
                  {perms.rehearsal && editable && (
                    <div className="self-start"><RowActions onEdit={() => openRehearsal(s)} onDelete={() => delRehearsal(s.id)} editLabel={isGladiKind(s.kind) ? `Ubah ${kindName(s.kind).toLowerCase()}` : `Ubah latihan ke-${s.seq}`} deleteLabel={isGladiKind(s.kind) ? `Hapus ${kindName(s.kind).toLowerCase()}` : `Hapus latihan ke-${s.seq}`} /></div>
                  )}
                  </div>
                  {(() => {
                    const groups = sessionGroups(s);
                    if (!groups.length) return null;
                    const open = openSess.has(s.id);
                    return (
                      <div className="mt-2">
                        <button type="button" aria-expanded={open} onClick={() => setOpenSess((o) => { const n = new Set(o); if (n.has(s.id)) n.delete(s.id); else n.add(s.id); return n; })} className="flex w-full items-center gap-2 rounded-lg bg-white px-3 py-2 text-left">
                          <span className="flex flex-none">{groups.map((g, i) => <span key={g.id} className="h-3.5 w-3.5 rounded-full border-2 border-white" style={{ background: g.tone.dot, marginLeft: i ? -4 : 0 }} />)}</span>
                          <span className="min-w-0 flex-1 truncate text-xs font-semibold text-[var(--ink-2)]">{groups.map((g) => g.name).join(" · ")}</span>
                          <span aria-hidden="true" className={`text-[13px] text-[var(--ink-2)] transition-transform ${open ? "rotate-180" : ""}`}>▾</span>
                        </button>
                        {open && (
                          <div className="mt-1.5 flex flex-col gap-1.5">
                            {groups.map((g) => (
                              <div key={g.id} className="flex overflow-hidden rounded-lg bg-white">
                                <div className="w-[92px] flex-none px-2.5 py-2 text-xs font-extrabold leading-snug" style={{ background: g.tone.bg, color: g.tone.fg }}>{g.name}</div>
                                <div className="min-w-0 flex-1 px-2.5 py-1.5 text-[12.5px]">
                                  {g.people.map((p) => (
                                    <div key={p.assignmentId} className="flex items-baseline justify-between gap-2 border-b border-[var(--line)] py-1 last:border-b-0">
                                      <span className="min-w-0 break-words font-semibold">{p.person.name}</span>
                                      {p.label && <span className="flex-none text-[11.5px] text-[var(--ink-2)]">{p.label}</span>}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              ))}
            </div>

            {rf.open && !rf.editId && <div className="mt-3">{rehForm}</div>}
            {perms.rehearsal && editable && !rf.open && <AddButton variant="dashed" label="Tambah sesi latihan" className="mt-3" onClick={() => openRehearsal()} />}
          </section>
          )}
      </div>
      {summary && <SaveSummary data={summary.data} onConfirm={(alsoPair) => closeSummary({ alsoPair })} onClose={() => closeSummary(null)} />}
      {saved && <SavedDialog onStay={() => setSaved(false)} />}
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2.5">
      <h3 className="text-[13px] font-extrabold uppercase tracking-[0.07em] text-[var(--gold-ink)]">{children}</h3>
    </div>
  );
}

const NEW_POSITION = "__new__";
function AddSeatForm({ ministries, canCreate, onAdd, onCreate, onClose, busy, extra = false }: {
  extra?: boolean; ministries: { id: string; name: string; rehearsalRequiredDefault?: boolean }[]; canCreate: boolean; onAdd: (ministryId: string, count: number) => void;
  onCreate: (name: string, rehearsalRequired: boolean, count: number) => void; onClose: () => void; busy: boolean;
}) {
  const [m, setM] = useState("");
  // teks, bukan angka, supaya kolom bisa dikosongkan lalu diketik ulang ("1" tidak terkunci)
  const [nText, setNText] = useState("1");
  const n = Number(nText);
  const nOk = nText !== "" && n >= 1 && n <= 10;
  const [name, setName] = useState("");
  const [req, setReq] = useState(extra); // tim khusus acara: umumnya berlatih bersama
  const isNew = m === NEW_POSITION;
  return (
    <div className="mt-3 flex flex-col gap-3 rounded-2xl border border-[#D0D3E8] bg-[#FAFAFF] p-3.5">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-44 flex-1 flex-col gap-1.5 text-[13px] font-bold">Posisi
          <select className={inputCls} value={m} onChange={(e) => { const v = e.target.value; setM(v); }}>
            <option value="">Pilih posisi…</option>
            {ministries.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            {canCreate && <option value={NEW_POSITION}>＋ Tambah posisi baru</option>}
          </select>
        </label>
        <label className="flex w-24 flex-col gap-1.5 text-[13px] font-bold">Jumlah<input inputMode="numeric" maxLength={2} aria-invalid={!nOk} className={inputCls} value={nText} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setNText(e.target.value.replace(/\D/g, ""))} /></label>
        <button className={btnPrimary} disabled={!m || !nOk || (isNew && !name.trim()) || busy} onClick={() => (isNew ? onCreate(name, req, n) : onAdd(m, n))}>Tambah</button>
        <button className={btnGhost} onClick={onClose}>Batal</button>
      </div>
      {isNew && (
        <div className="flex flex-wrap items-end gap-3 border-t border-[var(--line)] pt-3">
          <label className="flex min-w-44 flex-1 flex-col gap-1.5 text-[13px] font-bold">Nama posisi baru
            <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </label>
          <label className="flex h-11 items-center gap-2 text-[13px] font-bold"><input type="checkbox" checked={req} onChange={(e) => setReq(e.target.checked)} /> Wajib latihan</label>
          <p className="basis-full text-xs font-medium text-[var(--ink-2)]">{extra ? "Posisi ini hanya untuk tim ini di acara ini; nama bebas, tidak disimpan ke daftar posisi tetap. Siapa pun boleh dipilih." : "Posisi ini disimpan ke tim, jadi bisa dipakai lagi di acara lain."}{!extra && <> Tandai orang yang bisa melayani di sini lewat menu Orang, atau saat memilih orang (centang &ldquo;tampilkan juga orang yang belum tercatat&rdquo;).</>}</p>
        </div>
      )}
    </div>
  );
}

/**
 * Buat tim khusus satu acara (Drama, Solo Performance, Handmime, Dekor, ...): nama dan posisinya diketik bebas.
 * PIC otomatis ada; orangnya dipilih di tab tim. Orang yang sama boleh ada di beberapa tim.
 */
function ExtraTeamForm({ busy, onSave, onClose }: { busy: boolean; onSave: (name: string, positions: { name: string; count: number }[]) => Promise<boolean>; onClose: () => void }) {
  const [name, setName] = useState("");
  const [rows, setRows] = useState<{ name: string; count: string }[]>([{ name: "", count: "1" }]);
  const setRow = (i: number, patch: Partial<{ name: string; count: string }>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const positions = rows.filter((r) => r.name.trim()).map((r) => ({ name: r.name.trim(), count: Math.max(1, Math.min(40, Number(r.count) || 1)) }));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-extrabold">Tim khusus acara ini</p>
        <span className="rounded-full bg-[var(--gold-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[#6F4304]">tidak disimpan ke daftar tim tetap</span>
      </div>
      <label className="flex max-w-sm flex-col gap-1.5 text-[13px] font-bold">Nama tim
        <input className={inputCls} value={name} maxLength={40} placeholder="mis. Drama" autoFocus onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="flex flex-col gap-2">
        <p className="text-[13px] font-bold">Posisi <span className="font-medium text-[var(--ink-2)]">· PIC otomatis ada</span></p>
        {rows.map((r, i) => (
          <div key={i} className="flex items-center gap-2">
            <input className={`${inputCls} min-w-0 flex-1`} value={r.name} maxLength={40} placeholder={i === 0 ? "mis. Penari" : "Nama posisi"} aria-label={`Nama posisi ${i + 1}`} onChange={(e) => setRow(i, { name: e.target.value })} />
            <span className="text-xs font-bold text-[var(--ink-2)]">×</span>
            <input inputMode="numeric" maxLength={2} className={`${inputCls} !w-16 text-center`} value={r.count} aria-label={`Jumlah ${r.name || `posisi ${i + 1}`}`} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setRow(i, { count: e.target.value.replace(/\D/g, "") })} />
            {rows.length > 1 && <IconButton label={`Hapus baris ${i + 1}`} icon="trash" tone="danger" onClick={() => setRows((x) => x.filter((_, j) => j !== i))} />}
          </div>
        ))}
        {rows.length < 12 && <AddButton variant="soft" label="Tambah posisi" className="self-start" onClick={() => setRows((x) => [...x, { name: "", count: "1" }])} />}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button className={btnPrimary} disabled={busy || name.trim().length < 2} onClick={() => void onSave(name.trim(), positions)}>Buat tim</button>
        <button className={btnGhost} onClick={onClose}>Batal</button>
        <span className="text-xs font-medium text-[var(--ink-2)]">Siapa pun boleh dipilih, dan satu orang boleh di beberapa tim. Latihan tim diatur di tab Latihan.</span>
      </div>
    </div>
  );
}

/** Popup setelah perubahan tersimpan: tetap di editor atau kembali ke kalender. */
function SavedDialog({ onStay }: { onStay: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onStay(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onStay]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-[#171a2c]/40 p-4 backdrop-blur-[2px]" onClick={onStay}>
      <div role="dialog" aria-modal="true" aria-labelledby="saved-title" onClick={(e) => e.stopPropagation()}
        className="flex w-full max-w-sm flex-col items-center gap-4 rounded-[22px] border border-[var(--line)] bg-white p-7 text-center shadow-[0_24px_60px_-20px_rgba(30,34,90,0.45)]">
        <span className="grid size-14 place-items-center rounded-full bg-[#E3F4E8] text-[#1B6B34]" aria-hidden="true">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
        </span>
        <div className="flex flex-col gap-1">
          <h2 id="saved-title" className="text-lg font-extrabold">Perubahan tersimpan</h2>
          <p className="text-sm font-medium text-[var(--ink-2)]">Informasi acara berhasil diperbarui.</p>
        </div>
        <div className="flex w-full flex-col gap-2">
          <Link href="/" className={`${btnPrimary} flex items-center justify-center`} autoFocus>Kembali ke kalender</Link>
          <button type="button" className={btnGhost} onClick={onStay}>Tetap di halaman ini</button>
        </div>
      </div>
    </div>
  );
}
