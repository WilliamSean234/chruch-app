import { redirect } from "next/navigation";
import AppShell, { currentUser } from "@/components/AppShell";
import AttendanceExport from "@/components/jadwal/AttendanceExport";
import { reportEventNames, reportScope } from "@/lib/attendanceReport";

/** Ekspor jumlah kehadiran ke Excel: Penjadwal dan Superadmin untuk semua acara, anggota kelompok pengurus hanya untuk acara kelompoknya. */
export default async function KehadiranPage() {
  const u = await currentUser();
  if (!(await reportScope(u))) redirect("/jadwal");
  const events = await reportEventNames(u);
  return (
    <AppShell active="jadwal" title="Kehadiran acara" subtitle="Unduh rekap jumlah kehadiran per acara" back={{ href: "/jadwal", label: "Jadwal acara" }}>
      <AttendanceExport events={events} />
    </AppShell>
  );
}
