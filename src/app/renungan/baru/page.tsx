import AppShell, { currentUser } from "@/components/AppShell";
import DevotionForm from "@/components/devotions/DevotionForm";
import { listThemes } from "@/lib/devotionThemes";
import { requirePermission } from "@/lib/rbac";
import { ymd } from "@/lib/ui";

export default async function RenunganBaruPage() {
  const u = await currentUser();
  requirePermission(u, "devotion.write");
  return (
    <AppShell active="renungan" title="Tulis renungan" back={{ href: "/renungan?tab=kelola", label: "Kelola renungan" }}>
      <DevotionForm today={ymd(new Date())} themes={await listThemes(u)} />
    </AppShell>
  );
}
