import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { badRequest } from "./errors";
import { cleanVenue, venueProblem } from "./venueRules";

/**
 * Acara di luar gedung gereja (mis. Natal di gedung lain). Tempatnya disimpan sebagai "ruangan" bertanda Room.isExternal, satu baris
 * per nama tempat, jadi nama tempat tampil di semua layar yang menampilkan ruangan. Ruangan ini tidak muncul di daftar ruangan gereja,
 * tidak memakai pemesanan, dan tidak bisa bentrok. Nama yang sama dengan ruangan gereja ditolak supaya tidak tertukar.
 */
type Db = Prisma.TransactionClient | typeof prisma;

export async function ensureExternalRoom(db: Db, tenantId: string, rawName: string): Promise<string> {
  const problem = venueProblem(rawName);
  if (problem) throw badRequest(problem);
  const name = cleanVenue(rawName);
  const found = await db.room.findFirst({ where: { tenantId, name: { equals: name, mode: "insensitive" } }, select: { id: true, isExternal: true, deletedAt: true } });
  if (found) {
    if (!found.isExternal) throw badRequest(`"${name}" sudah dipakai sebagai nama ruangan gereja. Pakai nama tempat yang lain.`);
    if (found.deletedAt) await db.room.update({ where: { id: found.id }, data: { deletedAt: null } });
    return found.id;
  }
  return (await db.room.create({ data: { tenantId, name, isExternal: true, isActive: true } })).id;
}

/** Nama tempat di luar gereja yang pernah dipakai (untuk saran ketikan), terbaru dulu. */
export async function listVenues(tenantId: string): Promise<string[]> {
  const rows = await prisma.room.findMany({ where: { tenantId, isExternal: true, deletedAt: null }, orderBy: { name: "asc" }, select: { name: true } });
  return rows.map((r) => r.name);
}
