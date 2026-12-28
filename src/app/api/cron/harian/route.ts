import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { pruneNotificationLog, remindAttendance, remindAttendanceStaff, remindNewViolations, remindSetlistProposals, remindTomorrowMeetings, remindTomorrowOnline, remindTomorrowStaff, safely } from "@/lib/notifyJobs";
import { remindTomorrowRoomLoans } from "@/lib/notifyRoom";
import { pruneTransientData } from "@/lib/housekeeping";
import { retireAdminTimRole } from "@/lib/adminTimRetire";
import { retirePenjadwalRole } from "@/lib/penjadwalRetire";
import { cronGuard } from "../auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Cron harian (sekitar 17.00 WIB): pengingat H-1 (pelayan, rapat, ibadah online, peminjaman ruangan), kehadiran belum diisi (Penjadwal dan Petugas Absen), dan pelanggaran aturan baru; lalu membersihkan catatan notifikasi dan data sementara yang sudah lama. */
export async function GET(req: Request) {
  const denied = cronGuard(req);
  if (denied) return denied;
  const tenants = await prisma.tenant.findMany({ where: { deletedAt: null }, select: { id: true } });
  const out: Record<string, unknown> = {};
  for (const t of tenants) {
    out[t.id] = {
      pelayanH1: await safely("pelayanH1", () => remindTomorrowStaff(t.id)),
      onlineH1: await safely("onlineH1", () => remindTomorrowOnline(t.id)),
      rapatH1: await safely("rapatH1", () => remindTomorrowMeetings(t.id)),
      kehadiran: await safely("kehadiran", () => remindAttendance(t.id)),
      kehadiranPetugas: await safely("kehadiranPetugas", () => remindAttendanceStaff(t.id)),
      ruanganH1: await safely("ruanganH1", () => remindTomorrowRoomLoans(t.id)),
      usulanLagu: await safely("usulanLagu", () => remindSetlistProposals(t.id)),
      aturan: await safely("aturan", () => remindNewViolations(t.id)),
      bersihLog: await safely("bersihLog", () => pruneNotificationLog(t.id)),
      bersihData: await safely("bersihData", () => pruneTransientData(t.id)),
      cabutPenjadwal: await safely("cabutPenjadwal", () => retirePenjadwalRole(t.id)),
      cabutAdminTim: await safely("cabutAdminTim", () => retireAdminTimRole(t.id)),
    };
  }
  return NextResponse.json({ ok: true, hasil: out });
}
