import { SHEET_LIST, type SheetKey } from "./importer/common";

/**
 * Aturan akses tab Pengaturan per role (murni, tanpa database, aman dipakai di komponen klien).
 * Superadmin selalu punya semua akses. Role lain hanya bila Superadmin utama mencentangnya.
 * Tab Kelola akun dan Akses tetap khusus Superadmin (Akses hanya Superadmin utama). Pengawas tetap membuka Log lewat menunya sendiri.
 */
export const ACCESS_TABS = [
  { key: "impor", label: "Impor data" },
  { key: "daftar", label: "Permintaan daftar" },
  { key: "profil", label: "Profil gereja" },
  { key: "cadangan", label: "Cadangan data" },
  { key: "log", label: "Log aktivitas" },
] as const;

/** Pemegang tab Permintaan daftar (bukan Superadmin) hanya boleh menyetujui akun tanpa role atau dengan role Pelayan. */
export const REGISTRATION_ROLES_FOR_DELEGATE = ["PELAYAN"] as const;
export const registrationRolesAllowed = (codes: readonly string[]) => codes.every((c) => (REGISTRATION_ROLES_FOR_DELEGATE as readonly string[]).includes(c));
export type AccessTab = (typeof ACCESS_TABS)[number]["key"];

export const ACCESS_ROLES = [
  { code: "PENJADWAL", label: "Penjadwal" },
  { code: "ADMIN_TIM", label: "Admin Tim" },
  { code: "ADMIN_JEMAAT", label: "Admin Jemaat" },
  { code: "ADMIN_RUANGAN", label: "Admin Ruangan" },
  { code: "PENULIS_RENUNGAN", label: "Penulis Renungan" },
] as const;

/** Nama pendek sheet untuk chip (sama dengan panel unduh data). Sheet Akun tidak bisa diberikan: hanya Superadmin yang boleh membuat akun beserta role-nya. */
export const SHEET_CHIPS: readonly (readonly [SheetKey, string])[] = [
  ["Pilihan", "Pilihan"], ["Pelayanan", "Pelayanan"], ["Ruangan", "Ruangan"], ["Orang", "Orang"], ["CGLeader", "Leader CG"], ["Akun", "Akun"],
  ["TemplateAcara", "Template acara"], ["TemplateSlot", "Posisi template"], ["KelompokRapat", "Kelompok"], ["JabatanKelompok", "Jabatan"], ["AnggotaKelompok", "Anggota kelompok"],
];
export const GRANTABLE_SHEETS: readonly (readonly [SheetKey, string])[] = SHEET_CHIPS.filter(([k]) => k !== "Akun");

export type RoleAccess = { tabs: AccessTab[]; sheets: SheetKey[] };
export const EMPTY_ACCESS: RoleAccess = { tabs: [], sheets: [] };

/** Rapikan isi dari database atau permintaan: buang nilai yang tidak dikenal dan duplikat. */
export function cleanAccess(raw: unknown): RoleAccess {
  const o = (raw && typeof raw === "object" ? raw : {}) as { tabs?: unknown; sheets?: unknown };
  const tabKeys = new Set<string>(ACCESS_TABS.map((t) => t.key));
  const sheetKeys = new Set<string>(GRANTABLE_SHEETS.map(([k]) => k));
  const tabs = [...new Set(Array.isArray(o.tabs) ? o.tabs.filter((x): x is AccessTab => typeof x === "string" && tabKeys.has(x)) : [])];
  const sheets = [...new Set(Array.isArray(o.sheets) ? o.sheets.filter((x): x is SheetKey => typeof x === "string" && sheetKeys.has(x)) : [])];
  return { tabs, sheets };
}

/** Gabungan akses beberapa role. `all` = Superadmin (semua tab dan semua sheet, termasuk Akun). */
export type Access = { all: boolean; tabs: Set<string>; sheets: Set<SheetKey> };

export function mergeAccess(list: RoleAccess[]): Access {
  const a: Access = { all: false, tabs: new Set(), sheets: new Set() };
  for (const r of list) { r.tabs.forEach((t) => a.tabs.add(t)); r.sheets.forEach((s) => a.sheets.add(s)); }
  return a;
}
export const ALL_ACCESS: Access = { all: true, tabs: new Set(), sheets: new Set(SHEET_LIST.map((s) => s.key)) };

export const canTab = (a: Access, tab: AccessTab) => a.all || a.tabs.has(tab);
/** Sheet yang boleh diimpor dan diunduh; kosong bila tab Impor data tidak diberikan. */
export const importSheets = (a: Access): SheetKey[] => (a.all ? SHEET_LIST.map((s) => s.key) : a.tabs.has("impor") ? SHEET_LIST.map((s) => s.key).filter((k) => a.sheets.has(k)) : []);
