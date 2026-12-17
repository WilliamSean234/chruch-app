import { z } from "zod";
import { prisma } from "./prisma";
import { audit } from "./audit";
import { badRequest, conflict, notFound } from "./errors";
import { can, requirePermission, type AuthUser } from "./rbac";
import { afterResponse, notifyUsers } from "./notify";
import { DATE_RE, localParts, TIME_RE, zonedToUtc } from "./time";
import { ymd } from "./ui";
import { resolveTheme, type ThemeRef } from "./devotionThemes";
import { DEVOTION_LIMITS, cleanOptions, cleanVideoUrl, devotionState, dueForNotice, excerpt, normalizeAnswer, tidyLine, tidyText, type DevotionState } from "./devotionRules";
import { displayName } from "./loadStats";

/**
 * Renungan. Semua pengguna yang sudah masuk membaca renungan yang sudah tayang; yang menulis, menjadwalkan, mengubah, dan menghapus
 * hanya pemegang izin `devotion.write` (Penulis Renungan dan Superadmin). Draf dan renungan yang belum tayang hanya terlihat penulis.
 */
const optional = z.string().nullable().optional();
export const devotionBody = z.object({
  title: z.string().transform(tidyLine).pipe(z.string().min(2, "Isi judul renungan.").max(DEVOTION_LIMITS.title)),
  reference: z.string().transform(tidyLine).pipe(z.string().min(2, "Isi ayat rujukan.").max(DEVOTION_LIMITS.reference)),
  verseText: z.string().transform(tidyText).pipe(z.string().max(DEVOTION_LIMITS.verse, "Teks ayat terlalu panjang.")).default(""),
  body: z.string().transform(tidyText).pipe(z.string().min(10, "Isi renungan terlalu pendek.").max(DEVOTION_LIMITS.body, "Isi renungan terlalu panjang.")),
  reflection: z.string().transform(tidyText).pipe(z.string().max(DEVOTION_LIMITS.reflection, "Refleksi terlalu panjang.")).default(""),
  reflectionOptions: z.array(z.string()).max(12).transform(cleanOptions).default([]),
  prayer: z.string().transform(tidyText).pipe(z.string().max(DEVOTION_LIMITS.prayer, "Doa terlalu panjang.")).default(""),
  shareLine: z.string().transform(tidyText).pipe(z.string().max(DEVOTION_LIMITS.shareLine, "Kalimat bagikan terlalu panjang.")).default(""),
  /** Video pendamping (opsional): tautan http/https dan penjelasan singkat. Tanpa tautan, penjelasan dikosongkan. */
  videoUrl: z.string().default("").transform((v, ctx) => {
    const u = cleanVideoUrl(v);
    if (u === null) { ctx.addIssue({ code: "custom", message: "Tautan video tidak valid. Pakai alamat yang diawali https://." }); return z.NEVER; }
    return u;
  }),
  videoNote: z.string().transform(tidyText).pipe(z.string().max(DEVOTION_LIMITS.videoNote, "Penjelasan video terlalu panjang.")).default(""),
  /** DRAFT = simpan sebagai draf; SCHEDULE = jadwalkan pada date dan time (waktu setempat; lampau = tayang sekarang). */
  mode: z.enum(["DRAFT", "SCHEDULE"]),
  date: optional.refine((v) => !v || DATE_RE.test(v), "Tanggal tayang tidak valid."),
  time: optional.refine((v) => !v || TIME_RE.test(v), "Jam tayang tidak valid."),
  notify: z.boolean().default(true),
  /** Tema (opsional); kosong = renungan biasa tanpa tema. */
  themeId: z.string().nullable().optional(),
});
export type DevotionBody = z.infer<typeof devotionBody>;

type Row = { id: string; title: string; reference: string; verseText: string; body: string; reflection: string; reflectionOptions: string[]; prayer: string; shareLine: string; videoUrl: string; videoNote: string; status: string; publishAt: Date | null; notify: boolean; notifiedAt: Date | null; authorName: string; updatedAt: Date; theme: ThemeRef | null };

type Mine = { choice: string; text: string } | null;
function dto(r: Row, now: Date, read?: boolean, answer?: Mine) {
  const state: DevotionState = devotionState(r, now);
  const at = r.publishAt ? localParts(r.publishAt) : null;
  return {
    id: r.id, title: r.title, reference: r.reference, verseText: r.verseText, body: r.body, reflection: r.reflection, reflectionOptions: r.reflectionOptions, prayer: r.prayer, shareLine: r.shareLine, videoUrl: r.videoUrl, videoNote: r.videoUrl ? r.videoNote : "", state, notify: r.notify, notified: !!r.notifiedAt,
    publishAt: r.publishAt?.toISOString() ?? null, date: at?.date ?? null, time: at?.time ?? null, author: r.authorName, theme: r.theme ? { id: r.theme.id, name: r.theme.name, color: r.theme.color } : null, ...(read === undefined ? {} : { read }), ...(answer === undefined ? {} : { answer }),
  };
}
const SELECT = { id: true, title: true, reference: true, verseText: true, body: true, reflection: true, reflectionOptions: true, prayer: true, shareLine: true, videoUrl: true, videoNote: true, status: true, publishAt: true, notify: true, notifiedAt: true, authorName: true, updatedAt: true, theme: { select: { id: true, name: true, color: true } } } as const;
const liveWhere = (tenantId: string, now: Date) => ({ tenantId, deletedAt: null, status: "SCHEDULED", publishAt: { lte: now } });

const readSet = async (userId: string, ids: string[]) => new Set((await prisma.devotionRead.findMany({ where: { userId, devotionId: { in: ids } }, select: { devotionId: true } })).map((r) => r.devotionId));

/** Renungan yang sudah tayang, terbaru dulu. `before` = waktu tayang terakhir yang sudah dimuat (halaman berikutnya). */
export async function listLive(u: AuthUser, o: { before?: string; limit?: number; themeId?: string } = {}, now = new Date()) {
  const limit = Math.min(Math.max(o.limit ?? 20, 1), 50);
  const before = o.before ? new Date(o.before) : null;
  const rows = await prisma.devotion.findMany({
    where: { ...liveWhere(u.tenantId, now), ...(o.themeId ? { themeId: o.themeId } : {}), ...(before && !Number.isNaN(before.getTime()) ? { publishAt: { lte: now, lt: before } } : {}) },
    orderBy: { publishAt: "desc" }, take: limit + 1, select: SELECT,
  });
  const page = rows.slice(0, limit);
  const reads = await readSet(u.userId, page.map((r) => r.id));
  return { items: page.map((r) => dto(r, now, reads.has(r.id))), next: rows.length > limit ? page[page.length - 1]!.publishAt!.toISOString() : null };
}

/** Satu renungan. Yang belum tayang hanya untuk penulis. */
export async function getDevotion(u: AuthUser, id: string, now = new Date()) {
  const r = await prisma.devotion.findFirst({ where: { id, tenantId: u.tenantId, deletedAt: null }, select: SELECT });
  if (!r) throw notFound("Renungan");
  const state = devotionState(r, now);
  if (state !== "LIVE" && !can(u, "devotion.write")) throw notFound("Renungan");
  if (state !== "LIVE") return dto(r, now);
  const mine = await prisma.devotionAnswer.findUnique({ where: { devotionId_userId: { devotionId: id, userId: u.userId } }, select: { choice: true, text: true } });
  return dto(r, now, (await readSet(u.userId, [id])).has(id), mine);
}

/** Simpan jawaban refleksi pengguna ini (satu baris per renungan, ditimpa bila menjawab lagi). Kosong = hapus. Hanya pemiliknya yang bisa melihatnya. */
export async function saveAnswer(u: AuthUser, id: string, input: { choice?: string | null; text?: string | null }, now = new Date()) {
  const r = await prisma.devotion.findFirst({ where: { id, ...liveWhere(u.tenantId, now) }, select: { reflection: true, reflectionOptions: true } });
  if (!r || !r.reflection.trim()) throw notFound("Renungan");
  const a = normalizeAnswer(input, r.reflectionOptions);
  if (!a) throw badRequest("Pilih salah satu jawaban, atau tulis jawabanmu sendiri (tidak lebih dari 500 huruf).");
  if (!a.choice && !a.text) {
    await prisma.devotionAnswer.deleteMany({ where: { devotionId: id, userId: u.userId } });
    return { ok: true, answer: null };
  }
  await prisma.devotionAnswer.upsert({ where: { devotionId_userId: { devotionId: id, userId: u.userId } }, create: { devotionId: id, userId: u.userId, ...a }, update: a });
  return { ok: true, answer: a };
}

/** Renungan tayang berikutnya untuk dibaca: yang belum dibaca pengguna ini (30 hari terakhir), terbaru dulu, selain renungan ini. */
export async function nextUnread(u: AuthUser, exceptId: string, now = new Date()) {
  const since = new Date(now.getTime() - UNREAD_WINDOW_DAYS * 86_400_000);
  const r = await prisma.devotion.findFirst({
    where: { ...liveWhere(u.tenantId, now), id: { not: exceptId }, publishAt: { gte: since, lte: now }, reads: { none: { userId: u.userId } } },
    orderBy: { publishAt: "desc" }, select: { id: true, title: true, reference: true, theme: { select: { id: true, name: true, color: true } } },
  });
  return r ?? null;
}

/** Tandai sudah dibaca (hanya renungan yang sudah tayang). Boleh berulang. */
export async function markRead(u: AuthUser, id: string, read = true, now = new Date()) {
  const r = await prisma.devotion.findFirst({ where: { id, ...liveWhere(u.tenantId, now) }, select: { id: true } });
  if (!r) throw notFound("Renungan");
  if (read) await prisma.devotionRead.upsert({ where: { devotionId_userId: { devotionId: id, userId: u.userId } }, create: { devotionId: id, userId: u.userId }, update: {} });
  else await prisma.devotionRead.deleteMany({ where: { devotionId: id, userId: u.userId } });
  return { ok: true, read };
}

/** Untuk popup: renungan yang tayang hari ini (waktu setempat) dan belum ditandai dibaca. Yang paling baru bila ada beberapa. */
export async function todayUnread(u: AuthUser, now = new Date()) {
  const start = zonedToUtc(ymd(now), "00:00");
  const r = await prisma.devotion.findFirst({
    where: { ...liveWhere(u.tenantId, now), publishAt: { gte: start, lte: now }, reads: { none: { userId: u.userId } } },
    orderBy: { publishAt: "desc" }, select: { id: true, title: true, reference: true, body: true, publishAt: true, theme: { select: { id: true, name: true, color: true } } },
  });
  return r ? { id: r.id, title: r.title, reference: r.reference, excerpt: excerpt(r.body, 220), publishAt: r.publishAt!.toISOString(), theme: r.theme } : null;
}

/** Renungan tayang yang belum dibaca pengguna ini dalam 30 hari terakhir (untuk angka di menu; akun baru tidak dibanjiri arsip lama). */
export const UNREAD_WINDOW_DAYS = 30;
export async function unreadCount(u: AuthUser, now = new Date()): Promise<number> {
  const since = new Date(now.getTime() - UNREAD_WINDOW_DAYS * 86_400_000);
  return prisma.devotion.count({ where: { ...liveWhere(u.tenantId, now), publishAt: { gte: since, lte: now }, reads: { none: { userId: u.userId } } } });
}

/** Daftar untuk penulis: semua renungan (draf, terjadwal, tayang), yang terakhir diubah dulu. */
export async function manageList(u: AuthUser, now = new Date()) {
  requirePermission(u, "devotion.write");
  const rows = await prisma.devotion.findMany({ where: { tenantId: u.tenantId, deletedAt: null }, orderBy: { updatedAt: "desc" }, take: 200, select: SELECT });
  return rows.map((r) => dto(r, now));
}

function schedule(b: DevotionBody): Date | null {
  if (b.mode === "DRAFT") return null;
  if (!b.date || !b.time) throw badRequest("Pilih tanggal dan jam tayang.");
  return zonedToUtc(b.date, b.time);
}

/** Kirim notifikasi segera bila renungan ini langsung tayang (waktunya sudah tiba), tanpa menunggu pemicu 5 menit. */
const flush = (tenantId: string, publishAt: Date | null, notify: boolean, now: Date) => {
  if (notify && publishAt && publishAt.getTime() <= now.getTime()) afterResponse(() => sendDueDevotions(tenantId));
};

export async function createDevotion(u: AuthUser, b: DevotionBody, now = new Date()) {
  requirePermission(u, "devotion.write");
  const publishAt = schedule(b);
  const authorName = await authorOf(u);
  const themeId = await resolveTheme(u.tenantId, b.themeId);
  const row = await prisma.devotion.create({
    data: { tenantId: u.tenantId, themeId, title: b.title, reference: b.reference, verseText: b.verseText, body: b.body, reflection: b.reflection, reflectionOptions: b.reflectionOptions, prayer: b.prayer, shareLine: b.shareLine, videoUrl: b.videoUrl, videoNote: b.videoUrl ? b.videoNote : "", status: publishAt ? "SCHEDULED" : "DRAFT", publishAt, notify: b.notify, authorId: u.userId, authorName },
    select: SELECT,
  });
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "devotion.create", entity: "Devotion", entityId: row.id, payload: { name: row.title, status: publishAt ? "SCHEDULED" : "DRAFT", publishAt: publishAt?.toISOString() ?? null, tema: row.theme?.name ?? null } });
  flush(u.tenantId, publishAt, b.notify, now);
  return dto(row, now);
}

/**
 * Ubah renungan. Selama belum tayang semuanya bisa diubah, termasuk dijadikan draf atau dijadwal ulang. Sesudah tayang hanya
 * isinya (judul, ayat, teks) yang diperbaiki: waktu tayang dan notifikasi tidak berubah, dan tidak ada notifikasi baru.
 */
export async function updateDevotion(u: AuthUser, id: string, b: DevotionBody, now = new Date()) {
  requirePermission(u, "devotion.write");
  const cur = await prisma.devotion.findFirst({ where: { id, tenantId: u.tenantId, deletedAt: null }, select: SELECT });
  if (!cur) throw notFound("Renungan");
  const live = devotionState(cur, now) === "LIVE";
  const content = { title: b.title, reference: b.reference, verseText: b.verseText, body: b.body, reflection: b.reflection, reflectionOptions: b.reflectionOptions, prayer: b.prayer, shareLine: b.shareLine, videoUrl: b.videoUrl, videoNote: b.videoUrl ? b.videoNote : "", themeId: await resolveTheme(u.tenantId, b.themeId) };
  let data: Record<string, unknown> = content;
  let publishAt = cur.publishAt;
  if (!live) {
    publishAt = schedule(b);
    data = { ...content, status: publishAt ? "SCHEDULED" : "DRAFT", publishAt, notify: b.notify, notifiedAt: null };
  }
  const row = await prisma.devotion.update({ where: { id }, data, select: SELECT });
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "devotion.update", entity: "Devotion", entityId: id, payload: { name: row.title, dulu: cur.title, status: devotionState(row, now), tema: row.theme?.name ?? null } });
  if (!live) flush(u.tenantId, publishAt, b.notify, now);
  return dto(row, now);
}

export async function deleteDevotion(u: AuthUser, id: string) {
  requirePermission(u, "devotion.write");
  const cur = await prisma.devotion.findFirst({ where: { id, tenantId: u.tenantId, deletedAt: null }, select: { id: true, title: true } });
  if (!cur) throw notFound("Renungan");
  await prisma.devotion.update({ where: { id }, data: { deletedAt: new Date() } });
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "devotion.delete", entity: "Devotion", entityId: id, payload: { name: cur.title } });
  return { ok: true };
}

async function authorOf(u: AuthUser): Promise<string> {
  const me = await prisma.user.findFirst({ where: { id: u.userId }, select: { email: true, person: { select: { name: true, title: true, nickname: true } } } });
  if (me?.person) return displayName(me.person);
  return me?.email?.split("@")[0] || "Penulis";
}

/**
 * Kirim notifikasi renungan yang baru tayang ke semua akun aktif (kecuali yang mematikan jenis pesan ini). Dipanggil oleh pemicu 5 menit
 * dan langsung setelah penulis menyimpan renungan yang tayang sekarang. Aman dijalankan berulang: kunci pesan mencegah kiriman ganda,
 * dan renungan yang sudah dikirim ditandai notifiedAt.
 */
export async function sendDueDevotions(tenantId: string, now = new Date()) {
  const out = { due: 0, recipients: 0, sent: 0, expired: 0 };
  const rows = await prisma.devotion.findMany({
    where: { tenantId, deletedAt: null, status: "SCHEDULED", notify: true, notifiedAt: null, publishAt: { lte: now } },
    orderBy: { publishAt: "asc" }, take: 10, select: SELECT,
  });
  if (!rows.length) return out;
  const users = (await prisma.user.findMany({ where: { tenantId, isActive: true, deletedAt: null }, select: { id: true } })).map((x) => x.id);
  for (const r of rows) {
    if (!dueForNotice(r, now)) {
      await prisma.devotion.update({ where: { id: r.id }, data: { notifiedAt: now } }); // terlalu terlambat: tidak dikirim, tidak dicoba lagi
      out.expired++;
      continue;
    }
    out.due++;
    out.recipients += users.length;
    for (let i = 0; i < users.length; i += 50) {
      const res = await notifyUsers(tenantId, users.slice(i, i + 50), {
        kind: "RENUNGAN", dedupeKey: `devotion:${r.id}`, title: `Renungan: ${r.title}`, body: `${r.reference}. ${excerpt(r.body, 110)}`, url: `/renungan/${r.id}`,
      });
      out.sent += res.sent.length;
    }
    await prisma.devotion.update({ where: { id: r.id }, data: { notifiedAt: now } });
  }
  return out;
}
