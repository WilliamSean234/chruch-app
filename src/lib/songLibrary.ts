import { z } from "zod";
import { prisma } from "./prisma";
import { badRequest, conflict, forbidden, notFound } from "./errors";
import { can, isSuperadmin, type AuthUser } from "./rbac";
import { findPairEvent } from "./events";
import { pairTitle } from "./announcement";
import { writableSetlist } from "./setlist";
import { isLiturgos } from "./notifyAudience";
import {
  CATEGORIES, LIMIT, MAX_ARRANGEMENT, MAX_CHORDS_PER_SONG, SIMILAR_MIN, USAGE_MONTHS, asCategory, driveFileId, driveFolderUrl, hymnCodeFor, isLibrarySong, libraryKey, matchKind, normalizeKey, normalizeYoutube, titleSimilarity,
} from "./setlistRules";

/**
 * Perpustakaan lagu gereja. Satu baris per lagu (medley dimasukkan satu per satu, bukan sebagai satu lagu).
 * - Dipakai: Penjadwal dan PIC (kursi PIC di tim biasa). Mereka mencari lagu dan mengambilnya ke daftar lagu acara.
 * - Dilihat saja: Liturgos/WL (kursi Liturgos atau WL di tim biasa), supaya tahu lagu mana yang terlalu sering dipakai.
 * - Diubah atau dihapus: Penjadwal (izin event.write).
 * - Tautan Google Drive hanya terlihat oleh Penjadwal; PIC hanya melihat instrumen dan nada dasar chord yang tersedia.
 * - Mengambil lagu ke acara menyalin alur dan tautan YouTube. Chord tidak ikut otomatis: penyusun memilih chord yang mana (nada dasarnya bisa beda).
 * - Riwayat: berapa kali dipakai dalam 4 bulan terakhir, dihitung dari daftar lagu acara yang sudah dibagikan dan acaranya terbit.
 */

async function access(u: AuthUser) {
  const penjadwal = can(u, "event.write");
  if (penjadwal) return { penjadwal, canUse: true, liturgos: false };
  if (!u.personId) return { penjadwal, canUse: false, liturgos: false };
  const seats = await prisma.eventAssignment.findMany({
    where: { tenantId: u.tenantId, personId: u.personId, ministry: { teamType: { eventId: null } } },
    select: { ministry: { select: { name: true } } },
    distinct: ["ministryId"],
  });
  const names = seats.map((s) => s.ministry.name.trim());
  const liturgos = names.some((n) => isLiturgos(n));
  return { penjadwal, canUse: liturgos || names.some((n) => n.toLowerCase() === "pic"), liturgos };
}
/** Boleh membuka perpustakaan lagu (Penjadwal, PIC, Liturgos/WL)? Dipakai menu dan halamannya. */
export async function canOpenLibrary(u: AuthUser): Promise<boolean> {
  return (await access(u)).canUse;
}
async function requireUse(u: AuthUser) {
  const a = await access(u);
  if (!a.canUse) throw forbidden("Perpustakaan lagu hanya untuk PIC acara, Liturgos/WL, dan Penjadwal.");
  return a;
}
async function requireManage(u: AuthUser) {
  if (!can(u, "event.write")) throw forbidden("Hanya Penjadwal yang bisa mengubah perpustakaan lagu.");
}

const driveLink = (id: string) => `https://drive.google.com/file/d/${id}/view`;
const monthsAgo = (n: number) => { const d = new Date(); d.setMonth(d.getMonth() - n); return d; };

// ---------------------------------------------------------------------------------------------------------------------
// Riwayat pemakaian

type Use = { eventId: string; startsAt: Date; title: string; songKey: string | null };

/** Pemakaian lagu perpustakaan di acara yang sudah dibagikan dan terbit. Satu daftar untuk Minggu I dan II dihitung satu kali. */
async function usesOf(tenantId: string, libraryIds?: string[]): Promise<Map<string, Use[]>> {
  const rows = await prisma.eventSong.findMany({
    where: { tenantId, libraryId: libraryIds ? { in: libraryIds } : { not: null }, setlist: { status: "SHARED", event: { deletedAt: null, status: "PUBLISHED" } } },
    select: { libraryId: true, songKey: true, setlist: { select: { eventId: true, event: { select: { title: true, startsAt: true } } } } },
  });
  const out = new Map<string, Use[]>();
  for (const r of rows) {
    if (!r.libraryId) continue;
    const l = out.get(r.libraryId) ?? [];
    if (!l.some((x) => x.eventId === r.setlist.eventId)) l.push({ eventId: r.setlist.eventId, startsAt: r.setlist.event.startsAt, title: r.setlist.event.title, songKey: r.songKey });
    out.set(r.libraryId, l);
  }
  for (const l of out.values()) l.sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime());
  return out;
}

export type UsageSummary = {
  /** Berapa kali dipakai dalam 4 bulan terakhir (sampai hari ini). */
  count: number;
  months: number;
  /** Pemakaian terakhir yang sudah lewat, kapan pun. */
  lastAt: string | null;
  /** Acara terdekat yang akan memakainya. */
  nextAt: string | null;
};
function summarize(uses: Use[] | undefined): UsageSummary {
  const now = Date.now(), from = monthsAgo(USAGE_MONTHS).getTime();
  const l = uses ?? [];
  const past = l.filter((x) => x.startsAt.getTime() <= now);
  const next = l.filter((x) => x.startsAt.getTime() > now).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0];
  return { count: past.filter((x) => x.startsAt.getTime() >= from).length, months: USAGE_MONTHS, lastAt: past[0]?.startsAt.toISOString() ?? null, nextAt: next?.startsAt.toISOString() ?? null };
}

// ---------------------------------------------------------------------------------------------------------------------
// Daftar dan detail

export type LibraryChordView = { id: string; instrument: string; songKey: string; url?: string };
export type LibrarySongView = {
  id: string; category: "HYMN" | "NON_HYMN"; /** kode hymn, mis. "KPPK 326" (hanya bila Hymn) */ hymnCode: string; title: string; artist: string; youtubeUrl: string; defaultKey: string; arrangement: string[];
  chords: LibraryChordView[]; usage: UsageSummary;
  /** PROPOSED = usulan Liturgos/WL yang belum disetujui Penjadwal (lagu baru atau versi arrangement baru); belum resmi di perpustakaan. */
  status: "APPROVED" | "PROPOSED"; proposedBy: string | null;
};
export type LibraryList = { canManage: boolean; /** hari sebelum acara untuk mengingatkan Liturgos/WL yang belum mengajukan lagu; kosong = mati (hanya Penjadwal) */ reminderDays: number | null; /** folder Drive induk semua chord; terlihat oleh Penjadwal */ folderUrl: string | null; /** hanya Superadmin yang boleh mengubah folder induk */ canEditFolder: boolean; songs: LibrarySongView[] };

type SongRow = { id: string; category: string; hymnCode: string | null; title: string; artist: string | null; youtubeUrl: string | null; defaultKey: string | null; arrangement: string[]; status?: string; proposedById?: string | null; chords: { id: string; instrument: string; songKey: string | null; driveFileId: string }[] };
const viewOf = (s: SongRow, canSeeLinks: boolean, uses: Use[] | undefined, names?: Map<string, string>): LibrarySongView => ({
  id: s.id, category: asCategory(s.category), hymnCode: hymnCodeFor(s.category, s.hymnCode), title: s.title, artist: s.artist ?? "", youtubeUrl: s.youtubeUrl ?? "", defaultKey: s.defaultKey ?? "", arrangement: s.arrangement,
  chords: s.chords.map((c) => ({ id: c.id, instrument: c.instrument, songKey: c.songKey ?? "", ...(canSeeLinks ? { url: driveLink(c.driveFileId) } : {}) })),
  usage: summarize(uses),
  status: s.status === "PROPOSED" ? "PROPOSED" : "APPROVED", proposedBy: (s.proposedById && names?.get(s.proposedById)) || null,
});
const include = { chords: { orderBy: { createdAt: "asc" as const }, select: { id: true, instrument: true, songKey: true, driveFileId: true } } };

/** Seluruh perpustakaan (urut judul). Penyaringan dan pencarian dilakukan di layar, karena jumlahnya kecil. */
export async function listLibrary(u: AuthUser): Promise<LibraryList> {
  const a = await requireUse(u);
  const [songs, uses, tenant] = await Promise.all([
    // lagu usulan hanya terlihat oleh Penjadwal dan Liturgos/WL; PIC hanya melihat yang resmi
    prisma.librarySong.findMany({ where: { tenantId: u.tenantId, ...(a.penjadwal || a.liturgos ? {} : { status: "APPROVED" }) }, include, orderBy: { title: "asc" } }),
    usesOf(u.tenantId),
    a.penjadwal ? prisma.tenant.findUnique({ where: { id: u.tenantId }, select: { chordFolderUrl: true, setlistReminderDays: true } }) : null,
  ]);
  const { creatorNames } = await import("./creators");
  const names = await creatorNames(songs.flatMap((x) => (x.proposedById ? [x.proposedById] : [])));
  return { canManage: a.penjadwal, reminderDays: tenant?.setlistReminderDays ?? null, folderUrl: tenant?.chordFolderUrl ?? null, canEditFolder: isSuperadmin(u), songs: songs.map((s) => viewOf(s, a.penjadwal, uses.get(s.id), names)) };
}

export type LibraryUse = { eventId: string; title: string; startsAt: string; songKey: string; inWindow: boolean; upcoming: boolean };
export type LibraryDetail = { song: LibrarySongView; canManage: boolean; uses: LibraryUse[]; createdBy: string | null; editedBy: string | null; editedAt: string };

export async function getLibrarySong(u: AuthUser, id: string): Promise<LibraryDetail> {
  const a = await requireUse(u);
  const s = await prisma.librarySong.findFirst({ where: { id, tenantId: u.tenantId, ...(a.penjadwal || a.liturgos ? {} : { status: "APPROVED" }) }, include });
  if (!s) throw notFound("Lagu");
  const uses = (await usesOf(u.tenantId, [id])).get(id) ?? [];
  const now = Date.now(), from = monthsAgo(USAGE_MONTHS).getTime();
  // judul acara dibuat "Ibadah Minggu I & II" bila daftar itu dipakai bersama pasangannya
  const shown = await Promise.all(uses.slice(0, 30).map(async (x) => {
    const ev = await prisma.event.findFirst({ where: { id: x.eventId, tenantId: u.tenantId }, select: { id: true, templateId: true, startsAt: true } });
    const pair = ev ? await findPairEvent(u.tenantId, ev) : null;
    return { eventId: x.eventId, title: pair ? pairTitle([x.title, pair.title].sort()) : x.title, startsAt: x.startsAt.toISOString(), songKey: x.songKey ?? "", inWindow: x.startsAt.getTime() <= now && x.startsAt.getTime() >= from, upcoming: x.startsAt.getTime() > now } satisfies LibraryUse;
  }));
  const { creatorNames } = await import("./creators");
  const names = await creatorNames([s.createdById, s.editedById, s.proposedById]);
  return { song: viewOf(s, a.penjadwal, uses, names), canManage: a.penjadwal, uses: shown, createdBy: (s.createdById && names.get(s.createdById)) || null, editedBy: (s.editedById && names.get(s.editedById)) || null, editedAt: s.editedAt.toISOString() };
}

/** Simpan atau hapus tautan folder Drive induk semua chord (hanya Superadmin). Kosong = hapus. Mengembalikan tautan yang sudah dirapikan. */
export async function setLibraryFolder(u: AuthUser, raw: string | null | undefined): Promise<string | null> {
  if (!isSuperadmin(u)) throw forbidden("Hanya Superadmin yang bisa mengubah tautan folder chord.");
  const text = (raw ?? "").trim();
  const url = text ? driveFolderUrl(text) : null;
  if (text && !url) throw badRequest("Tautan folder harus dari Google Drive (drive.google.com/drive/folders/…).");
  await prisma.tenant.update({ where: { id: u.tenantId }, data: { chordFolderUrl: url } });
  return url;
}

/** Atur berapa hari sebelum acara Liturgos/WL yang belum mengajukan lagu diingatkan (Penjadwal). Kosong = tanpa pengingat. */
export async function setReminderDays(u: AuthUser, days: number | null): Promise<number | null> {
  await requireManage(u);
  if (days !== null && (!Number.isInteger(days) || days < 1 || days > 120)) throw badRequest("Isi jumlah hari antara 1 dan 120, atau kosongkan untuk mematikan pengingat.");
  await prisma.tenant.update({ where: { id: u.tenantId }, data: { setlistReminderDays: days } });
  return days;
}

// ---------------------------------------------------------------------------------------------------------------------
// Tambah, ubah, hapus (Penjadwal)

const chordBody = z.object({
  id: z.string().uuid().optional(),
  instrument: z.string().trim().min(1, "Pilih instrumen chord").max(LIMIT.instrument),
  songKey: z.string().trim().max(8).default(""),
  url: z.string().trim().max(600).optional(), // kosong pada chord lama = tautan tidak diubah
});
export const librarySongBody = z.object({
  title: z.string().trim().min(1, "Judul lagu wajib diisi").max(LIMIT.title),
  artist: z.string().trim().max(LIMIT.artist).default(""),
  youtubeUrl: z.string().trim().max(LIMIT.url).default(""),
  defaultKey: z.string().trim().max(8).default(""),
  category: z.enum(CATEGORIES).default("NON_HYMN"),
  /** Kode hymn (mis. "KPPK 326"), opsional; dibuang bila kategorinya bukan Hymn. */
  hymnCode: z.string().trim().max(LIMIT.hymnCode).default(""),
  arrangement: z.array(z.string().trim().min(1).max(LIMIT.step)).max(MAX_ARRANGEMENT).default([]),
  chords: z.array(chordBody).max(MAX_CHORDS_PER_SONG * 3).default([]),
  /** Tetap simpan sebagai lagu baru walau ada judul yang mirip. */
  confirmNew: z.boolean().default(false),
});
export type LibrarySongBody = z.infer<typeof librarySongBody>;

export type TitleMatchView = { id: string; title: string; artist: string; defaultKey: string; kind: "SAME" | "SIMILAR"; chords: { instrument: string; songKey: string }[] };

async function matchesFor(tenantId: string, title: string, exceptId?: string): Promise<TitleMatchView[]> {
  const all = await prisma.librarySong.findMany({ where: { tenantId, ...(exceptId ? { id: { not: exceptId } } : {}) }, include });
  return all
    .map((s) => ({ s, sim: titleSimilarity(title, s.title) }))
    .filter((x) => x.sim >= SIMILAR_MIN)
    .sort((a, b) => b.sim - a.sim)
    .map(({ s, sim }) => ({ id: s.id, title: s.title, artist: s.artist ?? "", defaultKey: s.defaultKey ?? "", kind: matchKind(sim) as "SAME" | "SIMILAR", chords: s.chords.map((c) => ({ instrument: c.instrument, songKey: c.songKey ?? "" })) }));
}

function clean(raw: LibrarySongBody) {
  const yt = raw.youtubeUrl ? normalizeYoutube(raw.youtubeUrl) : "";
  if (raw.youtubeUrl && !yt) throw badRequest("Tautan YouTube tidak dikenali. Tempel tautan dari YouTube.");
  const defaultKey = raw.defaultKey ? normalizeKey(raw.defaultKey) : "";
  if (defaultKey === null) throw badRequest("Nada dasar tidak dikenali. Pilih dari daftar, mis. G atau Am.");
  return { title: raw.title, artist: raw.artist, youtubeUrl: yt ?? "", defaultKey, category: raw.category, hymnCode: hymnCodeFor(raw.category, raw.hymnCode), arrangement: raw.arrangement };
}
function resolveChords(chords: LibrarySongBody["chords"], old: { id: string; driveFileId: string }[]) {
  const prev = new Map(old.map((c) => [c.id, c]));
  return chords.map((c) => {
    let fileId = (c.id && prev.get(c.id)?.driveFileId) || null;
    if (c.url) {
      fileId = driveFileId(c.url);
      if (!fileId) throw badRequest(`Tautan chord ${c.instrument} bukan tautan berkas Google Drive. Buka berkasnya di Drive, pilih Bagikan, lalu salin tautannya.`);
    }
    if (!fileId) throw badRequest(`Tempel tautan Google Drive untuk chord ${c.instrument}.`);
    const key = c.songKey ? normalizeKey(c.songKey) : "";
    if (key === null) throw badRequest(`Nada dasar chord ${c.instrument} tidak dikenali.`);
    return { id: c.id && prev.has(c.id) ? c.id : undefined, instrument: c.instrument, songKey: key || null, driveFileId: fileId };
  });
}

export async function createLibrarySong(u: AuthUser, raw: LibrarySongBody) {
  await requireManage(u);
  const d = clean(raw);
  const matches = await matchesFor(u.tenantId, d.title);
  if (matches.some((m) => m.kind === "SAME")) throw conflict("Lagu ini sudah ada di perpustakaan.", { kind: "SAME", matches });
  if (matches.length && !raw.confirmNew) throw conflict("Ada lagu dengan judul yang mirip. Pastikan ini bukan lagu yang sama.", { kind: "SIMILAR", matches });
  const chords = resolveChords(raw.chords, []);
  try {
    const s = await prisma.librarySong.create({
      data: { tenantId: u.tenantId, title: d.title, titleKey: libraryKey(d.title), artist: d.artist || null, youtubeUrl: d.youtubeUrl || null, defaultKey: d.defaultKey || null, category: d.category, hymnCode: d.hymnCode || null, arrangement: d.arrangement, createdById: u.userId, editedById: u.userId,
        chords: { create: chords.map((c) => ({ tenantId: u.tenantId, instrument: c.instrument, songKey: c.songKey, driveFileId: c.driveFileId, createdById: u.userId })) } },
      select: { id: true },
    });
    return s.id;
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") throw conflict("Lagu ini sudah ada di perpustakaan.", { kind: "SAME", matches: await matchesFor(u.tenantId, d.title) });
    throw e;
  }
}

export async function updateLibrarySong(u: AuthUser, id: string, raw: LibrarySongBody) {
  await requireManage(u);
  const cur = await prisma.librarySong.findFirst({ where: { id, tenantId: u.tenantId }, include });
  if (!cur) throw notFound("Lagu");
  const d = clean(raw);
  if (libraryKey(d.title) !== cur.titleKey) {
    const matches = await matchesFor(u.tenantId, d.title, id);
    if (matches.some((m) => m.kind === "SAME")) throw conflict("Sudah ada lagu lain dengan judul ini di perpustakaan.", { kind: "SAME", matches });
    if (matches.length && !raw.confirmNew) throw conflict("Ada lagu dengan judul yang mirip. Pastikan ini bukan lagu yang sama.", { kind: "SIMILAR", matches });
  }
  const chords = resolveChords(raw.chords, cur.chords);
  await prisma.librarySong.update({ where: { id }, data: { title: d.title, titleKey: libraryKey(d.title), artist: d.artist || null, youtubeUrl: d.youtubeUrl || null, defaultKey: d.defaultKey || null, category: d.category, hymnCode: d.hymnCode || null, arrangement: d.arrangement, editedById: u.userId, editedAt: new Date() } });
  await prisma.libraryChord.deleteMany({ where: { songId: id, id: { notIn: chords.flatMap((c) => (c.id ? [c.id] : [])) } } });
  for (const c of chords) {
    if (c.id) await prisma.libraryChord.update({ where: { id: c.id }, data: { instrument: c.instrument, songKey: c.songKey, driveFileId: c.driveFileId } });
    else await prisma.libraryChord.create({ data: { tenantId: u.tenantId, songId: id, instrument: c.instrument, songKey: c.songKey, driveFileId: c.driveFileId, createdById: u.userId } });
  }
}

/** Hapus dari perpustakaan. Lagu yang sudah ada di daftar acara tetap ada; hanya tautan ke perpustakaannya dilepas. */
export async function deleteLibrarySong(u: AuthUser, id: string) {
  await requireManage(u);
  const cur = await prisma.librarySong.findFirst({ where: { id, tenantId: u.tenantId }, select: { id: true, title: true } });
  if (!cur) throw notFound("Lagu");
  await prisma.librarySong.delete({ where: { id } });
  return cur.title;
}

// ---------------------------------------------------------------------------------------------------------------------
// Dari daftar lagu acara ke perpustakaan

export type SyncCandidate = {
  eventSongId: string; title: string; artist: string; songKey: string;
  /** NEW = belum ada; SAME = judul sama; SIMILAR = judul mirip; LINKED = sudah tertaut, tinggal chord yang belum ada di perpustakaan. */
  status: "NEW" | "SAME" | "SIMILAR" | "LINKED";
  match: TitleMatchView | null;
  /** Chord di acara yang belum ada di perpustakaan (instrumen saja; tautannya tidak dikirim). */
  newChords: { instrument: string }[];
};

/** Yang perlu ditanyakan ke penyusun sebelum lagu acara masuk perpustakaan: lagu baru, lagu yang sama atau mirip, dan chord baru. Medley dilewati. */
export async function checkForLibrary(u: AuthUser, eventId: string): Promise<SyncCandidate[]> {
  await requireUse(u);
  const { setlist } = await writableSetlist(u, eventId);
  if (!setlist) return [];
  const lib = await prisma.librarySong.findMany({ where: { tenantId: u.tenantId, status: "APPROVED" }, include });
  const byId = new Map(lib.map((s) => [s.id, s]));
  const out: SyncCandidate[] = [];
  for (const s of setlist.songs) {
    if (!isLibrarySong(s)) continue;
    const linked = s.libraryId ? byId.get(s.libraryId) : undefined;
    const have = (m: SongRow | undefined) => new Set((m?.chords ?? []).map((c) => c.driveFileId));
    if (linked) {
      const known = have(linked);
      const fresh = s.chords.filter((c) => !known.has(c.driveFileId));
      if (fresh.length) out.push({ eventSongId: s.id, title: s.title, artist: s.artist ?? "", songKey: s.songKey ?? "", status: "LINKED", match: matchView(linked, "SAME"), newChords: fresh.map((c) => ({ instrument: c.instrument })) });
      continue;
    }
    const scored = lib.map((m) => ({ m, sim: titleSimilarity(s.title, m.title) })).filter((x) => x.sim >= SIMILAR_MIN).sort((a, b) => b.sim - a.sim)[0];
    const kind = scored ? matchKind(scored.sim) : "NONE";
    const known = have(scored?.m);
    out.push({
      eventSongId: s.id, title: s.title, artist: s.artist ?? "", songKey: s.songKey ?? "",
      status: kind === "SAME" ? "SAME" : kind === "SIMILAR" ? "SIMILAR" : "NEW",
      match: scored && kind !== "NONE" ? matchView(scored.m, kind) : null,
      newChords: s.chords.filter((c) => !known.has(c.driveFileId)).map((c) => ({ instrument: c.instrument })),
    });
  }
  return out;
}
const matchView = (m: SongRow, kind: "SAME" | "SIMILAR"): TitleMatchView => ({ id: m.id, title: m.title, artist: m.artist ?? "", defaultKey: m.defaultKey ?? "", kind, chords: m.chords.map((c) => ({ instrument: c.instrument, songKey: c.songKey ?? "" })) });

export const syncBody = z.object({
  items: z.array(z.object({
    eventSongId: z.string().uuid(),
    /** NEW = lagu baru di perpustakaan; LINK = lagu yang sama dengan `libraryId`. */
    action: z.enum(["NEW", "LINK"]),
    libraryId: z.string().uuid().optional(),
    /** Simpan chord acara ke lagu perpustakaan (dengan nada dasar lagu ini). */
    saveChords: z.boolean().default(true),
    /** Nada dasar untuk chord bila lagu di acara belum punya. */
    songKey: z.string().trim().max(8).optional(),
  })).max(60),
});
export type SyncBody = z.infer<typeof syncBody>;

/** Terapkan pilihan penyusun. Walau diminta lagu baru, judul yang persis sama dengan yang ada dialihkan menjadi tautan, jadi tidak pernah ada lagu dobel. */
export async function syncToLibrary(u: AuthUser, eventId: string, raw: SyncBody) {
  await requireUse(u);
  const { setlist } = await writableSetlist(u, eventId);
  if (!setlist) throw notFound("Daftar lagu");
  const songs = new Map(setlist.songs.map((s) => [s.id, s]));
  const res = { created: 0, linked: 0, chordsAdded: 0 };
  for (const it of raw.items) {
    const s = songs.get(it.eventSongId);
    if (!s || !isLibrarySong(s)) continue;
    let key = s.songKey ?? "";
    if (!key && it.songKey) {
      const k = normalizeKey(it.songKey);
      if (k === null) throw badRequest("Nada dasar tidak dikenali. Pilih dari daftar, mis. G atau Am.");
      key = k;
      await prisma.eventSong.update({ where: { id: s.id }, data: { songKey: k || null } });
    }
    let libId = it.action === "LINK" ? it.libraryId ?? null : null;
    if (libId && !(await prisma.librarySong.findFirst({ where: { id: libId, tenantId: u.tenantId }, select: { id: true } }))) throw notFound("Lagu di perpustakaan");
    if (!libId) {
      const same = await prisma.librarySong.findFirst({ where: { tenantId: u.tenantId, status: "APPROVED", titleKey: libraryKey(s.title) }, select: { id: true } });
      if (same) libId = same.id;
    }
    if (!libId) {
      try {
        libId = (await prisma.librarySong.create({
          data: { tenantId: u.tenantId, title: s.title, titleKey: libraryKey(s.title), artist: s.artist, youtubeUrl: s.youtubeUrl, defaultKey: key || null, category: asCategory(s.category), hymnCode: hymnCodeFor(s.category, s.hymnCode) || null, arrangement: s.arrangement, createdById: u.userId, editedById: u.userId },
          select: { id: true },
        })).id;
        res.created++;
      } catch (e) {
        if ((e as { code?: string }).code !== "P2002") throw e;
        libId = (await prisma.librarySong.findFirstOrThrow({ where: { tenantId: u.tenantId, titleKey: libraryKey(s.title) }, select: { id: true } })).id;
        res.linked++;
      }
    } else res.linked++;
    if (s.libraryId !== libId) await prisma.eventSong.update({ where: { id: s.id }, data: { libraryId: libId } });
    if (it.saveChords && s.chords.length) {
      const have = new Set((await prisma.libraryChord.findMany({ where: { songId: libId }, select: { driveFileId: true } })).map((c) => c.driveFileId));
      for (const c of s.chords) {
        if (have.has(c.driveFileId)) continue;
        await prisma.libraryChord.create({ data: { tenantId: u.tenantId, songId: libId, instrument: c.instrument, songKey: key || null, driveFileId: c.driveFileId, createdById: u.userId } });
        have.add(c.driveFileId);
        res.chordsAdded++;
      }
    }
  }
  return res;
}

/** Isi awal: seluruh lagu yang sudah ada di daftar acara (bukan medley) dimasukkan ke perpustakaan, judul yang sama digabung. Aman diulang. */
export async function importFromEvents(u: AuthUser) {
  await requireManage(u);
  const rows = await prisma.eventSong.findMany({
    where: { tenantId: u.tenantId, OR: [{ medley: false }, { medleyGroup: { not: null } }], libraryId: null },
    include: { chords: { select: { instrument: true, driveFileId: true } }, setlist: { select: { editedAt: true } } },
    orderBy: { setlist: { editedAt: "desc" } },
  });
  const groups = new Map<string, typeof rows>();
  for (const r of rows) { const k = libraryKey(r.title); if (k) groups.set(k, [...(groups.get(k) ?? []), r]); }
  const res = { created: 0, linked: 0, chordsAdded: 0 };
  for (const [titleKey, list] of groups) {
    const newest = list[0]!;
    let lib = await prisma.librarySong.findFirst({ where: { tenantId: u.tenantId, titleKey }, select: { id: true } });
    if (!lib) {
      lib = await prisma.librarySong.create({
        data: { tenantId: u.tenantId, title: newest.title, titleKey, artist: newest.artist, youtubeUrl: newest.youtubeUrl, defaultKey: newest.songKey, category: newest.category, hymnCode: hymnCodeFor(newest.category, newest.hymnCode) || null, arrangement: newest.arrangement, createdById: u.userId, editedById: u.userId },
        select: { id: true },
      });
      res.created++;
    }
    const have = new Set((await prisma.libraryChord.findMany({ where: { songId: lib.id }, select: { driveFileId: true } })).map((c) => c.driveFileId));
    for (const r of list) {
      await prisma.eventSong.update({ where: { id: r.id }, data: { libraryId: lib.id } });
      res.linked++;
      for (const c of r.chords) {
        if (have.has(c.driveFileId)) continue;
        await prisma.libraryChord.create({ data: { tenantId: u.tenantId, songId: lib.id, instrument: c.instrument, songKey: r.songKey, driveFileId: c.driveFileId, createdById: u.userId } });
        have.add(c.driveFileId);
        res.chordsAdded++;
      }
    }
  }
  return res;
}
