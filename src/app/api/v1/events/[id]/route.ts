import { NextResponse } from "next/server";
import { diffEvent } from "@/lib/eventDiff";
import { handle, notFound } from "@/lib/errors";
import { requireEventUser } from "@/lib/committee";
import { can, requirePermission } from "@/lib/rbac";
import { canSeeDrafts } from "@/lib/calendar";
import { attendanceBrief, eventUpdateBody, getEvent, updateEvent } from "@/lib/events";
import { audit } from "@/lib/audit";
import { attendanceWriteBlock } from "@/lib/eventStatusFlow";
import { getSetlist } from "@/lib/setlist";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireEventUser(req, (await params).id);
  requirePermission(u, "calendar.read");
  const e = await getEvent(u.tenantId, (await params).id, u);
  if (e.status === "DRAFT" && !canSeeDrafts(u)) throw notFound("Acara"); // draf belum untuk umum
  // jumlah kehadiran (hanya angka, tanpa nama) tampil untuk semua yang bisa melihat acara terbit
  const attendance = e.status === "PUBLISHED" ? await attendanceBrief(e.id) : null;
  // attendanceOpen: boleh mengisi/mengubah kehadiran sekarang (acara terbit + aturan tanggal); hanya relevan bagi yang boleh mencatat atau mengatur acara
  const canWrite = can(u, "attendance.write") || can(u, "event.write");
  const attendanceOpen = canWrite && e.status === "PUBLISHED" && attendanceWriteBlock(new Date(e.startsAt), !!attendance) === null;
  // daftar lagu: hanya pelayan acara ini dan Penjadwal yang mendapatkannya (selain itu null)
  const songs = await getSetlist(u, e.id);
  return NextResponse.json({ ...e, attendance, attendanceOpen, songs });
});

export const PATCH = handle(async (req: Request, { params }: Ctx) => {
  const u = await requireEventUser(req, (await params).id);
  requirePermission(u, "event.write");
  const { id } = await params;
  const body = eventUpdateBody.parse(await req.json());
  const before = await getEvent(u.tenantId, id, u);
  const e = await updateEvent(u, id, body);
  await audit({ tenantId: u.tenantId, userId: u.userId, action: "event.update", entity: "Event", entityId: id, payload: { changes: diffEvent(before, e) } });
  return NextResponse.json(e);
});
