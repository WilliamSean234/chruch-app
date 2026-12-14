import Link from "next/link";
import AppShell, { currentUser } from "@/components/AppShell";
import DevotionFeed from "@/components/devotions/DevotionFeed";
import DevotionManage from "@/components/devotions/DevotionManage";
import { listLive, manageList } from "@/lib/devotions";
import { listThemes } from "@/lib/devotionThemes";
import { can } from "@/lib/rbac";

const seg = (on: boolean) => `flex-1 rounded-[11px] py-2.5 text-center text-sm font-extrabold ${on ? "bg-white text-[var(--primary)] shadow-sm" : "text-[var(--ink-2)]"}`;

export default async function RenunganPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const u = await currentUser();
  const canWrite = can(u, "devotion.write");
  const manage = canWrite && (await searchParams).tab === "kelola";
  const [live, mine, themes] = await Promise.all([manage ? null : listLive(u), manage ? manageList(u) : null, manage ? null : listThemes(u)]);
  return (
    <AppShell active="renungan" title="Renungan" subtitle={manage ? "Tulis dan atur renungan" : new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date())}>
      <div className="flex w-full max-w-[720px] flex-col gap-5 lg:max-w-[1120px]">
      {canWrite && (
        <div className="flex w-full rounded-[14px] bg-[#e6e8f3] p-1 lg:max-w-[420px]" role="tablist" aria-label="Renungan">
          <Link href="/renungan" role="tab" aria-selected={!manage} className={seg(!manage)}>Baca</Link>
          <Link href="/renungan?tab=kelola" role="tab" aria-selected={manage} className={seg(manage)}>Kelola</Link>
        </div>
      )}
      {manage ? <DevotionManage items={mine!} /> : <DevotionFeed initial={live!.items} next={live!.next} canWrite={canWrite} themes={themes!} />}
      </div>
    </AppShell>
  );
}
