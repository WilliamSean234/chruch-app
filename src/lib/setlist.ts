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
import { pairTitle } from "./announcement";
import { sayaEventUrl } from "./notifyLinks";
import type { StaffAudience } from "./notifyAudience";
import {
  CATEGORIES, LIMIT, MAX_ARRANGEMENT, MAX_CHORDS_PER_SONG, MAX_SONGS, asCategory, canonMedleyGroups, chordIsMine, driveFileId, hymnCodeFor, isLibrarySong, libraryKey, instrumentOfSeat, normalizeKey, normalizeYoutube,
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
  chords: z.array(chordBody).max(MAX_CHORDS_PER_SONG).default([]),
});
export const setlistBody = z.object({
  /** `version` dari daftar yang dibuka; null bila daftarnya belum ada. Bila sudah berubah oleh orang lain, penyimpanan ditolak. */
  baseVersion: z.string().nullable(),
  songs: z.array(songBody).max(MAX_SONGS),
});
export type SetlistBody = z.infer<typeof setlistBody>;

export const shareBody = z.object({ audience: z.enum(["ALL", "PW", "EBM", "USHER", "NONE"]) });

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
  return { event, events, ids, canonicalId: setlist?.eventId ?? events[0]!.id, setlist };
}
type Ctx = Awaited<ReturnType<typeof ctxOf>>;

async function accessOf(u: AuthUser, ctx: Ctx) {
  const seats = u.personId
    ? await prisma.eventAssignment.findMany({ where: { tenantId: u.tenantId, eventId: { in: ctx.ids }, personId: u.personId }, select: { ministry: { select: { name: true, teamType: { select: { eventId: true } } } } } })
    : [];
  const penjadwal = can(u, "event.write");
  const picSeat = seats.some((s) => isPic(s.ministry.name) && !s.ministry.teamType.eventId); // PIC di tim biasa, bukan tim khusus acara
  const draftBlocked = ctx.event.status === "DRAFT" && !canSeeDrafts(u);
  const canWrite = !draftBlocked && (penjadwal || picSeat);
  const canRead = !draftBlocked && (penjadwal || seats.length > 0);
  const instruments = [...new Set(seats.map((s) => instrumentOfSeat(s.ministry.name)).filter((x): x is string => !!x))];
  return { penjadwal, canWrite, canRead, instruments };
}

const driveLink = (id: string) => `https://drive.google.com/file/d/${id}/view`;

export type SetlistView = {
  /** Acara tempat daftar disimpan; dipakai untuk semua pemanggilan berikutnya. */
  eventId: string;
  exists: boolean;
  status: "DRAFT" | "SHARED";
  canWrite: boolean;
  /** Penjadwal: melihat dan mengubah tautan Google Drive. */
  canSeeLinks: boolean;
  /** Ibadah yang memakai daftar ini (Ibadah Minggu 1 dan 2 berbagi satu daftar). */
  services: { id: string; title: string; startsAt: string }[];
  songs: {
    id: string; position: number; title: string; artist: string; youtubeUrl: string; arrangement: string[]; medley: boolean; medleyGroup: number | null; note: string; songKey: string; category: "HYMN" | "NON_HYMN"; hymnCode: string;
    /** Id lagu di perpustakaan (hanya untuk yang boleh menyusun). */
    libraryId: string | null;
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

async function viewOf(u: AuthUser, ctx: Ctx, acc: Awaited<ReturnType<typeof accessOf>>): Promise<SetlistView | null> {
  if (!acc.canRead) return null;
  const s = ctx.setlist;
  if (!s && !acc.canWrite) return null;
  if (s && s.status !== "SHARED" && !acc.canWrite) return null; // draf: belum untuk pelayan
  const names = await creatorNames(s ? [s.createdById, s.editedById, s.sharedById, s.notifiedById] : []);
  const nm = (id: string | null | undefined) => (id && names.get(id)) || null;
  const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;
  return {
    eventId: ctx.canonicalId, exists: !!s, status: s?.status === "SHARED" ? "SHARED" : "DRAFT",
    canWrite: acc.canWrite, canSeeLinks: acc.penjadwal,
    services: ctx.events.map((e) => ({ id: e.id, title: e.title, startsAt: e.startsAt.toISOString() })),
    songs: (s?.songs ?? []).map((x) => ({
      id: x.id, position: x.position, title: x.title, artist: x.artist ?? "", youtubeUrl: x.youtubeUrl ?? "", arrangement: x.arrangement, medley: x.medley, medleyGroup: x.medley ? x.medleyGroup : null, note: x.note ?? "", songKey: x.songKey ?? "", category: asCategory(x.category), hymnCode: hymnCodeFor(x.category, x.hymnCode),
      libraryId: acc.canWrite ? x.libraryId : null,
      chords: x.chords.map((c) => ({ id: c.id, instrument: c.instrument, mine: chordIsMine(c.instrument, acc.instruments), ...(acc.penjadwal ? { url: driveLink(c.driveFileId) } : {}) })),
    })),
    version: iso(s?.editedAt),
    createdBy: nm(s?.createdById), createdAt: iso(s?.createdAt), editedBy: nm(s?.editedById), editedAt: iso(s?.editedAt),
    sharedBy: nm(s?.sharedById), sharedAt: iso(s?.sharedAt), notifiedBy: nm(s?.notifiedById), notifiedAt: iso(s?.notifiedAt),
    unnotified: !!s && acc.canWrite && s.songs.length > 0 && (!s.notifiedAt || s.editedAt.getTime() > s.notifiedAt.getTime()),
  };
}

/** Daftar lagu untuk orang ini, atau null bila ia tidak berhak melihatnya (dan untuk penyusun: daftar kosong yang siap diisi). */
export async function getSetlist(u: AuthUser, eventId: string): Promise<SetlistView | null> {
  const ctx = await ctxOf(u.tenantId, eventId);
  return viewOf(u, ctx, await accessOf(u, ctx));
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

/** Simpan seluruh daftar (lagu baru, ubah, urutan, hapus). Tidak ada perubahan = tidak mengubah apa pun, jadi "diubah oleh" tetap jujur. */
export async function saveSetlist(u: AuthUser, eventId: string, raw: SetlistBody): Promise<{ view: SetlistView | null; changed: { songs: number; chords: number } | null }> {
  const ctx = await ctxOf(u.tenantId, eventId);
  if (!isEditable(ctx.event.status)) throw conflict("Acara yang sudah dibatalkan tidak bisa diubah.");
  assertNotLocked(ctx.event.startsAt);
  const acc = await accessOf(u, ctx);
  if (!acc.canWrite) throw forbidden("Daftar lagu hanya bisa diatur oleh PIC acara atau Penjadwal.");
  const cur = ctx.setlist;
  if (cur && raw.baseVersion !== cur.editedAt.toISOString()) {
    const who = (await creatorNames([cur.editedById])).get(cur.editedById ?? "");
    throw conflict(`Daftar lagu baru saja diubah${who ? ` oleh ${who}` : ""}. Muat ulang untuk melihat perubahannya, lalu ulangi perubahan Anda.`);
  }
  if (!cur && raw.baseVersion) throw conflict("Daftar lagu ini sudah berubah. Muat ulang dulu.");

  const curSongs = new Map((cur?.songs ?? []).map((s) => [s.id, s]));
  const wantedChords = raw.songs.flatMap((s) => s.chords.flatMap((c) => (c.libraryChordId ? [c.libraryChordId] : [])));
  const libChords = new Map((wantedChords.length ? await prisma.libraryChord.findMany({ where: { tenantId: u.tenantId, id: { in: wantedChords } }, select: { id: true, driveFileId: true } }) : []).map((c) => [c.id, c.driveFileId]));
  const wantedSongs = [...new Set(raw.songs.flatMap((s) => (s.libraryId ? [s.libraryId] : [])))];
  const libSongs = new Set((wantedSongs.length ? await prisma.librarySong.findMany({ where: { tenantId: u.tenantId, id: { in: wantedSongs } }, select: { id: true } }) : []).map((x) => x.id));
  const groups = canonMedleyGroups(raw.songs);
  // Judul yang persis sama dengan lagu di perpustakaan otomatis ditautkan, supaya riwayat pemakaiannya tidak hilang saat daftar ditempel ulang atau dibuat ulang.
  const keys = [...new Set(raw.songs.flatMap((s, i) => (!s.libraryId && isLibrarySong({ medley: s.medley, medleyGroup: groups[i] }) ? [libraryKey(s.title)] : [])).filter(Boolean))];
  const byKey = new Map((keys.length ? await prisma.librarySong.findMany({ where: { tenantId: u.tenantId, titleKey: { in: keys } }, select: { id: true, titleKey: true } }) : []).map((x) => [x.titleKey, x.id]));
  const songs = raw.songs.map((s, i) => {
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
  });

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
