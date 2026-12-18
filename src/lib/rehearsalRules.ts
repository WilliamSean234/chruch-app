/**
 * Aturan murni untuk latihan ibadah (tanpa database, jadi mudah diuji):
 * - latihan harus dimulai sebelum acara dimulai (bila ada Ibadah Minggu 1 dan 2 di hari yang sama: sebelum yang paling awal),
 * - latihan Ibadah Minggu 1 dan 2 di hari yang sama adalah satu latihan yang sama ("kembar": jam dan ruangan sama).
 */

type Slot = { startsAt: Date; endsAt: Date; roomId: string };

/** Batas akhir mulai latihan: awal acara; bila ada acara pasangan di hari yang sama, awal yang paling dulu. */
export function rehearsalLimit(eventStart: Date, pairStart?: Date | null): Date {
  return pairStart && pairStart.getTime() < eventStart.getTime() ? pairStart : eventStart;
}

/** Pesan galat bila latihan dimulai pada atau sesudah batas; null bila boleh. `label` = teks batas, mis. "Min, 20 Des 07.30". */
export function rehearsalTimingError(startsAt: Date, limit: Date, label: string): string | null {
  return startsAt.getTime() < limit.getTime() ? null : `Latihan harus dimulai sebelum ibadah (${label}). Pilih tanggal atau jam yang lebih awal.`;
}

/** Dua sesi dianggap latihan yang sama bila jam mulai, jam selesai, dan ruangannya sama. */
export const isTwinSlot = (a: Slot, b: Slot) => a.startsAt.getTime() === b.startsAt.getTime() && a.endsAt.getTime() === b.endsAt.getTime() && a.roomId === b.roomId;

/** "Ibadah Minggu II" → "Ibadah Minggu". Judul lain tidak diubah. */
export const sundayBaseTitle = (title: string) => title.replace(/(\s+|\s*[-–]\s*)(ii|i|2|1)\s*$/i, "").trim() || title;

type CalRow = { startsAt: string; endsAt: string; room: { id: string }; eventTitle: string; mine: boolean };
/**
 * Di kalender, latihan kembar (Ibadah Minggu 1 dan 2, jam dan ruangan sama) tampil satu kali dengan judul "Ibadah Minggu".
 * Tanda "milik saya" berlaku bila salah satunya milik pengguna. Urutan asli dipertahankan.
 */
export function dedupeTwinRehearsals<T extends CalRow>(rows: T[]): T[] {
  const byKey = new Map<string, T[]>();
  for (const r of rows) {
    const k = `${r.startsAt}|${r.endsAt}|${r.room.id}`;
    byKey.set(k, [...(byKey.get(k) ?? []), r]);
  }
  const done = new Set<string>();
  const out: T[] = [];
  for (const r of rows) {
    const k = `${r.startsAt}|${r.endsAt}|${r.room.id}`;
    if (done.has(k)) continue;
    done.add(k);
    const group = byKey.get(k)!;
    if (group.length === 1) { out.push(r); continue; }
    const base = sundayBaseTitle(group[0]!.eventTitle);
    const sameBase = group.every((g) => sundayBaseTitle(g.eventTitle) === base);
    out.push({ ...group[0]!, ...(sameBase ? { eventTitle: base } : {}), mine: group.some((g) => g.mine) });
  }
  return out;
}

/** Kursi ini wajib hadir di sesi latihan ini? Peserta diatur per sesi (daftar id kursi). */
export const inSession = (session: { participantIds?: readonly string[] | null }, assignmentId: string) => !!session.participantIds?.includes(assignmentId);

/** Sesi latihan untuk tim ini? `scope` kosong atau tidak ada = semua tim. */
export const inScope = (scope: readonly string[] | null | undefined, teamTypeId: string) => !scope || scope.length === 0 || scope.includes(teamTypeId);
/** Kunci kelompok tim sebuah sesi (urutan tidak berpengaruh); kosong = semua tim. */
export const scopeKey = (scope: readonly string[] | null | undefined) => [...(scope ?? [])].sort().join(",");
/** Nama tim untuk judul latihan: "Tim Drama" → "Drama"; beberapa tim digabung dengan " & ". Kosong untuk sesi semua tim. */
export const scopeLabel = (names: string[]) => names.map((n) => n.replace(/^tim\s+/i, "").trim() || n).join(" & ");
/** "Latihan 2" atau "Latihan 2 · Drama". */
export const rehearsalName = (n: number | string, label: string) => `Latihan ${n}${label ? ` · ${label}` : ""}`;

type NumSession = { id: string; eventId: string; startsAt: Date | string; endsAt: Date | string; teamTypeIds?: readonly string[] | null };
const ms = (d: Date | string) => new Date(d).getTime();

/**
 * Nomor latihan menurut urutan waktu, bukan urutan dibuat: sesi yang paling awal = Latihan 1, dan seterusnya.
 * Satu kelompok (acara itu sendiri, atau Ibadah Minggu 1 dan 2 di hari yang sama) memakai satu daftar nomor,
 * jadi latihan kembar (jam sama) selalu bernomor sama di kedua ibadah. `groupOf` memberi kunci kelompok per acara.
 * Semua sesi satu acara (apa pun pesertanya) memakai satu urutan: Latihan 1, 2, 3 menurut waktu.
 */
export function numberRehearsals(sessions: NumSession[], groupOf: (eventId: string) => string): Map<string, number> {
  const keyOf = (s: NumSession) => groupOf(s.eventId);
  const slots = new Map<string, Map<string, [number, number]>>();
  for (const s of sessions) {
    const g = keyOf(s);
    const m = slots.get(g) ?? new Map<string, [number, number]>();
    m.set(`${ms(s.startsAt)}|${ms(s.endsAt)}`, [ms(s.startsAt), ms(s.endsAt)]);
    slots.set(g, m);
  }
  const rank = new Map<string, Map<string, number>>();
  for (const [g, m] of slots) {
    const order = [...m.entries()].sort((a, b) => a[1][0] - b[1][0] || a[1][1] - b[1][1]).map(([k]) => k);
    rank.set(g, new Map(order.map((k, i) => [k, i + 1])));
  }
  return new Map(sessions.map((s) => [s.id, rank.get(keyOf(s))!.get(`${ms(s.startsAt)}|${ms(s.endsAt)}`)!]));
}
