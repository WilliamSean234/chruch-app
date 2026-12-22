import { redirect } from "next/navigation";
import AppShell, { currentUser } from "@/components/AppShell";
import SettingsTabs, { SETTINGS_TABS, type SettingsTab } from "@/components/settings/SettingsTabs";
import ImportPanel from "@/components/settings/ImportPanel";
import AccountsPanel from "@/components/settings/AccountsPanel";
import AuditPanel from "@/components/settings/AuditPanel";
import RegistrationsPanel from "@/components/settings/RegistrationsPanel";
import AccessPanel from "@/components/settings/AccessPanel";
import { pendingCount } from "@/lib/registrations";
import ChurchProfilePanel from "@/components/settings/ChurchProfilePanel";
import BackupPanel from "@/components/settings/BackupPanel";
import { lastBackupInfo } from "@/lib/backup";
import { stickyPage } from "@/components/ui/sticky";
import { getChurchProfile } from "@/lib/church";
import { can, isSuperadmin } from "@/lib/rbac";
import { isOwnerUser, listRoleAccess, settingsAccess } from "@/lib/settingsAccess";
import { canTab, importSheets } from "@/lib/settingsAccessRules";

export default async function PengaturanPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const u = await currentUser();
  const access = await settingsAccess(u);
  const sup = isSuperadmin(u);
  const owner = await isOwnerUser(u);
  // Superadmin: semua tab (Akses tab hanya Superadmin utama). Role lain: hanya tab yang dicentang untuk role-nya.
  const keys = SETTINGS_TABS.filter((t) => t.ready && (t.key === "akses" ? owner : sup ? true : t.key === "impor" || t.key === "profil" || t.key === "daftar" || t.key === "cadangan" || t.key === "log" ? canTab(access, t.key) : false)).map((t) => t.key);
  if (!keys.length) redirect("/");
  const q = (await searchParams).tab;
  const tab: SettingsTab = keys.find((k) => k === q) ?? (keys.includes("impor") ? "impor" : keys[0]!);
  const pending = keys.includes("daftar") ? await pendingCount(u.tenantId) : 0;
  return (
    <AppShell active="pengaturan" title="Pengaturan" subtitle={sup ? "Impor data, akun, dan catatan aktivitas" : "Bagian yang diberikan Superadmin"}>
      {/* Tab menempel di bawah header; filter di tiap panel menempel tepat di bawah tab (74px = tinggi bar tab). */}
      <div className={`${stickyPage} !z-[25]`}><SettingsTabs active={tab} keys={keys} pending={pending} /></div>
      <div style={{ "--stick-top": "74px" } as React.CSSProperties}>
        {tab === "impor" && <ImportPanel allowedSheets={importSheets(access)} />}
        {tab === "akun" && <AccountsPanel selfId={u.userId} isSuper={sup} />}
        {tab === "daftar" && <RegistrationsPanel isSuper={sup} canCreatePerson={can(u, "person.manage")} />}
        {tab === "log" && <AuditPanel />}
        {tab === "cadangan" && <BackupPanel last={await lastBackupInfo(u.tenantId)} />}
        {tab === "profil" && <ChurchProfilePanel initial={await getChurchProfile(u.tenantId)} />}
        {tab === "akses" && <AccessPanel initial={await listRoleAccess(u.tenantId)} />}
      </div>
    </AppShell>
  );
}
