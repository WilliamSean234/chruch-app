import { can, type AuthUser } from "./rbac";
import { canTab } from "./settingsAccessRules";
import { settingsAccess } from "./settingsAccess";
import { pendingCount } from "./registrations";
import { listSwaps } from "./swaps";
import { unreadCount } from "./devotions";
import { pendingProposalCount } from "./setlist";

/** Angka penanda di menu. Hanya yang boleh dilihat pengguna ini yang terisi; sisanya 0. */
export type BadgeCounts = { pengaturan: number; jadwal: number; renungan: number };

/**
 * pengaturan = permintaan daftar akun yang menunggu persetujuan (yang boleh mengelola akun, atau diberi tab Permintaan daftar).
 * jadwal = permintaan pengganti dari pelayan yang menunggu keputusan (Penjadwal, atau Admin Tim untuk timnya), ditambah usulan lagu Liturgos/WL yang menunggu persetujuan (Penjadwal).
 * renungan = renungan yang sudah tayang dan belum dibaca pengguna ini (semua akun).
 * Dipakai saat halaman dibuat (AppShell) dan oleh pembaruan langsung (GET /api/v1/me/badges).
 */
export async function badgeCounts(u: AuthUser): Promise<BadgeCounts> {
  const [pengaturan, jadwal, renungan] = await Promise.all([
    (can(u, "user.manage") || canTab(await settingsAccess(u), "daftar")) ? pendingCount(u.tenantId).catch(() => 0) : 0,
    Promise.all([
      can(u, "assignment.write") ? listSwaps(u).then((r) => r.items.length).catch(() => 0) : 0,
      can(u, "event.write") ? pendingProposalCount(u.tenantId).catch(() => 0) : 0,
    ]).then(([a, b]) => a + b),
    unreadCount(u).catch(() => 0),
  ]);
  return { pengaturan, jadwal, renungan };
}
