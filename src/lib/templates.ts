import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { ApiError, badRequest, conflict, forbidden, notFound } from "./errors";
import { addMinutes, DATE_RE, eachDate, matchesPattern, TIME_RE, zonedToUtc } from "./time";
import { assertRoomUsable, bookRoom, roomConflict, translateOverlap } from "./booking";
import { nextDocNumber } from "./docNumber";
import { isSuperadmin, type AuthUser } from "./rbac";
import { isSundayPair } from "./seatRules";
import { randomUUID } from "node:crypto";
import { ensureOnlineRoom } from "./online";
import { cleanOnlineUrl } from "./onlineRules";
import { audienceCommunityIds, checkAudience } from "./audience";
import { colorField } from "./eventLook";
import { openTemplateUrl, sealOnlineUrl, sealTemplateUrl } from "./meetingCrypto";

export const templateBody = z
  .object({
    name: z.string().trim().min(1).max(80),
    weekday: z.number().int().min(0).max(6), // 0 = Minggu
    recurrence: z.enum(["WEEKLY", "MONTHLY_NTH"]).default("WEEKLY"),
    ordinal: z.number().int().min(1).max(5).nullish(), // 5 = yang terakhir
    skipOrdinals: z.array(z.number().int().min(1).max(5)).max(5).default([]), // hanya untuk WEEKLY: minggu ke-n dalam bulan yang tidak diadakan
    startTime: z.string().regex(TIME_RE, "Format jam HH:MM"),
    durationMin: z.number().int().min(15).max(720).default(120),
    roomId: z.string().uuid().optional(), // wajib kecuali template online
    // template online: tanpa ruangan; pembicara dan tema diisi per acara karena berganti-ganti
    online: z.boolean().default(false),
    onlineUrl: z.string().trim().max(500).nullish(),
    onlineCommunityIds: z.array(z.string().uuid()).max(30).default([]),
    onlineReminder: z.boolean().default(true),
    audienceCommunityIds: audienceCommunityIds.default([]), // acara dari template ini khusus komunitas ini; kosong = umum
    colorKey: colorField.transform((v) => v ?? null), // warna di kalender; kosong = menurut jenis acara
    ownerGroupId: z.string().uuid().nullish(), // kelompok yang mengurus acara dari template ini; tidak dikirim = tidak diubah, null = tidak ada
    schedulerCanEdit: z.boolean().optional(), // dengan kelompok pengurus: Penjadwal tetap boleh mengubah (bawaan: hanya melihat)
    attendanceModeDefault: z.enum(["COUNT", "NAMES"]).default("COUNT"),
    attendanceCommunityId: z.string().uuid().nullish(),
    slots: z
      .array(z.object({ ministryId: z.string().uuid(), count: z.number().int().min(1).max(10).default(1), rehearsalRequired: z.boolean().optional() }))
      .default([]),
  })
  .superRefine((v, ctx) => {
    if (!v.online && !v.roomId) ctx.addIssue({ code: "custom", path: ["roomId"], message: "Pilih ruangan." });
    if (v.recurrence === "MONTHLY_NTH" && !v.ordinal) ctx.addIssue({ code: "custom", path: ["ordinal"], message: "Isi minggu ke berapa (1–4, atau 5 = terakhir)." });
    const ids = v.slots.map((s) => s.ministryId);
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: "custom", path: ["slots"], message: "Satu posisi cukup satu baris; pakai count untuk jumlah kursi." });
  });
export type TemplateInput = z.infer<typeof templateBody>;

const include = {
  room: true,
  attendanceCommunity: true,
  slots: { include: { ministry: { include: { teamType: true } } }, orderBy: [{ ministryId: "asc" }, { slotNo: "asc" }] },
} satisfies Prisma.EventTemplateInclude;
type TemplateFull = Prisma.EventTemplateGetPayload<{ include: typeof include }>;

const safeUrl = (id: string, v: string | null) => { try { return openTemplateUrl(id, v); } catch { return null; } };

const toDto = (t: TemplateFull) => {
  const byMinistry = new Map<string, { ministryId: string; ministryName: string; teamTypeId: string; teamName: string; count: number; rehearsalRequired: boolean }>();
  for (const s of t.slots) {
    const cur = byMinistry.get(s.ministryId);
    if (cur) cur.count++;
    else byMinistry.set(s.ministryId, { ministryId: s.ministryId, ministryName: s.ministry.name, teamTypeId: s.ministry.teamTypeId, teamName: s.ministry.teamType.name, count: 1, rehearsalRequired: s.rehearsalRequired });
  }
  return {
    id: t.id, name: t.name, locked: t.locked, colorKey: t.colorKey, ownerGroupId: t.ownerGroupId, schedulerCanEdit: t.schedulerCanEdit, weekday: t.weekday, recurrence: t.recurrence, ordinal: t.ordinal, skipOrdinals: t.skipOrdinals, startTime: t.startTime, durationMin: t.durationMin,
    room: { id: t.room.id, name: t.room.name },
    isOnline: t.isOnline,
    online: t.isOnline ? { url: safeUrl(t.id, t.onlineUrl), communityIds: t.onlineCommunityIds, reminder: t.onlineReminder } : null,
    audienceCommunityIds: t.audienceCommunityIds,
    attendanceModeDefault: t.attendanceModeDefault,
    attendanceCommunity: t.attendanceCommunity ? { id: t.attendanceCommunity.id, name: t.attendanceCommunity.name } : null,
    slots: [...byMinistry.values()],
  };
};

async function resolveSlots(tenantId: string, b: TemplateInput) {
  const ministries = await prisma.ministry.findMany({ where: { id: { in: b.slots.map((s) => s.ministryId) }, tenantId, deletedAt: null } });
  if (ministries.length !== b.slots.length) throw badRequest("Ada posisi pelayanan yang tidak valid.");
  const byId = new Map(ministries.map((m) => [m.id, m]));
  return b.slots.flatMap((s) =>
    Array.from({ length: s.count }, (_, i) => ({ ministryId: s.ministryId, slotNo: i + 1, rehearsalRequired: b.online ? false : s.rehearsalRequired ?? byId.get(s.ministryId)!.rehearsalRequiredDefault })), // acara online tanpa latihan
  );
}

/** Isian online yang siap disimpan (roomId ruangan maya, tautan disegel ke id template); bukan online = nilai kosong. */
async function onlineData(tenantId: string, templateId: string, b: TemplateInput, existingUrl: string | null) {
  if (!b.online) return { roomId: b.roomId!, isOnline: false, onlineUrl: null, onlineCommunityIds: [] as string[], onlineReminder: true };
  let url: string;
  if (b.onlineUrl) url = cleanOnlineUrl(b.onlineUrl);
  else if (existingUrl) url = openTemplateUrl(templateId, existingUrl)!;
  else url = cleanOnlineUrl(null); // melempar "Isi tautan"
  const ids = [...new Set(b.onlineCommunityIds)];
  if (ids.length && (await prisma.community.count({ where: { id: { in: ids }, tenantId, deletedAt: null } })) !== ids.length) throw badRequest("Ada komunitas yang tidak valid.");
  return { roomId: await ensureOnlineRoom(prisma, tenantId), isOnline: true, onlineUrl: sealTemplateUrl(templateId, url), onlineCommunityIds: ids, onlineReminder: b.onlineReminder };
}

async function checkRefs(tenantId: string, b: TemplateInput) {
  if (!b.online) await assertRoomUsable(tenantId, b.roomId!);
  if (b.attendanceCommunityId && !(await prisma.community.count({ where: { id: b.attendanceCommunityId, tenantId, deletedAt: null } }))) throw badRequest("Komunitas tidak valid.");
}

export async function listTemplates(tenantId: string) {
  const rows = await prisma.eventTemplate.findMany({ where: { tenantId, deletedAt: null }, include, orderBy: { name: "asc" } });
  // Ibadah Minggu 1 dan 2 berpasangan: personelnya selalu sama, jadi bisa dibuat sekaligus.
  return rows.map((t) => {
    const pair = rows.find((o) => o.id !== t.id && isSundayPair(t.name, o.name));
    return { ...toDto(t), pair: pair ? { id: pair.id, name: pair.name } : null };
  });
}

/** Kelompok pengurus template (dicek ada); bila kelompok dilepas, izin Penjadwal ikut dikembalikan ke bawaan. Tidak dikirim = tidak diubah. */
async function ownerData(tenantId: string, b: TemplateInput) {
  const out: { ownerGroupId?: string | null; schedulerCanEdit?: boolean } = {};
  if (b.ownerGroupId !== undefined) {
    if (b.ownerGroupId && !(await prisma.meetingGroup.count({ where: { id: b.ownerGroupId, tenantId, deletedAt: null } }))) throw badRequest("Kelompok pengurus tidak valid.");
    out.ownerGroupId = b.ownerGroupId;
    if (!b.ownerGroupId) out.schedulerCanEdit = false;
  }
  if (b.schedulerCanEdit !== undefined && b.ownerGroupId !== null) out.schedulerCanEdit = b.schedulerCanEdit;
  return out;
}

/** Template yang diurus kelompok: hanya Superadmin, atau Penjadwal bila diizinkan, yang boleh mengubah, menghapus, atau membuat jadwalnya. */
function assertTemplateAccess(t: { name: string; ownerGroupId: string | null; schedulerCanEdit: boolean }, actor: AuthUser | undefined) {
  if (!actor || !t.ownerGroupId || t.schedulerCanEdit || isSuperadmin(actor)) return;
  throw forbidden(`Template "${t.name}" diurus kelompok lain. Hanya Superadmin yang bisa mengubahnya.`);
}

/**
 * Warna template berlaku untuk SEMUA acara dari template itu (lampau maupun mendatang), dan sama untuk Ibadah Minggu 1 dan 2:
 * template pasangannya dan acaranya ikut berwarna sama. Warna hanya tampilan, jadi tidak terhalang kunci template.
 */
async function syncColor(tx: Prisma.TransactionClient, tenantId: string, id: string, name: string, colorKey: string | null) {
  const others = await tx.eventTemplate.findMany({ where: { tenantId, deletedAt: null, id: { not: id } }, select: { id: true, name: true } });
  const mates = others.filter((o) => isSundayPair(name, o.name)).map((o) => o.id);
  if (mates.length) await tx.eventTemplate.updateMany({ where: { id: { in: mates } }, data: { colorKey } });
  await tx.event.updateMany({ where: { tenantId, templateId: { in: [id, ...mates] }, deletedAt: null }, data: { colorKey } });
}

export async function createTemplate(tenantId: string, b: TemplateInput) {
  await checkRefs(tenantId, b);
  const slots = await resolveSlots(tenantId, b);
  const old = await prisma.eventTemplate.findFirst({ where: { tenantId, name: b.name } });
  if (old && !old.deletedAt) throw conflict(`Template "${b.name}" sudah ada.`);
  const templateId = old?.id ?? randomUUID(); // id dibuat dulu: tautan online disegel dengan id template
  const data = {
    name: b.name, weekday: b.weekday, recurrence: b.recurrence, ordinal: b.recurrence === "MONTHLY_NTH" ? b.ordinal! : null, skipOrdinals: b.recurrence === "WEEKLY" ? [...new Set(b.skipOrdinals)].sort((x, y) => x - y) : [],
    startTime: b.startTime, durationMin: b.durationMin, attendanceModeDefault: b.attendanceModeDefault, attendanceCommunityId: b.attendanceCommunityId ?? null,
    audienceCommunityIds: await checkAudience(tenantId, b.audienceCommunityIds),
    colorKey: b.colorKey,
    ...(await ownerData(tenantId, b)),
    ...(await onlineData(tenantId, templateId, b, null)),
  };
  const row = await prisma.$transaction(async (tx) => {
    if (old) {
      await tx.eventTemplateSlot.deleteMany({ where: { templateId: old.id } });
      const back = await tx.eventTemplate.update({ where: { id: old.id }, data: { ...data, locked: false, deletedAt: null, slots: { create: slots } }, include });
      await syncColor(tx, tenantId, back.id, back.name, b.colorKey);
      return back;
    }
    const made = await tx.eventTemplate.create({ data: { id: templateId, tenantId, ...data, slots: { create: slots } }, include });
    await syncColor(tx, tenantId, made.id, made.name, b.colorKey);
    return made;
  });
  return toDto(row);
}

/** Ubah template. Acara yang sudah dibuat dari template ini tidak ikut berubah. */
export async function updateTemplate(tenantId: string, id: string, b: TemplateInput, actor?: AuthUser) {
  const cur = await prisma.eventTemplate.findFirst({ where: { id, tenantId, deletedAt: null } });
  if (!cur) throw notFound("Template");
  assertTemplateAccess(cur, actor);
  assertUnlocked(cur);
  await checkRefs(tenantId, b);
  const slots = await resolveSlots(tenantId, b);
  const dup = await prisma.eventTemplate.findFirst({ where: { tenantId, name: b.name, id: { not: id } } });
  if (dup) throw conflict(`Nama template "${b.name}" sudah dipakai.`);
  if (!b.online && cur.isOnline && !b.roomId) throw badRequest("Template tidak lagi online: pilih ruangannya.");
  const onl = await onlineData(tenantId, id, b, cur.onlineUrl); // tautan lama dipertahankan bila tidak diisi ulang
  const audience = await checkAudience(tenantId, b.audienceCommunityIds);
  const row = await prisma.$transaction(async (tx) => {
    await tx.eventTemplateSlot.deleteMany({ where: { templateId: id } });
    const row = await tx.eventTemplate.update({
      where: { id },
      data: {
        name: b.name, weekday: b.weekday, recurrence: b.recurrence, ordinal: b.recurrence === "MONTHLY_NTH" ? b.ordinal! : null, skipOrdinals: b.recurrence === "WEEKLY" ? [...new Set(b.skipOrdinals)].sort((x, y) => x - y) : [],
        startTime: b.startTime, durationMin: b.durationMin, attendanceModeDefault: b.attendanceModeDefault, attendanceCommunityId: b.attendanceCommunityId ?? null,
        audienceCommunityIds: audience,
        colorKey: b.colorKey,
        ...(await ownerData(tenantId, b)),
        ...onl,
        slots: { create: slots },
      },
      include,
    });
    await syncColor(tx, tenantId, row.id, row.name, b.colorKey); // warna hanya tampilan: semua acara dari template ini (dan pasangannya) ikut
    return row;
  });
  return toDto(row);
}

export async function deleteTemplate(tenantId: string, id: string, actor?: AuthUser) {
  const cur = await prisma.eventTemplate.findFirst({ where: { id, tenantId, deletedAt: null } });
  if (!cur) throw notFound("Template");
  assertTemplateAccess(cur, actor);
  assertUnlocked(cur);
  await prisma.eventTemplate.update({ where: { id }, data: { deletedAt: new Date() } });
}

/** Template yang dikunci Superadmin tidak boleh diubah atau dihapus, oleh siapa pun (Superadmin pun harus membuka kuncinya dulu). */
function assertUnlocked(t: { name: string; locked: boolean }) {
  if (t.locked) throw conflict(`Template "${t.name}" dikunci Superadmin, jadi tidak bisa diubah atau dihapus. Salin menjadi template baru bila perlu versi lain.`);
}

/** Kunci atau buka kunci template. Hanya Superadmin. */
export async function setTemplateLock(u: AuthUser, id: string, locked: boolean) {
  if (!isSuperadmin(u)) throw forbidden("Hanya Superadmin yang boleh mengunci atau membuka kunci template.");
  const cur = await prisma.eventTemplate.findFirst({ where: { id, tenantId: u.tenantId, deletedAt: null } });
  if (!cur) throw notFound("Template");
  const row = await prisma.eventTemplate.update({ where: { id }, data: { locked }, include });
  return toDto(row);
}

export const generateBody = z
  .object({ from: z.string().regex(DATE_RE), to: z.string().regex(DATE_RE), ignorePattern: z.boolean().optional(), withPair: z.boolean().optional() })
  .superRefine((v, ctx) => {
    if (v.ignorePattern && v.from !== v.to) ctx.addIssue({ code: "custom", path: ["ignorePattern"], message: "Di luar pola hanya untuk satu tanggal." });
    if (v.to < v.from) ctx.addIssue({ code: "custom", path: ["to"], message: "Tanggal akhir harus setelah tanggal awal." });
    const days = (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000;
    if (days > 366) ctx.addIssue({ code: "custom", path: ["to"], message: "Maksimal rentang 1 tahun." });
  });

const DAY_NAMES = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const ORD = (n: number | null) => (n === 5 ? "terakhir" : `ke-${n}`);
export const patternText = (t: { weekday: number; recurrence: string; ordinal: number | null; skipOrdinals?: number[] | null }) =>
  t.recurrence === "MONTHLY_NTH"
    ? `hari ${DAY_NAMES[t.weekday]} ${ORD(t.ordinal)} setiap bulan`
    : `setiap hari ${DAY_NAMES[t.weekday]}${t.skipOrdinals?.length ? `, kecuali minggu ${[...t.skipOrdinals].sort((a, b) => a - b).map((n) => (n === 5 ? "yang terakhir" : `ke-${n}`)).join(" dan ")} tiap bulan` : ""}`;
const longDate = (iso: string) => new Intl.DateTimeFormat("id-ID", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(`${iso}T00:00:00Z`));

/**
 * Buat acara DRAFT dari template untuk setiap tanggal yang cocok pola. Kursi dibuat kosong.
 * Tanggal yang sudah punya acara dari template ini dilewati; tanggal yang ruangannya bentrok dilewati dan dilaporkan.
 */
export type TplWithSlots = Prisma.EventTemplateGetPayload<{ include: { slots: { include: { ministry: true } } } }>;
export type Created = { id: string; number: string; date: string };
type Skipped = { date: string; reason: string };

/** Buat satu acara DRAFT dari template pada satu tanggal. Mengembalikan acara yang dibuat, atau alasan dilewati. */
export async function createOnDate(u: AuthUser, t: TplWithSlots, iso: string): Promise<{ created?: Created; skipped?: Skipped }> {
  const teamIds = [...new Set(t.slots.map((s) => s.ministry.teamTypeId))];
  const startsAt = zonedToUtc(iso, t.startTime);
  const endsAt = addMinutes(startsAt, t.durationMin);

  const dup = await prisma.event.findFirst({ where: { tenantId: u.tenantId, templateId: t.id, startsAt, deletedAt: null }, select: { status: true, number: true } });
  if (dup) {
    return { skipped: { date: iso, reason: dup.status === "CANCELLED" ? `Acara dari template ini sudah ada tetapi dibatalkan (${dup.number}). Buka acaranya di Jadwal acara lalu pilih "Aktifkan kembali".` : "Acara dari template ini sudah ada." } };
  }
  try {
    if (!t.isOnline) {
      const busy = await roomConflict(u.tenantId, t.roomId, startsAt, endsAt);
      if (busy) throw conflict(`Ruangan sudah dipakai: ${busy.join("; ")}.`);
    }
    const number = await nextDocNumber(u.tenantId, "EV", startsAt);
    // acara online: tautan template disegel ulang dengan id acara yang baru
    const eventId = randomUUID();
    const online = t.isOnline && t.onlineUrl
      ? { isOnline: true, onlineUrl: sealOnlineUrl(eventId, openTemplateUrl(t.id, t.onlineUrl)), onlineCommunityIds: t.onlineCommunityIds, onlineReminder: t.onlineReminder }
      : {};
    const ev = await translateOverlap(() =>
      prisma.$transaction(async (tx) => {
        const e = await tx.event.create({
          data: {
            id: eventId, ...online,
            tenantId: u.tenantId, number, templateId: t.id, title: t.name, startsAt, endsAt, roomId: t.roomId, status: "DRAFT",
            attendanceMode: t.attendanceModeDefault, createdById: u.userId, audienceCommunityIds: t.audienceCommunityIds, colorKey: t.colorKey,
            teams: { create: teamIds.map((teamTypeId) => ({ teamTypeId })) },
            assignments: {
              create: t.slots.map((s, i) => ({ tenantId: u.tenantId, teamTypeId: s.ministry.teamTypeId, ministryId: s.ministryId, slotNo: s.slotNo, rehearsalRequired: s.rehearsalRequired, sortOrder: i })),
            },
          },
        });
        if (!t.isOnline) await bookRoom(tx, { tenantId: u.tenantId, roomId: t.roomId, startsAt, endsAt, sourceType: "EVENT", sourceId: e.id });
        return e;
      }),
    );
    return { created: { id: ev.id, number: ev.number, date: iso } };
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) return { skipped: { date: iso, reason: e.message } };
    throw e;
  }
}

/**
 * Buat acara DRAFT dari template untuk setiap tanggal yang cocok pola. Kursi dibuat kosong.
 * Tanggal yang sudah punya acara dari template ini dilewati; tanggal yang ruangannya bentrok dilewati dan dilaporkan.
 * `withPair`: untuk Ibadah Minggu 1 / 2, buat juga acara pasangannya di tanggal yang sama (di luar pola, karena harinya sudah pasti sama).
 */
export async function generateFromTemplate(u: AuthUser, templateId: string, range: z.infer<typeof generateBody>) {
  const t = await prisma.eventTemplate.findFirst({ where: { id: templateId, tenantId: u.tenantId, deletedAt: null }, include: { slots: { include: { ministry: true } } } });
  if (!t) throw notFound("Template");
  assertTemplateAccess(t, u);
  if (!t.isOnline) await assertRoomUsable(u.tenantId, t.roomId);

  const created: Created[] = [];
  const skipped: Skipped[] = [];
  const dates: string[] = [];
  let matched = 0;

  for (const d of eachDate(range.from, range.to)) {
    if (!range.ignorePattern && !matchesPattern(t, d)) continue;
    matched++;
    dates.push(d.iso);
    const r = await createOnDate(u, t, d.iso);
    if (r.created) created.push(r.created);
    if (r.skipped) skipped.push(r.skipped);
  }

  let pair: { template: string; created: Created[]; skipped: Skipped[] } | undefined;
  if (range.withPair && dates.length) {
    const all = await prisma.eventTemplate.findMany({ where: { tenantId: u.tenantId, deletedAt: null }, include: { slots: { include: { ministry: true } } } });
    const other = all.find((o) => o.id !== t.id && isSundayPair(t.name, o.name));
    if (other) {
      if (!other.isOnline) await assertRoomUsable(u.tenantId, other.roomId);
      pair = { template: other.name, created: [], skipped: [] };
      for (const iso of dates) {
        const r = await createOnDate(u, other, iso);
        if (r.created) pair.created.push(r.created);
        if (r.skipped) pair.skipped.push(r.skipped);
      }
    }
  }

  // Tidak ada tanggal yang cocok: jelaskan alasannya dan tawarkan tanggal terdekat yang cocok.
  let mismatch: { message: string; suggestions: string[] } | undefined;
  if (matched === 0) {
    const suggestions: string[] = [];
    const horizon = new Date(Date.parse(`${range.from}T00:00:00Z`) + 400 * 86_400_000).toISOString().slice(0, 10);
    for (const d of eachDate(range.from, horizon)) {
      if (matchesPattern(t, d)) suggestions.push(d.iso);
      if (suggestions.length === 3) break;
    }
    const single = range.from === range.to;
    mismatch = {
      message: single
        ? `${longDate(range.from)} bukan hari yang sesuai: template "${t.name}" berlaku untuk ${patternText(t)}, jadi tidak ada jadwal yang dibuat.`
        : `Tidak ada tanggal pada rentang ini yang sesuai pola template "${t.name}" (${patternText(t)}), jadi tidak ada jadwal yang dibuat.`,
      suggestions,
    };
  }
  return { template: t.name, created, skipped, mismatch, pattern: patternText(t), pair };
}
