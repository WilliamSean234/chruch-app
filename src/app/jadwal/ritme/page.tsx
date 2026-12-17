import { redirect } from "next/navigation";
import AppShell, { currentUser } from "@/components/AppShell";
import LoadStats from "@/components/jadwal/LoadStats";
import { canViewLoad } from "@/lib/loadReport";

export default async function RitmePage() {
  const u = await currentUser();
  if (!(await canViewLoad(u))) redirect("/"); // pengatur petugas dan orang EBM
  return (
    <AppShell active="jadwal" title="Ritme pelayanan" subtitle="Seberapa sering dan seberapa rapat tiap orang bertugas" back={{ href: "/jadwal", label: "Jadwal acara" }}>
      <LoadStats />
    </AppShell>
  );
}
