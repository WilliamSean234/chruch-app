/**
 * Siapa saja yang diberi tahu lewat tombol "Beri tahu pelayan". Murni (tanpa database) supaya mudah diuji.
 * - Semua: semua orang yang punya kursi di acara (termasuk PIC dan Pembicara).
 * - Praise & Worship: pemusik (alat musik), Singer, dan Liturgos/WL. PIC dan Pembicara hanya masuk "Semua".
 * - EBM dan Usher: sesuai tim kursinya.
 * - Tim khusus acara (Choir, Drama, Panitia, ...): satu pilihan per tim, nilainya "TEAM:<nama tim>". Kursi tim khusus tidak ikut
 *   P&W, EBM, atau Usher; mereka hanya masuk "Semua" dan pilihan timnya sendiri.
 */
import { seatKind } from "./seatRules";

export type StaffAudience = "ALL" | "PW" | "EBM" | "USHER" | `TEAM:${string}`;
type FixedAudience = "ALL" | "PW" | "EBM" | "USHER";

export type AudienceOption = { value: StaffAudience; label: string; hint: string };
export const STAFF_AUDIENCES: { value: FixedAudience; label: string; hint: string }[] = [
  { value: "ALL", label: "Semua pelayan", hint: "Semua orang yang bertugas di acara ini." },
  { value: "PW", label: "Tim Praise & Worship", hint: "Pemusik, singer, dan liturgos." },
  { value: "EBM", label: "Tim EBM", hint: "Semua posisi di tim EBM." },
  { value: "USHER", label: "Tim Usher", hint: "Semua posisi di tim Usher." },
];

export const teamAudience = (teamName: string): StaffAudience => `TEAM:${teamName}`;
const teamOf = (a: string) => (a.startsWith("TEAM:") ? a.slice(5) : null);

export const isStaffAudience = (v: string): v is StaffAudience => STAFF_AUDIENCES.some((a) => a.value === v) || (v.startsWith("TEAM:") && v.length > 5 && v.length <= 85);

/** Nama pilihan penerima untuk ditampilkan; kosong bila tidak dikenal. */
export function audienceLabel(a: string): string | null {
  const fixed = STAFF_AUDIENCES.find((x) => x.value === a);
  if (fixed) return fixed.label;
  const t = teamOf(a);
  return t ? (/^tim\b/i.test(t) ? t : `Tim ${t}`) : null;
}

/** Pilihan tetap ditambah satu pilihan per tim khusus acara. */
export function audienceOptions(extraTeams: string[]): AudienceOption[] {
  return [...STAFF_AUDIENCES, ...extraTeams.map((t) => ({ value: teamAudience(t), label: audienceLabel(teamAudience(t))!, hint: "Tim khusus acara ini." }))];
}

export const isLiturgos = (ministryName: string) => /^(liturgos|wl)\b/i.test(ministryName.trim());

export function seatInAudience(audience: StaffAudience, teamName: string, ministryName: string, adhoc = false): boolean {
  if (audience === "ALL") return true;
  const t = teamOf(audience);
  if (t !== null) return adhoc && teamName === t;
  if (adhoc) return false;
  const kind = seatKind(teamName, ministryName);
  if (audience === "EBM") return kind === "EBM";
  if (audience === "USHER") return kind === "USHER";
  return kind === "PEMUSIK" || isLiturgos(ministryName);
}
