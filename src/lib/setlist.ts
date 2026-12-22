import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "./prisma";
import { ApiError, badRequest, conflict, forbidden, notFound } from "./errors";
import { can, type AuthUser } from "./rbac";
import { canSeeDrafts } from "./calendar";
import { creatorNames } from "./creators";
import { findPairEvent } from "./events";
import { assertNotLocked, isEditable } from "./eventStatusFlow";
import { isPic } from "./seatRules";
import { notifyEventStaff, staffAudienceCounts } from "./eventNotify";
import { afterResponse, notifyUsers, userIdsForPersons } from "./notify";
import { pairTitle } from "./announcement";
import { sayaEventUrl } from "./notifyLinks";
import { isLiturgos, isStaffAudience, type StaffAudience } from "./notifyAudience";
import {
  CATEGORIES, LIMIT, MAX_ARRANGEMENT, MAX_CHORDS_PER_SONG, MAX_SONGS, asCategory, canonMedleyGroups, chordIsMine, driveFileId, hymnCodeFor, isLibrarySong, libraryKey, instrumentOfSeat, nextVersion, normalizeKey, normalizeYoutube, versionParts, versionedTitle,
} from "./setlistRules";

/**
 * Daftar lagu ibadah. Satu daftar per ibadah; Ibadah Minggu 1 dan 2 di hari yang sama berbagi satu daftar (disimpan di acara yang lebih awal).
 * - Menyusun: PIC acara (kursi PIC di tim biasa) dan Penjadwal (izin event.write).
 * - Membaca: pelayan yang punya kursi di acara itu (atau pasangannya), dan Penjadwal. Orang lain tidak melihatnya sama sekali.
 *   Daftar yang masih draf hanya terlihat oleh yang boleh menyusun.
 * - Tautan Google Drive chord hanya terlihat oleh Penjadwal. Pelayan membuka PDF-nya lewat server ini, tanpa melihat tautannya.
 */

const chordBody = z.object({
  id: z.string().uuid().optional(),
  instrument: z.string().trim().min(1, "Pilih instrumen chord").max(LIMIT.instrument),
  url: z.string().trim().max(600).optional(), // kosong pada chord lama = tautan tidak diubah
  /** Pakai chord dari perpustakaan (id chord di perpustakaan); tautannya tidak pernah dikirim ke klien. */
  libraryChordId: z.string().uuid().optional(),
});
const songBody = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(1, "Judul lagu wajib diisi").max(LIMIT.title),
  artist: z.string().trim().max(LIMIT.artist).default(""),
  youtubeUrl: z.string().trim().max(LIMIT.url).default(""),
  arrangement: z.array(z.string().trim().min(1).max(LIMIT.step)).max(MAX_ARRANGEMENT).default([]),
  medley: z.boolean().default(false),
  /** Lagu bernomor sama dalam satu daftar satu medley; kosong = tidak berpasangan. */
  medleyGroup: z.number().int().min(1).max(MAX_SONGS).nullable().default(null),
  note: z.string().trim().max(LIMIT.note).default(""),
  /** Nada dasar, opsional. */
  songKey: z.string().trim().max(8).default(""),
  /** HYMN atau NON_HYMN. */
  category: z.enum(CATEGORIES).default("NON_HYMN"),
  /** Kode hymn (mis. "KPPK 326"), opsional; dibuang bila kategorinya bukan Hymn. */
  hymnCode: z.string().trim().max(LIMIT.hymnCode).default(""),
  /** Lagu di perpustakaan yang sama; tidak dikirim = tetap seperti sebelumnya. */
  libraryId: z.string().uuid().nullable().optional(),
  /** Hanya untuk usulan Liturgos/WL: lagu ini versi arrangement baru dari lagu perpustakaan ini (judulnya otomatis jadi "Judul v.02", dst.). */
  versionOf: z.string().uuid().nullable().optional(),
  chords: z.array(chordBody).max(MAX_CHORDS_PER_SONG).default([]),
});
export const setlistBody = z.object({
  /** `version` dari daftar yang dibuka; null bila daftarnya belum ada. Bila sudah berubah oleh orang lain, penyimpanan ditolak. */
  baseVersion: z.string().nullable(),
  songs: z.array(songBody).max(MAX_SONGS),
});
export type SetlistBody = z.infer<typeof setlistBody>;

export const audienceChoice = z.custom<StaffAudience | "NONE">((v) => typeof v === "string" && (v === "NONE" || isStaffAudience(v)), "Pilihan penerima tidak dikenal.");
export const shareBody = z.object({ audience: audienceChoice });

type Chord = { id: string; instrument: string; driveFileId: string };
type Song = { id: string; position: number; title: string; artist: string | null; youtubeUrl: string | null; arrangement: string[]; medley: boolean; medleyGroup: number | null; note: string | null; chords: Chord[] };

async function ctxOf(tenantId: string, eventId: string) {
  const event = await prisma.event.findFirst({ where: { id: eventId, tenantId, deletedAt: null, kind: "IBADAH" }, select: { id: true, title: true, status: true, startsAt: true, endsAt: true, templateId: true } });
  if (!event) throw notFound("Acara");
  const pair = await findPairEvent(tenantId, event);
  const events = [event, ...(pair ? [{ id: pair.id, title: pair.title, status: pair.status, startsAt: pair.startsAt, endsAt: pair.endsAt }] : [])].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime() || a.id.localeCompare(b.id));
  const ids = events.map((e) => e.id);
  const found = await prisma.eventSetlist.findMany({
    where: { tenantId, eventId: { in: ids } },
    include: { songs: { orderBy: { position: "asc" }, include: { chords: { orderBy: { createdAt: "asc" }, select: { id: true, instrument: true, driveFileId: true } } } } },
  });
  // yang sudah punya daftar dipakai; bila keduanya punya, yang lebih awal
  const setlist = events.map((e) => found.find((f) => f.eventId === e.id)).find((f) => !!f) ?? null;
  const proposal = await prisma.setlistProposal.findFirst({ where: { tenantId, eventId: { in: ids } } });
  return { event, events, ids, canonicalId: setlist?.eventId ?? proposal?.eventId ?? events[0]!.id, setlist, proposal };
}
type Ctx = Awaited<ReturnType<typeof ctxOf>>;

async function accessOf(u: AuthUser, ctx: Ctx) {
  const penjadwal = can(u, "event.write");
  const allSeats = u.personId
    ? await prisma.eventAssignment.findMany({ where: { tenantId: u.tenantId, eventId: { in: ctx.ids }, personId: u.personId }, select: { eventId: true, ministry: { select: { name: true, teamType: { select: { eventId: true } } } } } })
    : [];
  // Ibadah Minggu 1 dan 2 berbagi satu daftar, jadi daftar dibuka lewat salah satunya. Yang dihitung adalah tugas di ibadah yang
  // sudah terbit (atau semua, bila ia boleh melihat draf): ibadah pasangan yang masih draf tidak boleh menutup akses pelayan
  // dari ibadah yang sudah terbit.
  const statusOf = new Map(ctx.events.map((e) => [e.id, e.status]));
  const seats = allSeats.filter((s) => canSeeDrafts(u) || statusOf.get(s.eventId) !== "DRAFT");
  const picSeat = seats.some((s) => isPic(s.ministry.name) && !s.ministry.teamType.eventId); // PIC di tim biasa, bukan tim khusus acara
  const draftBlocked = !canSeeDrafts(u) && seats.length === 0 && ctx.events.every((e) => e.status === "DRAFT");
  // Liturgos/WL yang ditugaskan di acara ini mengusulkan lagu dan menunggu persetujuan Penjadwal; PIC yang juga Liturgos/WL mengikuti alur usulan
  const liturgosSeat = seats.some((s) => isLiturgos(s.ministry.name) && !s.ministry.teamType.eventId);
  const canPropose = !draftBlocked && !penjadwal && liturgosSeat;
  const canWrite = !draftBlocked && (penjadwal || (picSeat && !liturgosSeat));
  const canRead = !draftBlocked && (penjadwal || seats.length > 0);
  const instruments = [...new Set(seats.map((s) => instrumentOfSeat(s.ministry.name)).filter((x): x is string => !!x))];
  return { penjadwal, canWrite, canPropose, canRead, instruments };
}

const driveLink = (id: string) => `https://drive.google.com/file/d/${id}/view`;

export type ProposalInfo = {
  status: "DRAFT" | "SUBMITTED" | "RETURNED"; songs: number; reviewNote: string | null;
  editedAt: string; editedBy: string | null; submittedAt: string | null; submittedBy: string | null; reviewedAt: string | null; reviewedBy: string | null;
};

export type SetlistView = {
  /** Acara tempat daftar disimpan; dipakai untuk semua pemanggilan berikutnya. */
  eventId: string;
  exists: boolean;
  status: "DRAFT" | "SHARED";
  canWrite: boolean;
  /** Liturgos/WL acara ini: menyusun usulan yang harus disetujui Penjadwal sebelum terbit. */
  canPropose: boolean;
  /** LIVE = daftar yang terbit; PROPOSAL = isi di bawah adalah usulan (milik Liturgos/WL, atau yang sedang ditinjau Penjadwal). */
  mode: "LIVE" | "PROPOSAL";
  /** Ada usulan (terlihat oleh Penjadwal dan Liturgos/WL acara ini). */
  proposal: ProposalInfo | null;
  /** Penjadwal: melihat dan mengubah tautan Google Drive. */
  canSeeLinks: boolean;
  /** Ibadah yang memakai daftar ini (Ibadah Minggu 1 dan 2 berbagi satu daftar). */
  services: { id: string; title: string; startsAt: string }[];
  songs: {
    id: string; position: number; title: string; artist: string; youtubeUrl: string; arrangement: string[]; medley: boolean; medleyGroup: number | null; note: string; songKey: string; category: "HYMN" | "NON_HYMN"; hymnCode: string;
    /** Id lagu di perpustakaan (hanya untuk yang boleh menyusun). */
    libraryId: string | null;
    /** PROPOSED = lagu ini baru diusulkan dan belum resmi masuk perpustakaan (menunggu Penjadwal). */
    libStatus: "PROPOSED" | null;
    chords: { id: string; instrument: string; mine: boolean; url?: string }[];
  }[];
  version: string | null;
  createdBy: string | null; createdAt: string | null;
  editedBy: string | null; editedAt: string | null;
  sharedBy: string | null; sharedAt: string | null;
  notifiedBy: string | null; notifiedAt: string | null;
  /** Daftar berubah sesudah pelayan terakhir diberi notifikasi (atau belum pernah). Hanya untuk yang boleh menyusun. */
  unnotified: boolean;
};

/** Usulan yang tersimpan sebagai JSON → lagu bertipe. */
const storedSongs = (j: unknown): (StoredSong & { id: string; chords: (StoredChord & { id: string })[] })[] => (Array.isArray(j) ? (j as (StoredSong & { id: string; chords: (StoredChord & { id: string })[] })[]) : []);

async function viewOf(u: AuthUser, ctx: Ctx, acc: Awaited<ReturnType<typeof accessOf>>, want?: { proposal?: boolean }): Promise<SetlistView | null> {
  if (!acc.canRead) return null;
  const live = ctx.setlist;
  const prop = ctx.proposal;
  const proposalMode = !!want?.proposal && (acc.canPropose || (acc.penjadwal && !!prop));
  if (!live && !acc.canWrite && !acc.canPropose) return null;
  if (!proposalMode && live && live.status !== "SHARED" && !acc.canWrite && !acc.canPropose) return null; // draf: belum untuk pelayan
  const showLive = !!live && (live.status === "SHARED" || acc.canWrite);
  const seeProposal = !!prop && (acc.penjadwal || acc.canPropose);
  const names = await creatorNames([
    ...(live ? [live.createdById, live.editedById, live.sharedById, live.notifiedById] : []),
    ...(prop ? [prop.createdById, prop.editedById, prop.submittedById, prop.reviewedById] : []),
  ]);
  const nm = (id: string | null | undefined) => (id && names.get(id)) || null;
  const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;
  const wantedLib = [...new Set([...(ctx.proposal ? storedSongs(ctx.proposal.songs) : []), ...(ctx.setlist?.songs ?? [])].flatMap((x) => (x.libraryId ? [x.libraryId] : [])))];
  const proposedLib = new Set((acc.canWrite || acc.canPropose) && wantedLib.length ? (await prisma.librarySong.findMany({ where: { tenantId: u.tenantId, id: { in: wantedLib }, status: "PROPOSED" }, select: { id: true } })).map((x) => x.id) : []);
  const toView = (x: { id: string; title: string; artist: string | null; youtubeUrl: string | null; arrangement: string[]; medley: boolean; medleyGroup: number | null; note: string | null; songKey: string | null; category: string; hymnCode: string | null; libraryId: string | null; chords: { id: string; instrument: string; driveFileId: string }[] }, i: number, editor: boolean) => ({
    id: x.id, position: i + 1, title: x.title, artist: x.artist ?? "", youtubeUrl: x.youtubeUrl ?? "", arrangement: x.arrangement, medley: x.medley, medleyGroup: x.medley ? x.medleyGroup : null, note: x.note ?? "", songKey: x.songKey ?? "",
    category: asCategory(x.category), hymnCode: x.hymnCode ?? "", libraryId: editor ? x.libraryId : null, libStatus: editor && x.libraryId && proposedLib.has(x.libraryId) ? "PROPOSED" as const : null,
    chords: x.chords.map((c) => ({ id: c.id, instrument: c.instrument, mine: chordIsMine(c.instrument, acc.instruments), ...(acc.penjadwal ? { url: driveLink(c.driveFileId) } : {}) })),
  });
  const proposalInfo: ProposalInfo | null = prop && seeProposal ? {
    status: prop.status === "SUBMITTED" ? "SUBMITTED" : prop.status === "RETURNED" ? "RETURNED" : "DRAFT", songs: storedSongs(prop.songs).length, reviewNote: prop.reviewNote,
    editedAt: prop.editedAt.toISOString(), editedBy: nm(prop.editedById), submittedAt: iso(prop.submittedAt), submittedBy: nm(prop.submittedById), reviewedAt: iso(prop.reviewedAt), reviewedBy: nm(prop.reviewedById),
  } : null;

  if (proposalMode) {
    // isi usulan; belum ada usulan = mulai dari daftar yang sudah terbit (bila ada)
    const songs = prop ? storedSongs(prop.songs).map((x, i) => toView({ ...x, artist: x.artist, chords: x.chords }, i, true))
      : live && live.status === "SHARED" ? live.songs.map((x, i) => toView(x, i, true)) : [];
    return {
      eventId: ctx.canonicalId, exists: !!prop, status: live?.status === "SHARED" ? "SHARED" : "DRAFT",
      canWrite: acc.canWrite, canPropose: acc.canPropose, mode: "PROPOSAL", proposal: proposalInfo, canSeeLinks: acc.penjadwal,
      services: ctx.events.map((e) => ({ id: e.id, title: e.title, startsAt: e.startsAt.toISOString() })),
      songs,
      version: iso(prop ? prop.editedAt : live?.editedAt),
      createdBy: nm(prop?.createdById), createdAt: iso(prop?.createdAt), editedBy: nm(prop?.editedById), editedAt: iso(prop?.editedAt),
      sharedBy: nm(live?.sharedById), sharedAt: iso(live?.sharedAt), notifiedBy: null, notifiedAt: null, unnotified: false,
    };
  }
  return {
    eventId: ctx.canonicalId, exists: !!live, status: live?.status === "SHARED" ? "SHARED" : "DRAFT",
    canWrite: acc.canWrite, canPropose: acc.canPropose, mode: "LIVE", proposal: proposalInfo, canSeeLinks: acc.penjadwal,
    services: ctx.events.map((e) => ({ id: e.id, title: e.title, startsAt: e.startsAt.toISOString() })),
    songs: showLive ? live!.songs.map((x, i) => toView(x, i, acc.canWrite)) : [],
    version: iso(live?.editedAt),
    createdBy: nm(live?.createdById), createdAt: iso(live?.createdAt), editedBy: nm(live?.editedById), editedAt: iso(live?.editedAt),
    sharedBy: nm(live?.sharedById), sharedAt: iso(live?.sharedAt), notifiedBy: nm(live?.notifiedById), notifiedAt: iso(live?.notifiedAt),
    unnotified: !!live && acc.canWrite && live.songs.length > 0 && (!live.notifiedAt || live.editedAt.getTime() > live.notifiedAt.getTime()),
  };
}

/** Daftar lagu untuk orang ini, atau null bila ia tidak berhak melihatnya (dan untuk penyusun: daftar kosong yang siap diisi). `proposal` = buka usulan (Liturgos/WL, atau Penjadwal yang meninjau). */
export async function getSetlist(u: AuthUser, eventId: string, want?: { proposal?: boolean }): Promise<SetlistView | null> {
  const ctx = await ctxOf(u.tenantId, eventId);
  return viewOf(u, ctx, await accessOf(u, ctx), want);
}

const normSig = (songs: { title: string; artist: string; youtubeUrl: string; arrangement: string[]; medley: boolean; medleyGroup: number | null; note: string; songKey: string; category: string; hymnCode: string; libraryId: string | null; chords: { instrument: string; driveFileId: string }[] }[]) =>
  JSON.stringify(songs.map((s) => [s.title, s.artist, s.youtubeUrl, s.arrangement, s.medley, s.medleyGroup, s.note, s.songKey, s.category, s.hymnCode, s.libraryId, s.chords.map((c) => [c.instrument, c.driveFileId])]));

/** Penyusun yang berhak mengubah daftar lagu acara ini (PIC acara atau Penjadwal), lengkap dengan lagu dan chord yang tersimpan. Dipakai perpustakaan lagu. */
export async function writableSetlist(u: AuthUser, eventId: string) {
  const ctx = await ctxOf(u.tenantId, eventId);
  if (!isEditable(ctx.event.status)) throw conflict("Acara yang sudah dibatalkan tidak bisa diubah.");
  const acc = await accessOf(u, ctx);
  if (!acc.canWrite) throw forbidden("Daftar lagu hanya bisa diatur oleh PIC acara atau Penjadwal.");
  return { ctx, acc, setlist: ctx.setlist };
}

type StoredChord = { id?: string; instrument: string; driveFileId: string };
export type StoredSong = {
  id?: string; title: string; artist: string; youtubeUrl: string; arrangement: string[]; medley: boolean; medleyGroup: number | null; note: string; songKey: string;
  category: "HYMN" | "NON_HYMN"; hymnCode: string; libraryId: string | null; chords: StoredChord[];
};
type CurSong = { id: string; libraryId: string | null; chords: { id: string; driveFileId: string }[] };

/** Rapikan dan periksa isian lagu dari klien: tautan YouTube dan Drive, nada dasar, kategori, kode hymn, medley, dan tautan ke perpustakaan. `cur` = lagu tersimpan (daftar terbit atau usulan) untuk mempertahankan chord lama. */
async function normalizeSongs(u: AuthUser, raw: SetlistBody, cur: CurSong[], proposalOwner?: string): Promise<StoredSong[]> {
  const curSongs = new Map(cur.map((s) => [s.id, s]));
  const wantedChords = raw.songs.flatMap((s) => s.chords.flatMap((c) => (c.libraryChordId ? [c.libraryChordId] : [])));
  const libChords = new Map((wantedChords.length ? await prisma.libraryChord.findMany({ where: { tenantId: u.tenantId, id: { in: wantedChords } }, select: { id: true, driveFileId: true } }) : []).map((c) => [c.id, c.driveFileId]));
  const wantedSongs = [...new Set(raw.songs.flatMap((s) => (s.libraryId ? [s.libraryId] : [])))];
  // Hanya lagu resmi yang bisa ditautkan; lagu usulan hanya oleh usulan yang membawanya (Liturgos/WL dan Penjadwal yang meninjaunya).
  const libSongs = new Set((wantedSongs.length ? await prisma.librarySong.findMany({
    where: { tenantId: u.tenantId, id: { in: wantedSongs }, OR: [{ status: "APPROVED" }, ...(proposalOwner ? [{ status: "PROPOSED", proposalEventId: proposalOwner }] : [])] }, select: { id: true },
  }) : []).map((x) => x.id));
  const groups = canonMedleyGroups(raw.songs);
  // Judul yang persis sama dengan lagu di perpustakaan otomatis ditautkan, supaya riwayat pemakaiannya tidak hilang saat daftar ditempel ulang atau dibuat ulang.
  const keys = [...new Set(raw.songs.flatMap((s, i) => (!s.libraryId && isLibrarySong({ medley: s.medley, medleyGroup: groups[i] }) ? [libraryKey(s.title)] : [])).filter(Boolean))];
  const byKey = new Map((keys.length ? await prisma.librarySong.findMany({ where: { tenantId: u.tenantId, status: "APPROVED", titleKey: { in: keys } }, select: { id: true, titleKey: true } }) : []).map((x) => [x.titleKey, x.id]));
  // Judul tanpa akhiran versi yang keluarganya sudah punya versi (asli diganti nama jadi "Judul v.01") tertaut ke versi aslinya.
  const lonely = keys.filter((k) => !byKey.has(k));
  if (lonely.length) {
    const fam = await prisma.librarySong.findMany({ where: { tenantId: u.tenantId, status: "APPROVED", OR: lonely.map((k) => ({ titleKey: { startsWith: k } })) }, select: { id: true, title: true } });
    for (const k of lonely) {
      const hit = fam.map((f) => ({ id: f.id, v: versionParts(f.title) })).filter((f) => f.v.n !== null && libraryKey(f.v.base) === k).sort((a, b) => a.v.n! - b.v.n!)[0];
      if (hit) byKey.set(k, hit.id);
    }
  }
  return raw.songs.map((s, i) => {
    const old = s.id ? curSongs.get(s.id) : undefined;
    const yt = s.youtubeUrl ? normalizeYoutube(s.youtubeUrl) : "";
    if (s.youtubeUrl && !yt) throw badRequest(`Tautan YouTube lagu ${i + 1} tidak dikenali. Tempel tautan dari YouTube.`);
    const oldChords = new Map((old?.chords ?? []).map((c) => [c.id, c]));
    const chords = s.chords.map((c) => {
      const prev = c.id ? oldChords.get(c.id) : undefined;
      let fileId = prev?.driveFileId ?? (c.libraryChordId ? libChords.get(c.libraryChordId) ?? null : null);
      if (c.url) {
        fileId = driveFileId(c.url);
        if (!fileId) throw badRequest(`Tautan chord ${c.instrument} pada lagu ${i + 1} bukan tautan berkas Google Drive. Buka berkasnya di Drive, pilih Bagikan, lalu salin tautannya.`);
      }
      if (!fileId) throw badRequest(`Tempel tautan Google Drive untuk chord ${c.instrument} pada lagu ${i + 1}.`);
      return { id: prev?.id, instrument: c.instrument, driveFileId: fileId };
    });
    const songKey = s.songKey ? normalizeKey(s.songKey) : "";
    if (songKey === null) throw badRequest(`Nada dasar lagu ${i + 1} tidak dikenali. Pilih dari daftar, mis. G atau Am.`);
    const wantLib = s.libraryId === undefined ? old?.libraryId ?? null : s.libraryId;
    return { id: old?.id, title: s.title, artist: s.artist, youtubeUrl: yt ?? "", arrangement: s.arrangement, medley: s.medley, medleyGroup: groups[i]!, note: s.note, songKey, category: s.category, hymnCode: hymnCodeFor(s.category, s.hymnCode), libraryId: wantLib && libSongs.has(wantLib) ? wantLib : isLibrarySong({ medley: s.medley, medleyGroup: groups[i] }) ? byKey.get(libraryKey(s.title)) ?? null : null, chords };
  });;
}

/** Simpan seluruh daftar (lagu baru, ubah, urutan, hapus). Tidak ada perubahan = tidak mengubah apa pun, jadi "diubah oleh" tetap jujur. */
export async function saveSetlist(u: AuthUser, eventId: string, raw: SetlistBody, opts?: { proposal?: boolean }): Promise<{ view: SetlistView | null; changed: { songs: number; chords: number } | null }> {
  const ctx = await ctxOf(u.tenantId, eventId);
  if (!isEditable(ctx.event.status)) throw conflict("Acara yang sudah dibatalkan tidak bisa diubah.");
  assertNotLocked(ctx.event.startsAt);
  const acc = await accessOf(u, ctx);
  if (acc.canPropose || (acc.penjadwal && opts?.proposal)) return saveProposal(u, eventId, ctx, acc, raw);
  if (!acc.canWrite) throw forbidden("Daftar lagu hanya bisa diatur oleh PIC acara, Liturgos/WL, atau Penjadwal.");
  const cur = ctx.setlist;
  if (cur && raw.baseVersion !== cur.editedAt.toISOString()) {
    const who = (await creatorNames([cur.editedById])).get(cur.editedById ?? "");
    throw conflict(`Daftar lagu baru saja diubah${who ? ` oleh ${who}` : ""}. Muat ulang untuk melihat perubahannya, lalu ulangi perubahan Anda.`);
  }
  if (!cur && raw.baseVersion) throw conflict("Daftar lagu ini sudah berubah. Muat ulang dulu.");

  const songs = await normalizeSongs(u, raw, cur?.songs ?? []);

  const curGroups = canonMedleyGroups(cur?.songs ?? []);
  const before = normSig((cur?.songs ?? []).map((s, i) => ({ title: s.title, artist: s.artist ?? "", youtubeUrl: s.youtubeUrl ?? "", arrangement: s.arrangement, medley: s.medley, medleyGroup: curGroups[i]!, note: s.note ?? "", songKey: s.songKey ?? "", category: s.category, hymnCode: hymnCodeFor(s.category, s.hymnCode), libraryId: s.libraryId, chords: s.chords })));
  const same = before === normSig(songs) && !!cur;
  if (same || (!cur && songs.length === 0)) return { view: await getSetlist(u, eventId), changed: null };

  const now = new Date();
  let setlistId = cur?.id;
  if (!cur) {
    try {
      setlistId = (await prisma.eventSetlist.create({ data: { tenantId: u.tenantId, eventId: ctx.canonicalId, createdById: u.userId, editedById: u.userId, editedAt: now } })).id;
    } catch (e) {
      if ((e as { code?: string }).code === "P2002") throw conflict("Daftar lagu baru saja dibuat orang lain. Muat ulang dulu.");
      throw e;
    }
  }
  const sid = setlistId!;
  await prisma.eventSong.deleteMany({ where: { setlistId: sid, id: { notIn: songs.flatMap((s) => (s.id ? [s.id] : [])) } } });
  for (let i = 0; i < songs.length; i += 5) {
    await Promise.all(songs.slice(i, i + 5).map(async (s, j) => {
      const data = { position: i + j + 1, title: s.title, artist: s.artist || null, youtubeUrl: s.youtubeUrl || null, arrangement: s.arrangement, medley: s.medley, medleyGroup: s.medleyGroup, note: s.note || null, songKey: s.songKey || null, category: s.category, hymnCode: s.hymnCode || null, libraryId: s.libraryId };
      const songId = s.id ? (await prisma.eventSong.update({ where: { id: s.id }, data }), s.id) : (await prisma.eventSong.create({ data: { ...data, tenantId: u.tenantId, setlistId: sid } })).id;
      await prisma.eventSongChord.deleteMany({ where: { songId, id: { notIn: s.chords.flatMap((c) => (c.id ? [c.id] : [])) } } });
      for (const c of s.chords) {
        if (c.id) await prisma.eventSongChord.update({ where: { id: c.id }, data: { instrument: c.instrument, driveFileId: c.driveFileId } });
        else await prisma.eventSongChord.create({ data: { tenantId: u.tenantId, songId, instrument: c.instrument, driveFileId: c.driveFileId, createdById: u.userId } });
      }
    }));
  }
  await prisma.eventSetlist.update({ where: { id: sid }, data: { editedById: u.userId, editedAt: now } });
  return { view: await getSetlist(u, eventId), changed: { songs: songs.length, chords: songs.reduce((n, s) => n + s.chords.length, 0) } };
}

// ---------------------------------------------------------------------------------------------------------------------
// Usulan lagu dari Liturgos/WL: disusun, diajukan, lalu disetujui (terbit) atau dikembalikan oleh Penjadwal

const sameSongs = (a: StoredSong[], b: StoredSong[]) => normSig(a.map((s) => ({ ...s, chords: s.chords }))) === normSig(b.map((s) => ({ ...s, chords: s.chords })));
const withIds = (songs: StoredSong[]): (StoredSong & { id: string; chords: (StoredChord & { id: string })[] })[] =>
  songs.map((s) => ({ ...s, id: s.id ?? randomUUID(), chords: s.chords.map((c) => ({ ...c, id: c.id ?? randomUUID() })) }));

/**
 * Lagu baru dan versi arrangement baru dalam usulan masuk perpustakaan dengan status PROPOSED (lencana "Usulan") sampai Penjadwal menyetujui usulannya.
 * - Lagu yang judulnya belum ada di perpustakaan: jadi lagu usulan dengan judulnya.
 * - Lagu dengan `versionOf`: jadi lagu usulan "Judul v.NN" (nomor berikutnya otomatis, tanpa bentrok dengan versi resmi maupun usulan lain).
 * - Lagu usulan milik usulan ini ikut diperbarui tiap disimpan; yang tidak dipakai lagi dihapus.
 * Mengubah `songs` di tempat (judul dan libraryId lagu usulan).
 */
async function materializeProposed(u: AuthUser, owner: string, rawSongs: SetlistBody["songs"], songs: StoredSong[], baseline: { id?: string; title: string }[]) {
  const tenantId = u.tenantId;
  const linked = [...new Set(songs.flatMap((s) => (s.libraryId ? [s.libraryId] : [])))];
  const rows = linked.length ? await prisma.librarySong.findMany({ where: { tenantId, id: { in: linked }, status: "PROPOSED", proposalEventId: owner }, select: { id: true, title: true, titleKey: true } }) : [];
  const own = new Map(rows.map((r) => [r.id, r]));
  // yang tidak dipakai lagi dibuang dulu, supaya judulnya bisa dipakai ulang di simpanan yang sama
  await prisma.librarySong.deleteMany({ where: { tenantId, status: "PROPOSED", proposalEventId: owner, id: { notIn: [...own.keys()] } } });
  const baseBy = new Map(baseline.flatMap((b) => (b.id ? [[b.id, b] as const] : [])));
  let titles: string[] | null = null;
  const dataOf = (s: StoredSong) => ({ artist: s.artist || null, youtubeUrl: s.youtubeUrl || null, defaultKey: s.songKey || null, category: s.category, hymnCode: hymnCodeFor(s.category, s.hymnCode) || null, arrangement: s.arrangement, editedById: u.userId, editedAt: new Date() });
  const create = async (title: string, s: StoredSong) => {
    try {
      return (await prisma.librarySong.create({ data: { tenantId, title, titleKey: libraryKey(title), ...dataOf(s), status: "PROPOSED", proposalEventId: owner, proposedById: u.userId, proposedAt: new Date(), createdById: u.userId }, select: { id: true } })).id;
    } catch (e) {
      if ((e as { code?: string }).code === "P2002") throw conflict(`Lagu "${title}" sudah ada atau sedang diusulkan di acara lain. Pakai judul lain, atau tunggu Penjadwal memprosesnya.`);
      throw e;
    }
  };
  for (const [i, s] of songs.entries()) {
    const r = rawSongs[i]!;
    const mine = s.libraryId ? own.get(s.libraryId) : undefined;
    if (mine) {
      const isVersion = versionParts(mine.title).n !== null;
      const title = isVersion ? mine.title : s.title;
      if (!isVersion && libraryKey(title) !== mine.titleKey) {
        const clash = await prisma.librarySong.findFirst({ where: { tenantId, titleKey: libraryKey(title), id: { not: mine.id } }, select: { id: true } });
        if (clash) throw conflict(`Lagu "${title}" sudah ada di perpustakaan atau sedang diusulkan. Ambil dari perpustakaan, atau pakai "Usul arrangement baru".`);
      }
      await prisma.librarySong.update({ where: { id: mine.id }, data: { title, titleKey: libraryKey(title), ...dataOf(s) } });
      s.title = title;
      continue;
    }
    if (r.versionOf && s.libraryId === r.versionOf) {
      const base = await prisma.librarySong.findFirst({ where: { id: r.versionOf, tenantId, status: "APPROVED" }, select: { title: true } });
      if (!base) throw badRequest(`Lagu ${i + 1} tidak ada di perpustakaan, jadi versi barunya tidak bisa diusulkan.`);
      titles ??= (await prisma.librarySong.findMany({ where: { tenantId }, select: { title: true } })).map((x) => x.title);
      const root = versionParts(base.title).base.slice(0, LIMIT.title - 6).trim();
      const title = versionedTitle(root, nextVersion(root, titles));
      s.libraryId = await create(title, s);
      s.title = title;
      titles.push(title);
      continue;
    }
    const was = s.id ? baseBy.get(s.id) : undefined;
    if (!s.libraryId && isLibrarySong(s) && (!was || libraryKey(was.title) !== libraryKey(s.title))) {
      s.libraryId = await create(s.title, s);
      titles?.push(s.title);
    }
  }
}

/** Simpan usulan: Liturgos/WL menyusunnya (terkunci selama menunggu persetujuan), Penjadwal boleh mengubahnya saat meninjau. */
async function saveProposal(u: AuthUser, eventId: string, ctx: Ctx, acc: Awaited<ReturnType<typeof accessOf>>, raw: SetlistBody): Promise<{ view: SetlistView | null; changed: { songs: number; chords: number } | null }> {
  const prop = ctx.proposal;
  const live = ctx.setlist;
  if (!acc.penjadwal && prop?.status === "SUBMITTED") throw conflict("Usulan sedang menunggu persetujuan Penjadwal. Tarik kembali dulu bila ingin mengubahnya.");
  if (acc.penjadwal && !prop) throw conflict("Belum ada usulan untuk acara ini.");
  const expected = prop ? prop.editedAt.toISOString() : live?.editedAt.toISOString() ?? null;
  if (raw.baseVersion !== expected) {
    const who = prop ? (await creatorNames([prop.editedById])).get(prop.editedById ?? "") : null;
    throw conflict(`${prop ? "Usulan" : "Daftar lagu"} baru saja diubah${who ? ` oleh ${who}` : ""}. Muat ulang untuk melihat perubahannya, lalu ulangi perubahan Anda.`);
  }
  const baseline = prop ? storedSongs(prop.songs) : live && live.status === "SHARED" ? live.songs : [];
  const cur: CurSong[] = baseline.map((s) => ({ id: s.id, libraryId: s.libraryId ?? null, chords: s.chords.map((c) => ({ id: c.id!, driveFileId: c.driveFileId })) }));
  const songs = withIds(await normalizeSongs(u, raw, cur, ctx.canonicalId));
  await materializeProposed(u, ctx.canonicalId, raw.songs, songs, baseline);
  const before = baseline.map((s, i, all) => ({ ...s, artist: s.artist ?? "", youtubeUrl: s.youtubeUrl ?? "", note: s.note ?? "", songKey: s.songKey ?? "", hymnCode: s.hymnCode ?? "", medleyGroup: canonMedleyGroups(all)[i]!, category: asCategory(s.category), libraryId: s.libraryId ?? null })) as StoredSong[];
  if ((prop || baseline.length > 0 ? sameSongs(before, songs) : songs.length === 0)) return { view: await getSetlist(u, eventId, { proposal: true }), changed: null };

  const now = new Date();
  if (!prop) {
    try {
      await prisma.setlistProposal.create({ data: { tenantId: u.tenantId, eventId: ctx.canonicalId, status: "DRAFT", songs, createdById: u.userId, editedById: u.userId, editedAt: now } });
    } catch (e) {
      if ((e as { code?: string }).code === "P2002") throw conflict("Usulan baru saja dibuat orang lain. Muat ulang dulu.");
      throw e;
    }
  } else {
    await prisma.setlistProposal.update({ where: { id: prop.id }, data: { songs, editedById: u.userId, editedAt: now } });
  }
  return { view: await getSetlist(u, eventId, { proposal: true }), changed: { songs: songs.length, chords: songs.reduce((n, s) => n + s.chords.length, 0) } };
}

/** Penjadwal (semua yang punya izin event.write dan tanpa batas tim). */
async function schedulerIds(tenantId: string): Promise<string[]> {
  const { schedulerUserIds } = await import("./notifyJobs");
  return schedulerUserIds(tenantId);
}

/** Akun Liturgos/WL yang bertugas di acara ini (dan pasangannya). */
async function liturgosUserIds(tenantId: string, ids: string[]): Promise<string[]> {
  const seats = await prisma.eventAssignment.findMany({ where: { tenantId, eventId: { in: ids }, personId: { not: null } }, select: { personId: true, ministry: { select: { name: true } } } });
  const persons = [...new Set(seats.filter((s) => isLiturgos(s.ministry.name)).map((s) => s.personId!))];
  return [...(await userIdsForPersons(tenantId, persons)).values()];
}

const whenOf = (ctx: Ctx) => `${pairTitle(ctx.events.map((e) => e.title))} · ${ctx.events[0]!.startsAt.toLocaleDateString("id-ID", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Jakarta" })}`;

async function proposerCtx(u: AuthUser, eventId: string, who: "PROPOSER" | "PENJADWAL") {
  const ctx = await ctxOf(u.tenantId, eventId);
  if (!isEditable(ctx.event.status)) throw conflict("Acara yang sudah dibatalkan tidak bisa diubah.");
  assertNotLocked(ctx.event.startsAt);
  const acc = await accessOf(u, ctx);
  if (who === "PROPOSER" ? !acc.canPropose : !acc.penjadwal) throw forbidden(who === "PROPOSER" ? "Hanya Liturgos/WL acara ini yang bisa mengajukan lagu." : "Hanya Penjadwal yang bisa meninjau usulan lagu.");
  const prop = ctx.proposal;
  if (!prop) throw conflict("Belum ada usulan lagu untuk acara ini.");
  return { ctx, acc, prop };
}

/** Liturgos/WL mengajukan usulannya ke Penjadwal. */
export async function submitProposal(u: AuthUser, eventId: string) {
  const { ctx, prop } = await proposerCtx(u, eventId, "PROPOSER");
  if (prop.status === "SUBMITTED") throw conflict("Usulan ini sudah diajukan.");
  const n = storedSongs(prop.songs).length;
  if (n === 0) throw conflict("Isi daftar lagu dulu sebelum diajukan.");
  await prisma.setlistProposal.update({ where: { id: prop.id }, data: { status: "SUBMITTED", submittedAt: new Date(), submittedById: u.userId, reviewNote: null } });
  const who = (await creatorNames([u.userId])).get(u.userId) ?? "Liturgos/WL";
  const key = `usulan:${ctx.canonicalId}:${Date.now()}`;
  afterResponse(async () => {
    await notifyUsers(u.tenantId, (await schedulerIds(u.tenantId)).filter((id) => id !== u.userId), {
      kind: "LAGU_DIAJUKAN", dedupeKey: key, title: `Usulan lagu menunggu: ${whenOf(ctx)}`,
      body: `${who} mengajukan ${n} lagu. Ketuk untuk meninjau, mengubah, lalu menyetujui atau mengembalikan.`, url: `/jadwal/${ctx.canonicalId}`,
    });
  });
  return { songs: n };
}

/** Liturgos/WL menarik usulan yang sudah diajukan supaya bisa diubah lagi. */
export async function withdrawProposal(u: AuthUser, eventId: string) {
  const { prop } = await proposerCtx(u, eventId, "PROPOSER");
  if (prop.status !== "SUBMITTED") throw conflict("Usulan ini belum diajukan.");
  await prisma.setlistProposal.update({ where: { id: prop.id }, data: { status: "DRAFT", submittedAt: null, submittedById: null } });
}

/** Penjadwal mengembalikan usulan ke Liturgos/WL dengan catatan. */
export async function returnProposal(u: AuthUser, eventId: string, note: string) {
  const { ctx, prop } = await proposerCtx(u, eventId, "PENJADWAL");
  if (prop.status !== "SUBMITTED") throw conflict("Usulan ini tidak sedang menunggu persetujuan.");
  const text = note.trim().slice(0, 500);
  await prisma.setlistProposal.update({ where: { id: prop.id }, data: { status: "RETURNED", reviewNote: text || null, reviewedAt: new Date(), reviewedById: u.userId } });
  const key = `usulan-kembali:${ctx.canonicalId}:${Date.now()}`;
  afterResponse(async () => {
    await notifyUsers(u.tenantId, await liturgosUserIds(u.tenantId, ctx.ids), {
      kind: "LAGU_DITINJAU", dedupeKey: key, title: `Usulan lagu dikembalikan: ${whenOf(ctx)}`,
      body: text ? `Catatan Penjadwal: ${text}` : "Penjadwal meminta usulan lagu diperbaiki. Ketuk untuk melihat dan mengajukan ulang.", url: sayaEventUrl(ctx.canonicalId, "lagu"),
    });
  });
}

/**
 * Saat usulan disetujui: lagu usulan yang dipilih jadi resmi (status APPROVED), yang ditolak dihapus (lagunya tetap di daftar acara, tanpa tautan perpustakaan),
 * dan sisa lagu usulan yang tidak dipakai lagi dibuang. Lagu asli yang kini punya saudara versi diganti nama menjadi "Judul v.01".
 * `resolved`: id perpustakaan di usulan → id yang berlaku sekarang (null = tidak ada lagi).
 */
async function settleProposedSongs(u: AuthUser, owner: string, songs: StoredSong[], reject: Set<string>) {
  const tenantId = u.tenantId;
  const ids = [...new Set(songs.flatMap((x) => (x.libraryId ? [x.libraryId] : [])))];
  const rows = ids.length ? await prisma.librarySong.findMany({ where: { tenantId, id: { in: ids } }, select: { id: true, title: true, status: true, proposalEventId: true } }) : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const resolved = new Map<string, string | null>(ids.map((id) => [id, byId.has(id) ? id : null]));
  const approved = new Set<string>();
  let rejected = 0;
  for (const r of rows) {
    if (r.status !== "PROPOSED" || r.proposalEventId !== owner) continue;
    if (reject.has(r.id)) {
      await prisma.librarySong.delete({ where: { id: r.id } });
      resolved.set(r.id, null);
      rejected++;
      continue;
    }
    const v = versionParts(r.title);
    if (v.n !== null) {
      // versi baru resmi: lagu aslinya (tanpa akhiran versi) ikut jadi v.01
      const orig = await prisma.librarySong.findFirst({ where: { tenantId, status: "APPROVED", titleKey: libraryKey(v.base) }, select: { id: true, title: true } });
      const title = orig ? versionedTitle(versionParts(orig.title).base, 1) : "";
      if (orig && !(await prisma.librarySong.findFirst({ where: { tenantId, titleKey: libraryKey(title) }, select: { id: true } }))) {
        await prisma.librarySong.update({ where: { id: orig.id }, data: { title, titleKey: libraryKey(title), editedById: u.userId, editedAt: new Date() } });
      }
    }
    await prisma.librarySong.update({ where: { id: r.id }, data: { status: "APPROVED", proposalEventId: null, editedById: u.userId, editedAt: new Date() } });
    approved.add(r.id);
  }
  await prisma.librarySong.deleteMany({ where: { tenantId, status: "PROPOSED", proposalEventId: owner } });
  return { resolved, approved, rejected };
}

/**
 * Penjadwal menyetujui usulan: isinya menggantikan daftar yang terbit, langsung dibagikan ke pelayan (dengan pilihan penerima notifikasi),
 * dan usulannya selesai. Sebelum ini pelayan hanya melihat daftar lama.
 */
export async function approveProposal(u: AuthUser, eventId: string, audience: StaffAudience | "NONE", rejectLibrary: string[] = []) {
  const { ctx, prop } = await proposerCtx(u, eventId, "PENJADWAL");
  if (prop.status !== "SUBMITTED") throw conflict("Usulan ini tidak sedang menunggu persetujuan.");
  const songs = storedSongs(prop.songs);
  if (songs.length === 0) throw conflict("Usulan ini belum berisi lagu.");
  if (!ctx.events.some((e) => e.status === "PUBLISHED")) throw conflict("Terbitkan jadwal acaranya dulu. Pelayan baru bisa melihat daftar lagu setelah acaranya terbit.");
  const now = new Date();
  const lib = await settleProposedSongs(u, prop.eventId, songs, new Set(rejectLibrary));
  for (const x of songs) x.libraryId = x.libraryId ? lib.resolved.get(x.libraryId) ?? null : null;
  let sid = ctx.setlist?.id;
  if (!sid) sid = (await prisma.eventSetlist.create({ data: { tenantId: u.tenantId, eventId: ctx.canonicalId, createdById: prop.createdById, editedById: u.userId, editedAt: now } })).id;
  await prisma.eventSong.deleteMany({ where: { setlistId: sid } });
  for (const [i, s] of songs.entries()) {
    await prisma.eventSong.create({ data: {
      id: s.id, tenantId: u.tenantId, setlistId: sid, position: i + 1, title: s.title, artist: s.artist || null, youtubeUrl: s.youtubeUrl || null, arrangement: s.arrangement, medley: s.medley, medleyGroup: s.medleyGroup,
      note: s.note || null, songKey: s.songKey || null, category: s.category, hymnCode: s.hymnCode || null, libraryId: s.libraryId,
      chords: { create: s.chords.map((c) => ({ id: c.id, tenantId: u.tenantId, instrument: c.instrument, driveFileId: c.driveFileId, createdById: u.userId })) },
    } });
  }
  await prisma.eventSetlist.update({ where: { id: sid }, data: { editedById: u.userId, editedAt: now } });
  // chord yang dipakai lagu yang baru resmi ikut masuk ke perpustakaan
  for (const x of songs) {
    if (!x.libraryId || !lib.approved.has(x.libraryId) || x.chords.length === 0) continue;
    const have = new Set((await prisma.libraryChord.findMany({ where: { songId: x.libraryId }, select: { driveFileId: true } })).map((c) => c.driveFileId));
    for (const c of x.chords) {
      if (have.has(c.driveFileId)) continue;
      await prisma.libraryChord.create({ data: { tenantId: u.tenantId, songId: x.libraryId, instrument: c.instrument, songKey: x.songKey || null, driveFileId: c.driveFileId, createdById: u.userId } });
      have.add(c.driveFileId);
    }
  }
  const shared = await shareSetlist(u, eventId, audience);
  await prisma.setlistProposal.delete({ where: { id: prop.id } });
  const key = `usulan-setuju:${ctx.canonicalId}:${now.getTime()}`;
  afterResponse(async () => {
    await notifyUsers(u.tenantId, await liturgosUserIds(u.tenantId, ctx.ids), {
      kind: "LAGU_DITINJAU", dedupeKey: key, title: `Usulan lagu disetujui: ${whenOf(ctx)}`,
      body: `${songs.length} lagu sudah terbit ke pelayan acara. Ketuk untuk melihatnya.`, url: sayaEventUrl(ctx.canonicalId, "lagu"),
    });
  });
  return { songs: songs.length, shared, newSongs: lib.approved.size, rejected: lib.rejected };
}

/** Jumlah usulan yang menunggu persetujuan (untuk penanda di menu Penjadwal). */
export async function pendingProposalCount(tenantId: string): Promise<number> {
  return prisma.setlistProposal.count({ where: { tenantId, status: "SUBMITTED", event: { deletedAt: null, status: { not: "CANCELLED" }, endsAt: { gte: new Date() } } } });
}

/**
 * Usulan lagu yang menunggu persetujuan (yang akan datang), terdekat dulu, untuk tab "Usulan lagu" di Jadwal acara. Hanya Penjadwal.
 * Ibadah Minggu 1 dan 2 berbagi satu usulan dan tampil sebagai satu baris ("Ibadah Minggu I & II").
 */
export async function listPendingProposals(u: AuthUser) {
  if (!can(u, "event.write")) throw forbidden("Usulan lagu hanya untuk Penjadwal.");
  const rows = await prisma.setlistProposal.findMany({
    where: { tenantId: u.tenantId, status: "SUBMITTED", event: { deletedAt: null, status: { not: "CANCELLED" }, endsAt: { gte: new Date() } } },
    include: { event: { select: { id: true, title: true, status: true, startsAt: true, endsAt: true, templateId: true } } },
  });
  const names = await creatorNames(rows.map((r) => r.submittedById));
  const items = await Promise.all(rows.map(async (r) => {
    const pair = await findPairEvent(u.tenantId, r.event);
    const events = [r.event, ...(pair ? [{ id: pair.id, title: pair.title, startsAt: pair.startsAt }] : [])].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
    return {
      eventId: r.eventId, title: pairTitle(events.map((e) => e.title)), startsAt: r.event.startsAt.toISOString(), endsAt: r.event.endsAt.toISOString(),
      songs: storedSongs(r.songs).length, submittedBy: (r.submittedById && names.get(r.submittedById)) || null, submittedAt: r.submittedAt?.toISOString() ?? null,
    };
  }));
  return { items: items.sort((a, b) => a.startsAt.localeCompare(b.startsAt)) };
}

/** Pilihan penerima untuk dialog "Bagikan": jumlah orang per kelompok dan keadaan daftar. Hanya untuk yang boleh menyusun. */
export async function shareInfo(u: AuthUser, eventId: string) {
  const ctx = await ctxOf(u.tenantId, eventId);
  const acc = await accessOf(u, ctx);
  if (!acc.canWrite) throw forbidden("Daftar lagu hanya bisa dibagikan oleh PIC acara atau Penjadwal.");
  const s = ctx.setlist;
  const published = ctx.events.some((e) => e.status === "PUBLISHED");
  return {
    songs: s?.songs.length ?? 0, shared: s?.status === "SHARED", published,
    ended: ctx.events.every((e) => e.endsAt.getTime() < Date.now()),
    services: ctx.events.map((e) => ({ title: e.title, status: e.status })),
    notifiedAt: s?.notifiedAt?.toISOString() ?? null,
    audiences: published ? await staffAudienceCounts(u.tenantId, eventId) : [],
  };
}

/**
 * Bagikan daftar ke pelayan acara: daftar jadi terlihat oleh mereka, dan (sesuai pilihan penyusun) mereka diberi notifikasi.
 * `NONE` = hanya dibagikan, tanpa notifikasi. Dipakai juga untuk mengabari perubahan sesudah daftar dibagikan.
 */
export async function shareSetlist(u: AuthUser, eventId: string, audience: StaffAudience | "NONE") {
  const ctx = await ctxOf(u.tenantId, eventId);
  if (!isEditable(ctx.event.status)) throw conflict("Acara yang sudah dibatalkan tidak bisa diubah.");
  assertNotLocked(ctx.event.startsAt);
  const acc = await accessOf(u, ctx);
  if (!acc.canWrite) throw forbidden("Daftar lagu hanya bisa dibagikan oleh PIC acara atau Penjadwal.");
  const s = ctx.setlist;
  if (!s || s.songs.length === 0) throw conflict("Isi daftar lagu dulu sebelum dibagikan.");
  if (!ctx.events.some((e) => e.status === "PUBLISHED")) throw conflict("Terbitkan jadwal acaranya dulu. Pelayan baru bisa melihat daftar lagu setelah acaranya terbit.");
  if (audience !== "NONE" && ctx.events.every((e) => e.endsAt.getTime() < Date.now())) throw conflict("Acara ini sudah selesai.");

  const first = s.status !== "SHARED";
  const now = new Date();
  await prisma.eventSetlist.update({
    where: { id: s.id },
    data: { status: "SHARED", ...(first ? { sharedAt: now, sharedById: u.userId } : {}), ...(audience !== "NONE" ? { notifiedAt: now, notifiedById: u.userId } : {}) },
  });
  let result: Awaited<ReturnType<typeof notifyEventStaff>> | null = null;
  if (audience !== "NONE") {
    const titles = s.songs.map((x) => x.title);
    const list = `${titles.slice(0, 2).join(", ")}${titles.length > 2 ? ` +${titles.length - 2}` : ""}`;
    const everShared = !first || !!s.notifiedAt;
    result = await notifyEventStaff(u.tenantId, eventId, audience, "LAGU_DIBAGIKAN", `lagu:${ctx.canonicalId}:${now.getTime()}`, ({ mine }) => ({
      title: `${everShared ? "Daftar lagu diperbarui" : "Daftar lagu ibadah"}: ${pairTitle(mine.map((m) => m.title))}`,
      body: `${titles.length} lagu: ${list}. Ketuk untuk melihat alur lagu dan chord.`,
      url: sayaEventUrl(mine[0]!.id, "lagu"),
    }));
  }
  return { first, audience, result };
}

const MAX_PDF = 4_000_000; // batas respons fungsi Vercel ±4,5 MB

/** Ambil PDF chord dari Google Drive untuk pelayan acara itu. Tautan Drive tidak pernah dikirim ke peramban. */
export async function chordPdf(u: AuthUser, eventId: string, chordId: string): Promise<{ bytes: Uint8Array; filename: string }> {
  const ctx = await ctxOf(u.tenantId, eventId);
  const acc = await accessOf(u, ctx);
  const s = ctx.setlist;
  if (!acc.canRead || !s || (s.status !== "SHARED" && !acc.canWrite)) throw notFound("Chord");
  const song = s.songs.find((x) => x.chords.some((c) => c.id === chordId));
  const chord = song?.chords.find((c) => c.id === chordId);
  if (!song || !chord || !/^[A-Za-z0-9_-]{15,80}$/.test(chord.driveFileId)) throw notFound("Chord");
  const bad = () => new ApiError(502, "BAD_GATEWAY", "Chord belum bisa dibuka. Minta Penjadwal memastikan berkas di Google Drive dibagikan ke \"Siapa saja yang memiliki link\" dan berformat PDF.");
  let res: Response;
  try {
    res = await fetch(`https://drive.usercontent.google.com/download?id=${chord.driveFileId}&export=download&confirm=t`, { redirect: "follow", signal: AbortSignal.timeout(12000), headers: { accept: "application/pdf,*/*" } });
  } catch { throw bad(); }
  if (!res.ok) throw bad();
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > MAX_PDF) throw new ApiError(413, "TOO_LARGE", "Berkas chord terlalu besar untuk dibuka di sini (maksimal 4 MB). Minta Penjadwal memperkecil PDF-nya.");
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > MAX_PDF) throw new ApiError(413, "TOO_LARGE", "Berkas chord terlalu besar untuk dibuka di sini (maksimal 4 MB). Minta Penjadwal memperkecil PDF-nya.");
  if (!(bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)) throw bad(); // "%PDF": yang kembali halaman masuk atau galat Drive
  const safe = (t: string) => t.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
  return { bytes, filename: `Chord-${safe(chord.instrument) || "PDF"}-${safe(song.title) || "lagu"}.pdf` };
}
