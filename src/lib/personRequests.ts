import { Prisma } from "@prisma/client";
import { adminHolderUserIds, TKI_ADMIN_KINDS } from "./groupTeamAdmin";
import { z } from "zod";
import { prisma } from "./prisma";
import { ApiError, badRequest, conflict, notFound } from "./errors";
import { nameKey } from "./names";
import { normName } from "./teamFormats";
import { audit } from "./audit";
import { afterResponse, notifyUsers } from "./notify";
import { checkDuplicate, checkRefs, cleanAliases, createPerson, personBody, type PersonInput } from "./persons";
import { requireManagePeople, requirePermission, type AuthUser } from "./rbac";
import { dayLong } from "./ui";
import { fillSeatsAfterApproval, type FillResult } from "./personRequestFill";

/**
 * Pengajuan orang baru dari unggahan jadwal tim.
 *
 * Nama di file jadwal yang belum ada di data jemaat tidak langsung dibuat: Penjadwal mengisi datanya (seperti di Orang & pelayanan),
 * lalu data itu menunggu di sini. Hanya Admin Jemaat atau Superadmin yang bisa menyetujui (data baru masuk ke tabel Person) atau menolak.
 * Penjadwal diberi tahu hasilnya, lengkap dengan siapa yang mengajukan dan kapan.
 */

export const slotBody = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), label: z.string().trim().min(1).max(60),
  // kursi yang dikosongkan menunggu persetujuan; dipakai untuk mengisinya otomatis setelah disetujui
  ministryId: z.string().uuid().nullish(), ministry: z.string().trim().max(60).nullish(), slotNo: z.number().int().min(1).max(20).nullish(), service: z.union([z.literal(1), z.literal(2)]).nullish(),
});
export type Slot = z.infer<typeof slotBody>;

export const submitBody = z.object({
  rawName: z.string().trim().min(1).max(60), // ejaan di file jadwal
  source: z.string().trim().min(1).max(80), // mis. "Jadwal EBM 2027"
  slots: z.array(slotBody).max(80).default([]), // tempat nama itu muncul di file
  data: personBody,
});
export type SubmitBody = z.infer<typeof submitBody>;

export const approveBody = z.object({
  data: personBody.optional(), // isian yang sudah diperiksa atau diubah peninjau; kosong = pakai isian pengaju
});
export const rejectBody = z.object({ reason: z.string().trim().max(200).optional() });
export const listQuery = z.object({ status: z.enum(["PENDING", "APPROVED", "REJECTED", "ALL"]).default("PENDING") });

const pendingKeyOf = (tenantId: string, rawKey: string) => `${tenantId}:${rawKey}`;

type Row = Prisma.PersonRequestGetPayload<object>;

const parseData = (v: Prisma.JsonValue): PersonInput => personBody.parse(v);
const parseSlots = (v: Prisma.JsonValue): Slot[] => z.array(slotBody).catch([]).parse(v);

/** Nama tampil akun: nama orangnya, atau emailnya bila akun tanpa data orang. */
async function userNames(ids: (string | null)[]): Promise<Map<string, string>> {
  const uniq = [...new Set(ids.filter((x): x is string => !!x))];
  if (!uniq.length) return new Map();
  const us = await prisma.user.findMany({ where: { id: { in: uniq } }, select: { id: true, email: true, person: { select: { name: true } } } });
  return new Map(us.map((x) => [x.id, x.person?.name ?? x.email]));
}

async function toDtos(tenantId: string, rows: Row[]) {
  const datas = rows.map((r) => parseData(r.data));
  const minIds = [...new Set(datas.flatMap((d) => d.ministryIds))];
  const [names, ministries] = await Promise.all([
    userNames(rows.flatMap((r) => [r.requestedById, r.decidedById])),
    minIds.length ? prisma.ministry.findMany({ where: { tenantId, id: { in: minIds } }, select: { id: true, name: true, teamType: { select: { name: true } } } }) : [],
  ]);
  const min = new Map(ministries.map((m) => [m.id, { id: m.id, name: m.name, teamName: m.teamType.name }]));
  return rows.map((r, i) => ({
    id: r.id, rawName: r.rawName, source: r.source, status: r.status as "PENDING" | "APPROVED" | "REJECTED",
    data: datas[i]!, slots: parseSlots(r.slots),
    ministries: datas[i]!.ministryIds.flatMap((id) => (min.get(id) ? [min.get(id)!] : [])),
    requestedBy: names.get(r.requestedById) ?? "Akun yang sudah dihapus", requestedAt: r.createdAt.toISOString(),
    decidedBy: r.decidedById ? names.get(r.decidedById) ?? null : null, decidedAt: r.decidedAt?.toISOString() ?? null,
    rejectReason: r.rejectReason, personId: r.personId,
  }));
}
export type PersonRequestDto = Awaited<ReturnType<typeof toDtos>>[number];

/** Akun aktif yang berhak memutuskan pengajuan: Admin Jemaat dan Superadmin (izin person.manage). `except` = pelaku sendiri. */
async function reviewerUserIds(tenantId: string, except?: string): Promise<string[]> {
  const us = await prisma.user.findMany({
    where: { tenantId, isActive: true, deletedAt: null, ...(except ? { id: { not: except } } : {}), roles: { some: { role: { OR: [{ code: "ADMIN_JEMAAT" }, { isSuperadmin: true }] } } } },
    select: { id: true },
  });
  return us.map((x) => x.id);
}

/** Semua Penjadwal aktif dan pemegang jabatan Admin Tim Usher/PAW, ditambah pengaju (bisa Admin Tim yang mengunggah jadwal timnya). */
async function schedulerUserIds(tenantId: string, requesterId: string, except?: string): Promise<string[]> {
  const us = await prisma.user.findMany({ where: { tenantId, isActive: true, deletedAt: null, roles: { some: { role: { code: "PENJADWAL" } } } }, select: { id: true } });
  const holders = await adminHolderUserIds(tenantId, TKI_ADMIN_KINDS);
  return [...new Set([requesterId, ...us.map((x) => x.id), ...holders])].filter((id) => id !== except);
}

/** Kalimat hasil pengisian otomatis kursi, untuk notifikasi ke penjadwal. */
function fillText(f?: FillResult): string {
  if (!f || (f.filled === 0 && f.skipped.length === 0)) return "Tidak ada kursi yang perlu diisi; namanya sudah otomatis cocok untuk unggahan berikutnya.";
  const done = f.filled ? `${f.filled} kursi sudah terisi otomatis.` : "Belum ada kursi yang terisi otomatis.";
  if (!f.skipped.length) return done;
  const why = [...new Set(f.skipped.map((x) => x.reason))].slice(0, 3).join("; ");
  return `${done} ${f.skipped.length} kursi dilewati (${why}). Unggah ulang file jadwalnya untuk melengkapi; namanya sudah otomatis cocok.`;
}

const slotText = (slots: Slot[]) => (slots.length ? `, mis. ${dayLong(`${slots[0]!.date}T12:00:00+07:00`)}` : "");

/** Nama yang sudah diajukan muncul lagi di unggahan lain: kursi barunya ditambahkan ke pengajuan yang menunggu, supaya ikut terisi saat disetujui. */
async function mergeSlots(prior: Row, incoming: Slot[]): Promise<Row> {
  const have = parseSlots(prior.slots);
  const key = (s: Slot) => `${s.date}|${(s.ministry ?? s.label).toLowerCase()}|${s.slotNo ?? 1}|${s.service ?? 0}`;
  const seen = new Set(have.map(key));
  const add = incoming.filter((s) => !seen.has(key(s)));
  if (!add.length) return prior;
  return prisma.personRequest.update({ where: { id: prior.id }, data: { slots: [...have, ...add].slice(0, 200) } });
}

/** Penjadwal mengajukan orang baru. Satu nama hanya punya satu pengajuan terbuka: bila sudah ada, yang lama dikembalikan (`existing`). */
export async function submitPersonRequest(u: AuthUser, b: SubmitBody) {
  requirePermission(u, "assignment.write"); // Penjadwal, dan Admin Tim yang mengunggah jadwal timnya
  const rawKey = normName(b.rawName);
  if (!rawKey) throw badRequest("Nama tidak valid.");
  const pendingKey = pendingKeyOf(u.tenantId, rawKey);

  const prior = await prisma.personRequest.findUnique({ where: { pendingKey } });
  if (prior) return { existing: true as const, request: (await toDtos(u.tenantId, [await mergeSlots(prior, b.slots)]))[0]! };

  const data = personBody.parse(b.data);
  await checkRefs(u.tenantId, data);
  await checkDuplicate(u.tenantId, nameKey(data.name), data); // sudah ada orang bernama sama: pilih orangnya, atau kirim confirmDuplicate

  let row: Row;
  try {
    row = await prisma.personRequest.create({
      data: { tenantId: u.tenantId, rawName: b.rawName, rawKey, data: data as unknown as Prisma.InputJsonValue, slots: b.slots, source: b.source, requestedById: u.userId, pendingKey },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") { // dua penjadwal mengajukan nama yang sama bersamaan
      const again = await prisma.personRequest.findUnique({ where: { pendingKey } });
      if (again) return { existing: true as const, request: (await toDtos(u.tenantId, [await mergeSlots(again, b.slots)]))[0]! };
    }
    throw e;
  }
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "person.request.submit", entity: "PersonRequest", entityId: row.id, payload: { name: b.rawName, source: b.source } });

  const dto = (await toDtos(u.tenantId, [row]))[0]!;
  afterResponse(async () => {
    const users = await reviewerUserIds(u.tenantId, u.userId);
    const what = dto.ministries.length ? ` (${dto.ministries.map((m) => m.name).join(", ")})` : "";
    await notifyUsers(u.tenantId, users, {
      kind: "ORANG_BARU_DIAJUKAN", dedupeKey: `orangbaru:${row.id}`, url: "/orang?tab=pengajuan",
      title: "Pengajuan orang baru dari jadwal",
      body: `${dto.requestedBy} mengajukan ${data.name}${what} dari ${b.source}. Periksa datanya, lalu setujui atau tolak.`,
    });
  });
  return { existing: false as const, request: dto };
}

/** Daftar pengajuan untuk peninjau (Admin Jemaat, Superadmin). Yang menunggu terlama di atas; yang sudah diputuskan terbaru di atas. */
export async function listPersonRequests(u: AuthUser, status: "PENDING" | "APPROVED" | "REJECTED" | "ALL") {
  requireManagePeople(u);
  const where: Prisma.PersonRequestWhereInput = { tenantId: u.tenantId, ...(status !== "ALL" ? { status } : {}) };
  const [rows, pending] = await Promise.all([
    prisma.personRequest.findMany({ where, orderBy: { createdAt: status === "PENDING" ? "asc" : "desc" }, take: 200 }),
    pendingPersonRequests(u.tenantId),
  ]);
  return { items: await toDtos(u.tenantId, rows), pending };
}

export const pendingPersonRequests = (tenantId: string) => prisma.personRequest.count({ where: { tenantId, status: "PENDING" } });

/** Pengajuan terbuka untuk nama-nama di file (kunci normName), untuk ditampilkan di langkah Cocokkan nama. */
export async function pendingByRawKey(tenantId: string, keys: string[]) {
  if (!keys.length) return new Map<string, { id: string; by: string; at: string }>();
  const rows = await prisma.personRequest.findMany({ where: { tenantId, status: "PENDING", rawKey: { in: keys } } });
  const names = await userNames(rows.map((r) => r.requestedById));
  return new Map(rows.map((r) => [r.rawKey, { id: r.id, by: names.get(r.requestedById) ?? "Akun yang sudah dihapus", at: r.createdAt.toISOString() }]));
}

async function claim(u: AuthUser, id: string, status: "APPROVED" | "REJECTED", extra: Prisma.PersonRequestUpdateManyMutationInput = {}) {
  const res = await prisma.personRequest.updateMany({ where: { id, tenantId: u.tenantId, status: "PENDING" }, data: { status, decidedAt: new Date(), decidedById: u.userId, pendingKey: null, ...extra } });
  if (res.count !== 1) {
    if (!(await prisma.personRequest.count({ where: { id, tenantId: u.tenantId } }))) throw notFound("Pengajuan");
    throw conflict("Pengajuan ini sudah diputuskan.");
  }
  return prisma.personRequest.findUniqueOrThrow({ where: { id } });
}

/** Kembalikan ke antrean bila penyimpanan orangnya gagal, supaya peninjau bisa memperbaiki isiannya. */
async function unclaim(r: Row) {
  await prisma.personRequest.update({ where: { id: r.id }, data: { status: "PENDING", decidedAt: null, decidedById: null, personId: null, rejectReason: null, pendingKey: pendingKeyOf(r.tenantId, r.rawKey) } })
    .catch(() => prisma.personRequest.update({ where: { id: r.id }, data: { status: "REJECTED", rejectReason: "Gagal diproses; ajukan ulang." } }));
}

/** Kabar ke semua Penjadwal dan pengaju: siapa yang mengajukan, tanggalnya, dan hasilnya. */
function notifyDecision(u: AuthUser, r: Row, outcome: "APPROVED" | "REJECTED", displayName: string, reviewer: string, fill?: FillResult) {
  afterResponse(async () => {
    const users = await schedulerUserIds(u.tenantId, r.requestedById, u.userId);
    const by = (await userNames([r.requestedById])).get(r.requestedById) ?? "Penjadwal";
    const when = dayLong(r.createdAt);
    const slots = parseSlots(r.slots);
    const ok = outcome === "APPROVED";
    await notifyUsers(u.tenantId, users, {
      kind: "ORANG_BARU_DIPUTUSKAN", dedupeKey: `orangbaru:${r.id}:${outcome}`, url: "/jadwal",
      title: ok ? `${displayName} sudah terdaftar` : `${displayName} tidak disetujui`,
      body: ok
        ? `${reviewer} menyetujui ${displayName} sebagai orang baru. Diajukan oleh ${by}, ${when}, dari ${r.source}${slotText(slots)}. ${fillText(fill)}`
        : `${reviewer} tidak menyetujui ${displayName}${r.rejectReason ? `: ${r.rejectReason}` : ""}. Diajukan oleh ${by}, ${when}, dari ${r.source}. Kursinya tetap kosong; pilih orang yang sudah ada, atau ajukan lagi dengan data yang benar.`,
    });
  });
}

/** Setujui: orang dibuat di data jemaat (dengan isian pengaju atau yang sudah diperiksa peninjau), dan ejaan di file jadwal disimpan sebagai ejaan lain supaya unggahan berikutnya cocok sendiri. */
export async function approvePersonRequest(u: AuthUser, id: string, b: z.infer<typeof approveBody>) {
  requireManagePeople(u);
  const r = await claim(u, id, "APPROVED");
  try {
    // konfirmasi nama kembar hanya dari peninjau sendiri, bukan terbawa dari isian pengaju
    const data: PersonInput = { ...(b.data ?? parseData(r.data)), confirmDuplicate: b.data?.confirmDuplicate };
    const person = await createPerson(u, { ...data, aliases: cleanAliases([...(data.aliases ?? []), r.rawKey]) });
    await prisma.personRequest.update({ where: { id }, data: { personId: person.id, data: { ...data, confirmDuplicate: undefined } as unknown as Prisma.InputJsonValue } });
    // kursi yang dikosongkan menunggu persetujuan diisi sekarang; kegagalan di sini tidak membatalkan persetujuan
    const fill = await fillSeatsAfterApproval(r.requestedById, u.tenantId, person.id, parseSlots(r.slots)).catch((e): FillResult => { console.error("[personRequest.fill]", e); return { filled: 0, skipped: [] }; });
    await audit({ tenantId: u.tenantId, userId: u.userId, action: "person.request.approve", entity: "PersonRequest", entityId: id, payload: { name: person.name, personId: person.id, requestedBy: r.requestedById, seatsFilled: fill.filled, seatsSkipped: fill.skipped.length } });
    const me = (await userNames([u.userId])).get(u.userId) ?? "Admin";
    notifyDecision(u, r, "APPROVED", person.name, me, fill);
    return { id, personId: person.id, name: person.name, seatsFilled: fill.filled, seatsSkipped: fill.skipped.length };
  } catch (e) {
    await unclaim(r);
    throw e;
  }
}

export async function rejectPersonRequest(u: AuthUser, id: string, b: z.infer<typeof rejectBody>) {
  requireManagePeople(u);
  const r = await claim(u, id, "REJECTED", { rejectReason: b.reason || null });
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "person.request.reject", entity: "PersonRequest", entityId: id, reason: b.reason || null, payload: { name: r.rawName, requestedBy: r.requestedById } });
  const me = (await userNames([u.userId])).get(u.userId) ?? "Admin";
  notifyDecision(u, r, "REJECTED", parseData(r.data).name, me);
  return { id };
}

/** Setujui semua yang menunggu, satu per satu. Yang gagal (mis. nama kembar) tetap menunggu dan dilaporkan. */
export async function approveAllPersonRequests(u: AuthUser) {
  requireManagePeople(u);
  const rows = await prisma.personRequest.findMany({ where: { tenantId: u.tenantId, status: "PENDING" }, orderBy: { createdAt: "asc" }, select: { id: true, rawName: true }, take: 100 });
  const approved: string[] = [];
  let seatsFilled = 0;
  let seatsSkipped = 0;
  const failed: { id: string; name: string; message: string }[] = [];
  for (const r of rows) {
    try { const x = await approvePersonRequest(u, r.id, {}); approved.push(x.name); seatsFilled += x.seatsFilled; seatsSkipped += x.seatsSkipped; }
    catch (e) { failed.push({ id: r.id, name: r.rawName, message: e instanceof ApiError ? e.message : "Gagal disimpan." }); }
  }
  return { approved, failed, seatsFilled, seatsSkipped };
}
