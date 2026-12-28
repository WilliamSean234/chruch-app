import type { Prisma } from "@prisma/client";
import { teamKind } from "./seatRules";

/**
 * Petugas terbit per kelompok, terpisah dari status acara.
 * TKI = Usher, Penatalayan, pemusik, panitia, dan semua tim di luar EBM (termasuk tim khusus acara); EBM = tim EBM tetap.
 * Acara yang terbit tetapi petugas kelompoknya masih draf: acaranya terlihat umum, daftar petugas kelompok itu hanya terlihat pengaturnya
 * dan orang yang bertugas (yang ditanya bersedia atau tidak, bila punya akun).
 */
export type StaffGroup = "TKI" | "EBM";
export const STAFF_GROUPS: StaffGroup[] = ["TKI", "EBM"];
export const STAFF_GROUP_LABEL: Record<StaffGroup, string> = { TKI: "TKI", EBM: "EBM" };

export const staffGroupOfTeam = (t: { name: string; eventId?: string | null }): StaffGroup => (!t.eventId && teamKind(t.name) === "EBM" ? "EBM" : "TKI");

type StaffFlags = { staffTkiAt?: Date | string | null; staffEbmAt?: Date | string | null };
export const staffPublished = (e: StaffFlags, g: StaffGroup): boolean => !!(g === "EBM" ? e.staffEbmAt : e.staffTkiAt);

/** Jawaban petugas. */
export const RESPONSES = ["ACCEPTED", "DECLINED"] as const;
export type SeatResponse = (typeof RESPONSES)[number];

/** Syarat menerbitkan petugas satu kelompok: tidak ada petugas yang menjawab tidak bersedia. Mengembalikan pesan, atau null bila boleh. */
export function staffPublishBlock(seats: { label: string; response: string | null; personName: string | null }[]): string | null {
  const no = seats.filter((s) => s.response === "DECLINED");
  if (!no.length) return null;
  const names = no.map((s) => `${s.personName ?? "Petugas"} (${s.label})`).join(", ");
  return `Belum bisa diterbitkan: ${names} tidak bersedia. Ganti petugasnya dulu.`;
}

const EBM_TEAM: Prisma.TeamTypeWhereInput = { eventId: null, name: { contains: "ebm", mode: "insensitive" } };

/** Kursi tim EBM tetap. */
export const ebmSeatWhere: Prisma.EventAssignmentWhereInput = { ministry: { teamType: EBM_TEAM } };
/** Kursi di luar EBM (TKI). */
export const tkiSeatWhere: Prisma.EventAssignmentWhereInput = { ministry: { teamType: { NOT: EBM_TEAM } } };

/** Belum dijawab atau bersedia (bukan tidak bersedia). */
export const notDeclinedWhere: Prisma.EventAssignmentWhereInput = { OR: [{ response: null }, { response: { not: "DECLINED" } }] };

/** Kursi yang petugas kelompoknya sudah terbit: yang boleh dilihat dan diberi tahu pelayan. */
export const publishedSeatWhere: Prisma.EventAssignmentWhereInput = {
  OR: [
    { AND: [tkiSeatWhere, { event: { staffTkiAt: { not: null } } }] },
    { AND: [ebmSeatWhere, { event: { staffEbmAt: { not: null } } }] },
  ],
};
