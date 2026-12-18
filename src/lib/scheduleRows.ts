import { sundayBaseTitle } from "./rehearsalRules";

/** Tanggal tanpa hari dan tahun, mis. "20 Desember" (zona waktu gereja). */
const dateLong = (iso: string) => new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "long" }).format(new Date(iso));

/** Nama latihan: nomor (menurut urutan waktu), ibadah mana, dan tanggal ibadahnya tanpa tahun, mis. "Latihan 1, Ibadah Minggu, 20 Desember". */
/** `team` (opsional): latihan khusus tim tertentu, mis. "Latihan 1 · Drama, Ibadah Natal, 25 Desember". */
/** `kind`: jenis sesi. Gladi kotor atau bersih tampil sebagai "Gladi kotor" atau "Gladi bersih" (tanpa nomor dan tanpa tim, karena semua petugas ikut). */
export const GLADI_LABEL: Record<string, string> = { GLADI_KOTOR: "Gladi kotor", GLADI_BERSIH: "Gladi bersih" };
export const rehearsalTitle = (n: number | null | undefined, eventTitle: string, eventStartsAt: string, team?: string | null, kind?: string | null) =>
  `${kind && GLADI_LABEL[kind] ? GLADI_LABEL[kind] : `Latihan${n ? ` ${n}` : ""}${team ? ` · ${team}` : ""}`}, ${eventTitle}, ${dateLong(eventStartsAt)}`;

/** Acara yang memakai satu sesi latihan (Ibadah Minggu 1 dan 2 berbagi latihan yang sama). */
export type RehearsalEvent = { id: string; title: string; startsAt: string; endsAt: string; status: string };

type Row = {
  key: string; kind: "SERVICE" | "REHEARSAL" | "MEETING" | "COMMUNITY"; eventId: string; title: string; startsAt: string; endsAt: string; room: string; status: string; note?: string;
  events?: RehearsalEvent[];
  /** Hanya baris latihan: id sesinya (untuk alert). */
  sessionId?: string;
  /** Hanya baris latihan: nomor latihan menurut urutan waktu. */
  number?: number;
  /** Hanya baris latihan: tim yang berlatih ("Drama"); kosong = semua tim. */
  teamLabel?: string;
  /** Hanya baris latihan: LATIHAN, GLADI_KOTOR, atau GLADI_BERSIH. */
  rehKind?: string;
};

/**
 * Jadwal saya: latihan Ibadah Minggu 1 dan 2 (jam dan ruangan sama) hanya tampil satu baris, berjudul "Latihan Ibadah Minggu, <tanggal ibadah>",
 * dan mengingat kedua acaranya (`events`). Baris ibadah dan latihan yang tidak kembar tidak berubah. Urutan asli dipertahankan.
 */
export function mergeTwinRehearsalRows<T extends Row>(rows: T[]): T[] {
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    if (r.kind !== "REHEARSAL") continue;
    const k = `${r.startsAt}|${r.endsAt}|${r.room}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const done = new Set<string>();
  const out: T[] = [];
  for (const r of rows) {
    if (r.kind !== "REHEARSAL") { out.push(r); continue; }
    const k = `${r.startsAt}|${r.endsAt}|${r.room}`;
    if (done.has(k)) continue;
    done.add(k);
    const group = groups.get(k)!;
    if (group.length === 1) { out.push(r); continue; }
    const events = [...new Map(group.flatMap((g) => g.events ?? [{ id: g.eventId, title: g.title, startsAt: g.startsAt, endsAt: g.endsAt, status: g.status }]).map((e) => [e.id, e])).values()]
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    const bases = new Set(events.map((e) => sundayBaseTitle(e.title)));
    const title = rehearsalTitle(group[0]!.number, bases.size === 1 ? [...bases][0]! : events.map((e) => e.title).join(" & "), events[0]!.startsAt, group[0]!.teamLabel, group[0]!.rehKind);
    const status = group.every((g) => g.status === "DRAFT") ? "DRAFT" : group.find((g) => g.status !== "DRAFT")!.status;
    out.push({ ...group[0]!, title, status, events, note: group.find((g) => g.note)?.note });
  }
  return out;
}
