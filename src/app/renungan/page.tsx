import Link from "next/link";
import AppShell, { currentUser } from "@/components/AppShell";
import DevotionFeed from "@/components/devotions/DevotionFeed";
import DevotionManage from "@/components/devotions/DevotionManage";
import { listLive, manageList } from "@/lib/devotions";
import { can } from "@/lib/rbac";

const seg = (on: boolean) => `flex-1 rounded-[9px] py-2 text-center text-[13.5px] font-extrabold ${on ? "bg-white text-[var(--primary)] shadow-sm" : "text-[var(--ink-2)]"}`;

export default async function RenunganPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const u = await currentUser();
  const canWrite = can(u, "devotion.write");
  const manage = canWrite && (await searchParams).tab === "kelola";
  const [live, mine] = await Promise.all([manage ? null : listLive(u), manage ? manageList(u) : null]);
  return (
    <AppShell active="renungan" title="Renungan" subtitle={manage ? "Tulis dan atur renungan" : "Renungan harian"}>
      {canWrite && (
        <div className="flex max-w-[360px] rounded-xl bg-[#e6e8f3] p-[3px]" role="tablist" aria-label="Renungan">
          <Link href="/renungan" role="tab" aria-selected={!manage} className={seg(!manage)}>Baca</Link>
          <Link href="/renungan?tab=kelola" role="tab" aria-selected={manage} className={seg(manage)}>Kelola</Link>
        </div>
      )}
      {manage ? <DevotionManage items={mine!} /> : <DevotionFeed initial={live!.items} next={live!.next} />}
    </AppShell>
  );
}
