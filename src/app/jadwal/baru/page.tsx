import { redirect } from "next/navigation";
import AppShell, { currentUser } from "@/components/AppShell";
import NewEvent from "@/components/jadwal/NewEvent";
import { can } from "@/lib/rbac";
import { ownedTemplateIds } from "@/lib/committee";

export default async function BaruPage() {
  const u = await currentUser();
  const templatesOnly = !can(u, "event.write"); // anggota kelompok pengurus: hanya dari template kelompoknya
  if (templatesOnly && !(await ownedTemplateIds(u)).length) redirect("/jadwal");
  return (
    <AppShell active="jadwal" title="Buat jadwal" subtitle="Dari template atau acara khusus">
      <NewEvent templatesOnly={templatesOnly} />
    </AppShell>
  );
}
