import Link from "next/link";
import { LiveTabBadge } from "@/components/ui/LiveBadges";

export const SETTINGS_TABS: readonly { key: "impor" | "akun" | "daftar" | "profil" | "cadangan" | "log" | "akses"; label: string; short: string; ready: boolean; superOnly?: boolean }[] = [
  { key: "impor", short: "Impor", label: "Impor data", ready: true },
  { key: "akun", short: "Akun", label: "Kelola akun", ready: true },
  { key: "daftar", short: "Daftar", label: "Permintaan daftar", ready: true },
  { key: "profil", short: "Profil", label: "Profil gereja", ready: true },
  { key: "cadangan", short: "Backup", label: "Cadangan data", ready: true, superOnly: true },
  { key: "log", short: "Log", label: "Log aktivitas", ready: true, superOnly: true },
  { key: "akses", short: "Akses", label: "Akses tab", ready: true, superOnly: true },
];
export type SettingsTab = "impor" | "akun" | "daftar" | "profil" | "cadangan" | "log" | "akses";

/** `keys` = tab yang boleh dibuka pengguna ini (Superadmin: semua; role lain: yang dicentang Superadmin utama). */
export default function SettingsTabs({ active, keys, pending = 0 }: { active: SettingsTab; keys: readonly SettingsTab[]; pending?: number }) {
  const tabs = SETTINGS_TABS.filter((t) => keys.includes(t.key));
  // HP: tab dibagi rata selebar layar dengan label singkat (tanpa geser kiri-kanan). Layar lebar: label lengkap.
  return (
    <nav className="grid grid-cols-[repeat(var(--n),minmax(0,1fr))] gap-1 rounded-2xl border border-[var(--line)] bg-white p-1.5 md:flex md:gap-1.5 md:overflow-x-auto" style={{ "--n": tabs.length } as React.CSSProperties} aria-label="Menu pengaturan">
      {tabs.map((t) => {
        const on = t.key === active;
        const cls = `relative flex h-10 items-center justify-center whitespace-nowrap rounded-xl px-1 text-[13.5px] font-bold md:flex-none md:px-4 md:text-sm ${on ? "bg-[var(--primary-soft)] text-[var(--primary-ink)]" : "text-[var(--ink-2)]"}`;
        const badge = t.key === "daftar" ? <LiveTabBadge badgeKey="pengaturan" initial={pending} /> : null;
        const label = <><span className="md:hidden">{t.short}</span><span className="max-md:hidden">{t.label}</span>{badge}</>;
        return t.ready ? (
          <Link key={t.key} href={`/pengaturan?tab=${t.key}`} className={`${cls} ${on ? "" : "hover:bg-[var(--bg)]"}`} aria-current={on ? "page" : undefined} aria-label={t.label}>{label}</Link>
        ) : (
          <span key={t.key} className={`${cls} opacity-45`} title="Segera hadir">{label}</span>
        );
      })}
    </nav>
  );
}
