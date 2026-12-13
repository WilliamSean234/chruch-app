import AppShell, { currentUser } from "@/components/AppShell";
import ThemeManager from "@/components/devotions/ThemeManager";
import { listThemes } from "@/lib/devotionThemes";
import { requirePermission } from "@/lib/rbac";

export default async function TemaRenunganPage() {
  const u = await currentUser();
  requirePermission(u, "devotion.write");
  return (
    <AppShell active="renungan" title="Tema renungan" subtitle="Satu tema, banyak renungan" back={{ href: "/renungan?tab=kelola", label: "Kelola renungan" }}>
      <ThemeManager initial={await listThemes(u)} />
    </AppShell>
  );
}
