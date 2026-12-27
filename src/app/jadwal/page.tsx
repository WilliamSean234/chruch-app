import Link from "next/link";
import { AddLink } from "@/components/ui/Actions";
import Fab from "@/components/ui/Fab";
import { redirect } from "next/navigation";
import AppShell, { currentUser } from "@/components/AppShell";
import JadwalTabs from "@/components/jadwal/JadwalTabs";
import { can, teamScope } from "@/lib/rbac";
import { ebmMemberTeamIds, editableEbmTeamIds } from "@/lib/ebmAccess";
import { committeeEventIds, ownedTemplateIds } from "@/lib/committee";
import { reportScope } from "@/lib/attendanceReport";

export default async function JadwalPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const u = await currentUser();
  const ebm = await editableEbmTeamIds(u); // Admin Tim Petugas EBM mengatur tim EBM di acara
  const ebmView = await ebmMemberTeamIds(u); // anggota EBM biasa hanya melihat
  const manager = can(u, "assignment.write") || can(u, "event.write");
  const panitia = await committeeEventIds(u); // acara yang diurus sebagai panitia
  const canCreate = can(u, "event.write") || (await ownedTemplateIds(u)).length > 0; // anggota kelompok pengurus template boleh membuat jadwal dari template itu
  if (!manager && !ebm.all && !ebm.ids.length && !ebmView.length && !panitia.length) redirect("/");
  // acara yang bisa dibuka: tim yang diatur akun ini ditambah tim EBM-nya
  const base = teamScope(u);
  const scope = base === null || ebm.all ? null : [...new Set([...base, ...ebm.ids, ...ebmView])];
  const canExport = !!(await reportScope(u)); // ekspor kehadiran: Penjadwal, atau anggota kelompok pengurus acara
  const { tab } = await searchParams;
  return (
    <AppShell
      active="jadwal" title="Jadwal acara" subtitle="Semua acara, dari draf sampai terbit"
      actions={
        <>
          {can(u, "assignment.write") ? <Link href="/jadwal/tim" className="flex h-[46px] items-center gap-2 rounded-xl border border-[#D0D3E8] bg-white px-5 text-sm font-bold text-[var(--primary-ink)] hover:bg-[#f3f4f9] max-md:hidden">Jadwal tim</Link> : null}
          {canExport ? <Link href="/jadwal/kehadiran" className="flex h-[46px] items-center gap-2 rounded-xl border border-[#D0D3E8] bg-white px-5 text-sm font-bold text-[var(--primary-ink)] hover:bg-[#f3f4f9] max-md:hidden">Kehadiran</Link> : null}
          {manager ? <Link href="/jadwal/pemeriksaan" className="flex h-[46px] items-center gap-2 rounded-xl border border-[#D0D3E8] bg-white px-5 text-sm font-bold text-[var(--primary-ink)] hover:bg-[#f3f4f9] max-md:hidden">Pemeriksaan aturan</Link> : null}
          {(can(u, "assignment.write") || ebm.ids.length > 0 || ebmView.length > 0) ? <Link href="/jadwal/ritme" className="flex h-[46px] items-center gap-2 rounded-xl border border-[#D0D3E8] bg-white px-5 text-sm font-bold text-[var(--primary-ink)] hover:bg-[#f3f4f9] max-md:hidden">Ritme pelayanan</Link> : null}
          {canCreate ? <AddLink href="/jadwal/baru" label="Buat jadwal" className="max-md:hidden" /> : null}
          <Fab actions={[...(canCreate ? [{ key: "new", label: "Buat jadwal", icon: "plus" as const, href: "/jadwal/baru" }] : []), ...(can(u, "assignment.write") ? [{ key: "tim", label: "Jadwal tim", icon: "edit" as const, tone: "neutral" as const, href: "/jadwal/tim" }] : []), ...(canExport ? [{ key: "hadir", label: "Ekspor kehadiran", icon: "more" as const, tone: "neutral" as const, href: "/jadwal/kehadiran" }] : []), ...(manager ? [{ key: "aturan", label: "Pemeriksaan aturan", icon: "check" as const, tone: "neutral" as const, href: "/jadwal/pemeriksaan" }] : []), ...((can(u, "assignment.write") || ebm.ids.length > 0) ? [{ key: "ritme", label: "Ritme pelayanan", icon: "more" as const, tone: "neutral" as const, href: "/jadwal/ritme" }] : [])]} />
        </>
      }
    >
      <JadwalTabs scope={scope} openIds={panitia} canProposals={can(u, "event.write")} canSwap={can(u, "assignment.write")} initialTab={tab === "usulan" || tab === "pengganti" ? tab : "jadwal"} />
    </AppShell>
  );
}
