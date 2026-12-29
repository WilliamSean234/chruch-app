import Link from "next/link";
import AvatarFlower from "@/components/ui/AvatarFlower";
import { hasFlower } from "@/lib/personalTouch";
import AppShell, { TAB_KEYS, currentUser, visibleNav } from "@/components/AppShell";
import { LiveNavBadge } from "@/components/ui/LiveBadges";
import { auth } from "@/lib/auth";
import { logoutAction } from "@/lib/logoutAction";
import { prisma } from "@/lib/prisma";
import { isSuperadmin } from "@/lib/rbac";
import { getChurchProfile } from "@/lib/church";
import { initials, ROLE_LABEL } from "@/lib/ui";
import InstallApp from "@/components/ui/InstallApp";
import { twoFactorEligible } from "@/lib/twoFactor";

/** Kelompok menu di halaman Profil (HP). Menu yang tidak berizin tidak muncul, dan kelompok yang kosong disembunyikan. */
const MENU_GROUPS = [
  { title: "PELAYANAN", tone: "primary" as const, keys: ["jadwal", "lagu", "template", "ruangan"] },
  { title: "JEMAAT", tone: "gold" as const, keys: ["orang", "kelompok"] },
  { title: "ADMINISTRASI", tone: "plain" as const, keys: ["pengaturan", "log"] },
];
/** Keterangan satu baris di bawah nama menu, supaya jelas isinya tanpa harus dibuka. */
const HINTS: Record<string, string> = {
  jadwal: "Susun dan terbitkan jadwal pelayan",
  lagu: "Lagu, chord, dan seberapa sering dipakai",
  template: "Pola acara yang berulang",
  ruangan: "Pemakaian dan peminjaman ruangan",
  orang: "Data jemaat dan pelayanannya",
  kelompok: "Anggota, jabatan, dan rapat kelompok",
  pengaturan: "Akun, peran, dan pengaturan gereja",
  log: "Riwayat perubahan di aplikasi",
  notifikasi: "Pesan dan pengingat untuk Anda",
};

type NavItem = Awaited<ReturnType<typeof visibleNav>>[number];

function NavRow({ n, tone }: { n: NavItem; tone: "primary" | "gold" | "plain" }) {
  return (
    <Link href={n.href} className="flex min-h-[60px] items-center gap-3.5 border-b border-[var(--line-2)] px-4 py-2 last:border-b-0 hover:bg-[var(--bg)] active:bg-[var(--bg)]">
      <span className={`grid size-10 flex-none place-items-center rounded-xl ${tone === "primary" ? "bg-[var(--primary-soft)] text-[var(--primary-ink)]" : tone === "gold" ? "bg-[var(--gold-soft)] text-[#8A6119]" : "bg-[#F1F2F7] text-[#3A3F58]"}`}>{n.icon}</span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[15px] font-bold leading-tight">{n.label}</span>
        {HINTS[n.key] && <span className="truncate text-[12.5px] font-medium leading-snug text-[var(--ink-2)]">{HINTS[n.key]}</span>}
      </span>
      <span className="flex items-center gap-2"><LiveNavBadge badgeKey={n.badgeKey} initial={n.badge} /><span className="text-[var(--ink-2)]" aria-hidden="true">›</span></span>
    </Link>
  );
}

function AccountRow({ href, label, hint, icon }: { href: string; label: string; hint: string; icon: React.ReactNode }) {
  return (
    <Link href={href} className="flex min-h-[60px] items-center gap-3.5 border-b border-[var(--line-2)] px-4 py-2 last:border-b-0 hover:bg-[var(--bg)] active:bg-[var(--bg)]">
      <span className="grid size-10 flex-none place-items-center rounded-xl bg-[#F1F2F7] text-[#3A3F58]"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icon}</svg></span>
      <span className="flex min-w-0 flex-1 flex-col"><span className="truncate text-[15px] font-bold leading-tight">{label}</span><span className="truncate text-[12.5px] font-medium leading-snug text-[var(--ink-2)]">{hint}</span></span>
      <span className="text-[var(--ink-2)]" aria-hidden="true">›</span>
    </Link>
  );
}

export default async function ProfilPage() {
  const u = await currentUser();
  const [nav, person, church, session] = await Promise.all([
    visibleNav(u),
    u.personId ? prisma.person.findUnique({ where: { id: u.personId }, select: { name: true } }) : null,
    getChurchProfile(u.tenantId).catch(() => null),
    auth(),
  ]);
  const email = session?.user?.email ?? "";
  const name = person?.name ?? (email.split("@")[0] || "Pengguna");
  const roleText = isSuperadmin(u) ? ROLE_LABEL.SUPERADMIN : [...new Set(u.roles.map((r) => ROLE_LABEL[r.code] ?? r.code))].join(", ") || "Anggota";
  // Menu yang sudah ada di tab bawah (HP) tidak diulang di sini; sisanya dikelompokkan menurut kegunaannya.
  const more = nav.filter((n) => !TAB_KEYS.includes(n.key));
  const groups = MENU_GROUPS.map((g) => ({ ...g, items: g.keys.flatMap((k) => more.filter((n) => n.key === k)) })).filter((g) => g.items.length > 0);
  const grouped = new Set<string>([...MENU_GROUPS.flatMap((g) => g.keys as string[]), "notifikasi"]); // notifikasi tampil di bagian Akun
  const rest = more.filter((n) => !grouped.has(n.key)); // menu baru yang belum dimasukkan ke kelompok tetap tampil

  return (
    <AppShell active="profil" title="Profil" subtitle={church?.name ?? "Akun saya"}>
      <section className="flex items-center gap-4 rounded-[20px] border border-[var(--line)] bg-white p-5">
        <span className="relative flex-none"><span className="grid size-14 place-items-center rounded-full bg-[var(--primary)] text-lg font-extrabold text-white" aria-hidden="true">{initials(name)}</span>{hasFlower(person?.name) && <AvatarFlower size={22} />}</span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-lg font-extrabold">{name}</span>
          <span className="text-sm font-semibold text-[var(--ink-2)]">{roleText}</span>
          {email && <span className="truncate text-[13px] font-medium text-[var(--ink-2)]">{email}</span>}
        </div>
      </section>

      {[...groups, ...(rest.length ? [{ title: "LAINNYA", tone: "plain" as const, keys: [], items: rest }] : [])].map((g) => (
        <section key={g.title} className="flex flex-col gap-2.5">
          <div className="flex items-center gap-2.5"><span className="text-xs font-extrabold tracking-[0.07em] text-[#8A6119]">{g.title}</span><span className="h-px flex-1 bg-[#E8E4D6]" /></div>
          <div className="overflow-hidden rounded-[20px] border border-[var(--line)] bg-white">
            {g.items.map((n) => (
              <NavRow key={n.key} n={n} tone={g.tone} />
            ))}
          </div>
        </section>
      ))}

      <InstallApp />

      <section className="flex flex-col gap-2.5">
        <div className="flex items-center gap-2.5"><span className="text-xs font-extrabold tracking-[0.07em] text-[#8A6119]">AKUN</span><span className="h-px flex-1 bg-[#E8E4D6]" /></div>
        <div className="overflow-hidden rounded-[20px] border border-[var(--line)] bg-white">
          {nav.filter((n) => n.key === "notifikasi").map((n) => <NavRow key={n.key} n={n} tone="plain" />)}
          {twoFactorEligible(u) && <AccountRow href="/profil/keamanan" label="Keamanan akun" hint="Verifikasi dua langkah" icon={<><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3z" /><path d="M9.5 12l2 2 3.5-4" /></>} />}
          <AccountRow href="/ganti-password" label="Ganti kata sandi" hint="Ubah kata sandi masuk Anda" icon={<><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 018 0v3" /></>} />
        </div>
        <form action={logoutAction}>
          <button type="submit" className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-[#F2C9C9] bg-white text-sm font-bold text-[#9B1C1C] hover:bg-[#FFF5F5]">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 4H6a2 2 0 00-2 2v12a2 2 0 002 2h3" /><path d="M16 8l4 4-4 4" /><path d="M20 12H9" /></svg>
            Keluar
          </button>
        </form>
      </section>
    </AppShell>
  );
}
