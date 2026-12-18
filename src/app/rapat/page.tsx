import { AddLink } from "@/components/ui/Actions";
import Fab from "@/components/ui/Fab";
import AppShell, { currentUser } from "@/components/AppShell";
import MeetingList from "@/components/meetings/MeetingList";
import { schedulableGroups } from "@/lib/meetings";

export default async function RapatPage() {
  const u = await currentUser();
  const canSchedule = (await schedulableGroups(u)).length > 0;
  return (
    <AppShell active="rapat" title="Rapat" subtitle="Rapat kelompok dan peminjaman ruangan"
      actions={canSchedule ? <><AddLink href="/rapat/baru" label="Buat rapat" className="max-md:hidden" /><Fab actions={[{ key: "new", label: "Buat rapat", icon: "plus", href: "/rapat/baru" }]} /></> : null}>
      <MeetingList />
    </AppShell>
  );
}
