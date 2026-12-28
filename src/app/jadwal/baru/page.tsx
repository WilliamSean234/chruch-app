import { redirect } from "next/navigation";
import AppShell, { currentUser } from "@/components/AppShell";
import NewEvent from "@/components/jadwal/NewEvent";
import { can } from "@/lib/rbac";
import { ownedTemplateIds } from "@/lib/committee";

const validDay = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s) ? s : undefined);

export default async function BaruPage({ searchParams }: { searchParams: Promise<{ tanggal?: string }> }) {
  const u = await currentUser();
  const { tanggal } = await searchParams;
  const templatesOnly = !can(u, "event.write"); // anggota kelompok pengurus: hanya dari template kelompoknya
  if (templatesOnly && !(await ownedTemplateIds(u)).length) redirect("/jadwal");
  return (
    <AppShell active="jadwal" title="Buat jadwal" subtitle="Dari template atau acara khusus">
      <NewEvent templatesOnly={templatesOnly} initialDate={validDay(tanggal)} />
    </AppShell>
  );
}
