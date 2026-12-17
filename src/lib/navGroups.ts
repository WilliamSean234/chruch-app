/**
 * Kelompok menu di sidebar desktop. Menu yang tidak berizin tidak muncul (tidak ada di `nav`), kelompok yang kosong disembunyikan,
 * dan menu baru yang belum dimasukkan ke kelompok tetap tampil di bagian paling bawah tanpa judul.
 */
export const SIDEBAR_GROUPS: { title: string; keys: string[] }[] = [
  { title: "UTAMA", keys: ["saya", "kalender", "renungan", "rapat", "notifikasi"] },
  { title: "PELAYANAN", keys: ["jadwal", "lagu", "template", "ruangan"] },
  { title: "JEMAAT", keys: ["orang", "kelompok"] },
  { title: "ADMINISTRASI", keys: ["pengaturan", "log"] },
];

export function sidebarGroups<T extends { key: string }>(nav: T[]): { title: string | null; items: T[] }[] {
  const groups: { title: string | null; items: T[] }[] = SIDEBAR_GROUPS.map((g) => ({ title: g.title, items: g.keys.flatMap((k) => nav.filter((n) => n.key === k)) }));
  const known = new Set(SIDEBAR_GROUPS.flatMap((g) => g.keys));
  groups.push({ title: null, items: nav.filter((n) => !known.has(n.key)) });
  return groups.filter((g) => g.items.length > 0);
}
