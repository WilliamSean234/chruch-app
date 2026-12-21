import { z } from "zod";
import { prisma } from "./prisma";
import { forbidden } from "./errors";
import { isSuperadmin, type AuthUser } from "./rbac";
import { ownedTemplateIds } from "./committee";
import { TIME_RE } from "./time";
import { MAX_NUDGE_DATE } from "./nudgeRules";

const time = z.string().regex(TIME_RE, "Jam tidak valid");

/** Pengingat isi kehadiran: hanya Superadmin yang mengatur (Penjadwal biasa banyak, jadi tidak diberi akses). */
export const attendanceBody = z.object({ on: z.boolean(), day: z.number().int().min(0).max(6), time });
/** Pengingat acara belum terbit: diatur tiap anggota kelompok pengurus acara untuk dirinya sendiri. */
export const draftBody = z.object({ on: z.boolean(), day: z.number().int().min(1).max(MAX_NUDGE_DATE), time });

/** Pengaturan yang boleh dilihat dan diubah akun ini; bagian yang tidak berhak bernilai null (tidak ditampilkan). */
export async function getMyReminders(u: AuthUser) {
  const [tenant, me, owned] = await Promise.all([
    isSuperadmin(u) ? prisma.tenant.findUnique({ where: { id: u.tenantId }, select: { attendanceNudgeOn: true, attendanceNudgeDay: true, attendanceNudgeTime: true } }) : null,
    prisma.user.findUnique({ where: { id: u.userId }, select: { draftNudgeOn: true, draftNudgeDay: true, draftNudgeTime: true } }),
    ownedTemplateIds(u),
  ]);
  return {
    attendance: tenant ? { on: tenant.attendanceNudgeOn, day: tenant.attendanceNudgeDay, time: tenant.attendanceNudgeTime } : null,
    draft: owned.length && me ? { on: me.draftNudgeOn, day: me.draftNudgeDay, time: me.draftNudgeTime } : null,
  };
}

export async function setAttendanceReminder(u: AuthUser, b: z.infer<typeof attendanceBody>) {
  if (!isSuperadmin(u)) throw forbidden("Hanya Superadmin yang bisa mengatur pengingat kehadiran.");
  await prisma.tenant.update({ where: { id: u.tenantId }, data: { attendanceNudgeOn: b.on, attendanceNudgeDay: b.day, attendanceNudgeTime: b.time } });
  return b;
}

export async function setDraftReminder(u: AuthUser, b: z.infer<typeof draftBody>) {
  if (!(await ownedTemplateIds(u)).length) throw forbidden("Pengingat ini untuk anggota kelompok yang berhak menjadwalkan acara.");
  await prisma.user.update({ where: { id: u.userId }, data: { draftNudgeOn: b.on, draftNudgeDay: b.day, draftNudgeTime: b.time } });
  return b;
}
