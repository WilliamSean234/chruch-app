import { notFound } from "next/navigation";
import AppShell, { currentUser } from "@/components/AppShell";
import DevotionForm from "@/components/devotions/DevotionForm";
import { getDevotion } from "@/lib/devotions";
import { ApiError } from "@/lib/errors";
import { listThemes } from "@/lib/devotionThemes";
import { requirePermission } from "@/lib/rbac";
import { ymd } from "@/lib/ui";

export default async function UbahRenunganPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await currentUser();
  requirePermission(u, "devotion.write");
  const d = await getDevotion(u, (await params).id).catch((e) => { if (e instanceof ApiError && e.status === 404) return null; throw e; });
  if (!d) notFound();
  return (
    <AppShell active="renungan" title="Ubah renungan" back={{ href: "/renungan?tab=kelola", label: "Kelola renungan" }}>
      <DevotionForm initial={d} today={ymd(new Date())} themes={await listThemes(u)} />
    </AppShell>
  );
}
