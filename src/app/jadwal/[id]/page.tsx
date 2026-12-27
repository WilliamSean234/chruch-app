import AppShell, { currentUser } from "@/components/AppShell";
import EventEditor from "@/components/jadwal/EventEditor";
import { can, canManagePeople, teamScope } from "@/lib/rbac";
import { canManageRehearsals, ebmMemberTeamIds, editableEbmTeamIds } from "@/lib/ebmAccess";
import { asCommittee } from "@/lib/committee";
import { canChangeBandMode } from "@/lib/events";
import { redirect } from "next/navigation";

export default async function EditJadwalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await asCommittee(await currentUser(), id); // panitia acara ini = penjadwal acara ini
  const ebm = await editableEbmTeamIds(u); // Admin Tim Petugas EBM mengatur tim EBM di acara
  if (!can(u, "assignment.write") && !can(u, "event.write") && !ebm.all && !ebm.ids.length && !(await ebmMemberTeamIds(u)).length) redirect("/");
  return (
    <AppShell active="jadwal" title="Jadwal acara" subtitle="Atur siapa bertugas, latihan, dan ruangan">
      <EventEditor
        eventId={id}
        perms={{ editEvent: can(u, "event.write"), assign: can(u, "assignment.write"), rehearsal: await canManageRehearsals(u), publish: can(u, "event.publish"), override: can(u, "booking.override"), addPerson: canManagePeople(u), band: await canChangeBandMode(u), scope: teamScope(u), ebmAll: ebm.all, ebmTeams: ebm.ids }}
      />
    </AppShell>
  );
}
