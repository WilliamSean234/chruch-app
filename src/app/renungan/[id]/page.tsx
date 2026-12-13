import { notFound } from "next/navigation";
import AppShell, { currentUser } from "@/components/AppShell";
import DevotionView from "@/components/devotions/DevotionView";
import { getDevotion } from "@/lib/devotions";
import { can } from "@/lib/rbac";
import { ApiError } from "@/lib/errors";

export default async function RenunganDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await currentUser();
  const { id } = await params;
  const d = await getDevotion(u, id).catch((e) => { if (e instanceof ApiError && e.status === 404) return null; throw e; });
  if (!d) notFound();
  return (
    <AppShell active="renungan" title="Renungan" back={{ href: "/renungan", label: "Semua renungan" }}>
      <DevotionView d={d} canWrite={can(u, "devotion.write")} />
    </AppShell>
  );
}
