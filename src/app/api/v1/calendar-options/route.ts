import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { requirePermission } from "@/lib/rbac";
import { calendarEventOptions } from "@/lib/calendar";

/** Pilihan filter "Acara" di kalender: kelompok acara beserta tanggal-tanggalnya (dan tanggal mulai latihan). */
export const GET = handle(async (req: Request) => {
  const u = await requireUser(req);
  requirePermission(u, "calendar.read");
  return NextResponse.json({ groups: await calendarEventOptions(u) });
});
