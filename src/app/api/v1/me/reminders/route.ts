import { NextResponse } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { attendanceBody, draftBody, getMyReminders, setAttendanceReminder, setDraftReminder } from "@/lib/reminderSettings";

/** Pengingat terjadwal yang boleh diatur akun ini: isi kehadiran (Superadmin) dan acara belum terbit (anggota kelompok pengurus acara). */
export const GET = handle(async (req: Request) => {
  const u = await requireUser(req);
  return NextResponse.json(await getMyReminders(u));
});

const body = z.object({ kind: z.enum(["attendance", "draft"]) }).and(z.object({ on: z.boolean(), day: z.number().int(), time: z.string() }));

export const PUT = handle(async (req: Request) => {
  const u = await requireUser(req);
  const b = body.parse(await req.json());
  if (b.kind === "attendance") return NextResponse.json(await setAttendanceReminder(u, attendanceBody.parse(b)));
  return NextResponse.json(await setDraftReminder(u, draftBody.parse(b)));
});
