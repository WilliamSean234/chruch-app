import { teamKind } from "./seatRules";

/**
 * Admin Tim lewat jabatan kelompok. Jabatan di kelompok TKI atau EBM yang bertanda `adminTeam` menjadikan pemegangnya Admin Tim
 * untuk satu tim: mengatur petugas dan mengunggah jadwal timnya. Admin Tim Usher dan PAW (kelompok TKI) juga mengubah acara; Admin Tim EBM tidak.
 * Murni (tanpa database) supaya mudah diuji.
 */
export const ADMIN_TEAMS = ["USHER", "PIMPINAN", "EBM"] as const;
export type AdminTeam = (typeof ADMIN_TEAMS)[number];

export const ADMIN_TEAM_LABEL: Record<AdminTeam, string> = { USHER: "Usher", PIMPINAN: "PAW", EBM: "EBM" };
export const ADMIN_TEAM_POSITION_NAME: Record<AdminTeam, string> = { USHER: "Admin Tim Petugas Usher", PIMPINAN: "Admin Tim Petugas PAW", EBM: "Admin Tim Petugas EBM" };

export const isAdminTeam = (v: unknown): v is AdminTeam => typeof v === "string" && (ADMIN_TEAMS as readonly string[]).includes(v);

/** Izin dasar Admin Tim (atur petugas, latihan, pelayanan orang di timnya). */
const TEAM_ADMIN_PERMISSIONS = ["person.write", "assignment.write", "calendar.read", "schedule.read-own"];
/** Tambahan untuk Admin Tim Usher dan PAW: mengatur latihan, mengubah acara, membuat jadwal dari template, menerbitkan, template, kehadiran. */
const EVENT_ADMIN_PERMISSIONS = ["rehearsal.write", "event.write", "event.publish", "template.write", "attendance.write"];

/** Izin yang didapat dari jabatan Admin Tim yang dipegang. EBM hanya izin dasar (tidak mengubah acara). */
export function adminTeamPermissions(held: Iterable<AdminTeam>): string[] {
  const kinds = new Set(held);
  if (!kinds.size) return [];
  return [...new Set([...TEAM_ADMIN_PERMISSIONS, ...(kinds.has("USHER") || kinds.has("PIMPINAN") ? EVENT_ADMIN_PERMISSIONS : [])])];
}

/** Tim (id) yang bertipe sesuai jabatan: tim tetap, bukan tim khusus acara. */
export function teamsOfKinds(teams: { id: string; name: string }[], held: Iterable<AdminTeam>): string[] {
  const kinds = new Set<string>(held);
  if (kinds.has("PIMPINAN")) kinds.add("PEMUSIK"); // PAW mengurus pimpinan ibadah dan pemusik (tim "Tim pemusik" di data lama)
  return teams.filter((t) => kinds.has(teamKind(t.name))).map((t) => t.id);
}

/** Role Penjadwal lama boleh dicabut dari akun yang sudah memegang jabatan Admin Tim Usher atau PAW (haknya sudah diganti jabatan). */
export const canRetirePenjadwal = (held: Iterable<AdminTeam>): boolean => [...held].some((k) => k === "USHER" || k === "PIMPINAN");
