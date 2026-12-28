import AppShell, { currentUser } from "@/components/AppShell";
import CalendarAdd from "@/components/calendar/CalendarAdd";
import CalendarView from "@/components/calendar/CalendarView";
import { can, teamScope } from "@/lib/rbac";
import { ownedEventIds, ownedTemplateIds } from "@/lib/committee";

export default async function KalenderPage() {
  const u = await currentUser();
  // Rapat yang tampil di kalender ditentukan per rapat oleh server: khusus anggota kelompok, atau semua orang (lihat meetingViewer).
  const canSeeMeetings = true;
  const ownedEvents = await ownedEventIds(u); // acara dari template yang diurus kelompok akun ini
  const canCreate = can(u, "event.write") || (await ownedTemplateIds(u)).length > 0;
  return (
    <AppShell
      active="kalender" title="Kalender pelayanan" subtitle="Semua jadwal pelayanan dalam satu tampilan"
      actions={canCreate ? <CalendarAdd /> : null}
    >
      <CalendarView
        ownedEventIds={ownedEvents} canFilter canSeeMeetings={canSeeMeetings} canSeeCancelled={can(u, "event.publish")} canPublish={can(u, "event.publish") || ownedEvents.length > 0} canEdit={can(u, "assignment.write")} hasPerson={!!u.personId} myPersonId={u.personId}
        drop={can(u, "assignment.write") ? { addSeat: can(u, "event.write"), override: can(u, "booking.override"), scope: teamScope(u) } : null}
      />
    </AppShell>
  );
}
