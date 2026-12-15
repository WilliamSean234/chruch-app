import { pairTitle } from "./announcement";

/**
 * Bagian murni statistik beban pelayan (tanpa database), supaya mudah diuji: cara menghitung, mengurutkan, menandai tingkat beban,
 * dan memeriksa rentang tanggal. Pengambilan data dari database ada di loadReport.ts dan loadHints.ts.
 *
 * Aturan hitung:
 * - Angka utama = jumlah IBADAH tempat seseorang bertugas. Dua kursi di ibadah yang sama (mis. keyboard dan MC) dihitung satu ibadah,
 *   karena ia hanya datang sekali. Jumlah kursinya tetap ditampilkan terpisah.
 * - Ibadah Minggu 1 dan Ibadah Minggu 2 di hari yang sama dihitung SATU ibadah (satuan hitung `unit`); tanggal dan posisinya tetap tampil di rincian.
 * - Rincian per tim memakai aturan yang sama di dalam tiap tim, jadi jumlah rincian bisa lebih besar dari angka utama
 *   (satu ibadah bisa melibatkan orang yang sama di dua tim).
 *
 * TINGKAT BEBAN memakai jarak antar hari bertugas, bukan rata-rata orang lain:
 * - Pada tiap hari ia bertugas, lihat hari tugas sebelumnya. Bila jaraknya paling lama `highDays` hari (bawaan 7) = beban TINGGI;
 *   paling lama `mediumDays` hari (bawaan 14) = beban SEDANG; selebihnya WAJAR.
 * - Tingkat satu orang di sebuah periode = yang tertinggi di antara hari-hari tugasnya. Tugas sebelum periode ikut dilihat (sampai `mediumDays` hari ke belakang).
 * - Hari dihitung per tanggal: dua ibadah di hari yang sama (mis. Minggu 1 dan 2) satu hari tugas, jaraknya 0 dan tidak dianggap beban.
 */

export type LoadSeat = {
  personId: string;
  personName: string;
  eventId: string;
  /** Satuan hitung "ibadah"; bila kosong = eventId. Ibadah Minggu 1 dan 2 di hari yang sama memakai satuan yang sama, jadi dihitung satu ibadah. */
  unit?: string;
  /** Waktu mulai ibadah (ISO UTC). */
  at: string;
  /** Tanggal ibadah di zona waktu gereja (YYYY-MM-DD); dasar jarak antar hari bertugas. */
  day: string;
  teamTypeId: string;
  teamName: string;
  ministryName: string;
  /** Judul ibadah dan nama kursi (mis. "Gitar 2" untuk slot kedua), untuk rincian tanggal. */
  title: string;
  seat: string;
  /** LATIHAN = hadir di latihan; ikut menentukan jarak antar hari bertugas, tetapi tidak dihitung sebagai ibadah, kursi, atau posisi. Kosong = ibadah. */
  kind?: "IBADAH" | "LATIHAN";
};
/** Orang yang tercatat bisa melayani di tim yang sedang dilihat (urut menurut posisi). Yang belum bertugas di periode ini ikut ditampilkan; yang sudah bertugas hanya dipakai untuk daftar "Bisa". */
export type IdlePerson = { id: string; name: string; ministries: string[] };

// ───────── Tingkat beban menurut jarak hari ─────────

export type GapLevel = "TINGGI" | "SEDANG" | "WAJAR";
export type LoadLevel = "BELUM" | GapLevel;
/**
 * Dua aturan: jarak antar hari bertugas ibadah (`highDays`, `mediumDays`) dan, saat latihan ikut dihitung, berapa hari seseorang harus ke gereja
 * (ibadah maupun latihan) dalam 7 hari bergulir (`busyVisits` = jeda singkat, `highVisits` = perlu jeda).
 */
export type LoadRule = { highDays: number; mediumDays: number; busyVisits: number; highVisits: number };
export type GapRule = Pick<LoadRule, "highDays" | "mediumDays">;
/** Panjang jendela hari ke gereja (hari). */
export const VISIT_WINDOW = 7;
/** Aturan yang berlaku plus keterangan apakah masih angka bawaan (dikirim ke layar). */
export type LoadRuleInfo = LoadRule & { isDefault: boolean };
export const DEFAULT_LOAD_RULE: LoadRule = { highDays: 7, mediumDays: 14, busyVisits: 4, highVisits: 5 };
/** Rentang yang boleh dipilih untuk kedua angka hari. */
export const LOAD_LIMITS = { low: 1, high: 60 } as const;
export const isDefaultRule = (r: LoadRule): boolean =>
  r.highDays === DEFAULT_LOAD_RULE.highDays && r.mediumDays === DEFAULT_LOAD_RULE.mediumDays && r.busyVisits === DEFAULT_LOAD_RULE.busyVisits && r.highVisits === DEFAULT_LOAD_RULE.highVisits;

/** Pesan galat untuk angka yang tidak boleh dipakai; null bila boleh. */
export function loadRuleError(r: LoadRule): string | null {
  const ok = (n: number) => Number.isInteger(n) && n >= LOAD_LIMITS.low && n <= LOAD_LIMITS.high;
  if (!ok(r.highDays)) return `Hari untuk perlu jeda harus bilangan bulat ${LOAD_LIMITS.low}–${LOAD_LIMITS.high}.`;
  if (!ok(r.mediumDays)) return `Hari untuk jeda singkat harus bilangan bulat ${LOAD_LIMITS.low}–${LOAD_LIMITS.high}.`;
  if (r.mediumDays <= r.highDays) return "Hari untuk jeda singkat harus lebih banyak dari hari perlu jeda.";
  const okV = (n: number) => Number.isInteger(n) && n >= 2 && n <= VISIT_WINDOW;
  if (!okV(r.busyVisits)) return `Hari ke gereja untuk jeda singkat harus bilangan bulat 2–${VISIT_WINDOW}.`;
  if (!okV(r.highVisits)) return `Hari ke gereja untuk perlu jeda harus bilangan bulat 2–${VISIT_WINDOW}.`;
  if (r.highVisits <= r.busyVisits) return "Hari ke gereja untuk perlu jeda harus lebih banyak dari jeda singkat.";
  return null;
}

/** Kalimat aturan untuk layar dan lembar petunjuk Excel. */
export const loadRuleText = (r: GapRule): string => `bertugas lagi paling lama ${r.highDays} hari setelah tugas sebelumnya = perlu jeda, paling lama ${r.mediumDays} hari = jeda singkat`;
/** Kalimat aturan hari ke gereja (hanya dipakai bila latihan ikut dihitung). */
export const visitRuleText = (r: Pick<LoadRule, "busyVisits" | "highVisits">): string => `ke gereja (ibadah atau latihan) ${r.highVisits} hari atau lebih dalam ${VISIT_WINDOW} hari = perlu jeda, ${r.busyVisits} hari = jeda singkat`;
/** Tingkat untuk `n` hari ke gereja dalam satu jendela 7 hari. */
export const levelOfVisits = (n: number, r: Pick<LoadRule, "busyVisits" | "highVisits">): GapLevel => (n >= r.highVisits ? "TINGGI" : n >= r.busyVisits ? "SEDANG" : "WAJAR");

const DAY_MS = 86_400_000;
const dayMs = (d: string): number => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
/** Selisih hari kalender dari `from` ke `to` (YYYY-MM-DD); positif bila `to` lebih akhir. */
export const dayGap = (from: string, to: string): number => Math.round((dayMs(to) - dayMs(from)) / DAY_MS);
/** Tanggal (YYYY-MM-DD) digeser `n` hari. */
export const shiftDay = (d: string, n: number): string => new Date(dayMs(d) + n * DAY_MS).toISOString().slice(0, 10);

/** Tingkat untuk jarak `gap` hari dari tugas sebelumnya; null (tidak ada tugas sebelumnya yang dekat) = WAJAR. */
export function levelOfGap(gap: number | null, rule: GapRule = DEFAULT_LOAD_RULE): GapLevel {
  if (gap === null || gap < 1) return "WAJAR";
  if (gap <= rule.highDays) return "TINGGI";
  if (gap <= rule.mediumDays) return "SEDANG";
  return "WAJAR";
}
const RANK: Record<LoadLevel, number> = { TINGGI: 3, SEDANG: 2, WAJAR: 1, BELUM: 0 };
export const levelRank = (l: LoadLevel): number => RANK[l];

/** Tugas terdekat SEBELUM `day` (tanggal yang lebih awal) dan tingkat bebannya. */
export function gapBefore(day: string, others: Iterable<string>, rule: GapRule = DEFAULT_LOAD_RULE): { level: GapLevel; gap: number | null; previous: string | null } {
  let previous: string | null = null;
  for (const o of others) if (o < day && (previous === null || o > previous)) previous = o;
  const gap = previous === null ? null : dayGap(previous, day);
  return { level: levelOfGap(gap, rule), gap, previous };
}

// ───────── Petunjuk saat menyusun jadwal ─────────

export type HintService = { day: string; title: string; seat: string; draft?: boolean };
/** `ago` bertanda: positif = tugas itu SEBELUM acara ini (7 = 7 hari lalu), negatif = SESUDAH acara ini (-5 = 5 hari lagi). */
export type LoadHint = { level: GapLevel; /** Jarak (hari, tanpa tanda) ke tugas terdekat, sebelum maupun sesudah; null = tidak ada dalam `mediumDays` hari. */ gap: number | null; recent: (HintService & { ago: number })[] };

/**
 * Petunjuk beban untuk satu orang yang dijadwalkan pada hari `eventDay`: tugas-tugas dalam `mediumDays` hari SEBELUM dan SESUDAH hari itu
 * (tugas di hari yang sama tidak dihitung) dan tingkatnya menurut tugas terdekat di salah satu sisi. Jadi mengubah acara yang lebih awal
 * pun memperhitungkan tugas orang itu di minggu-minggu berikutnya, termasuk yang masih draf.
 */
export function loadHint(eventDay: string, services: readonly HintService[], rule: LoadRule = DEFAULT_LOAD_RULE): LoadHint {
  const recent = services
    .map((x) => ({ ...x, ago: dayGap(x.day, eventDay) }))
    .filter((x) => x.ago !== 0 && Math.abs(x.ago) <= rule.mediumDays)
    .sort((a, b) => Math.abs(a.ago) - Math.abs(b.ago) || b.ago - a.ago || a.title.localeCompare(b.title, "id") || a.seat.localeCompare(b.seat, "id"));
  // dua ibadah di hari yang sama dengan posisi yang sama (Ibadah Minggu 1 dan 2) ditulis satu baris: "Ibadah Minggu I & II (Drum)"
  const merged: typeof recent = [];
  for (const x of recent) {
    const dup = merged.find((m) => m.day === x.day && m.seat === x.seat);
    if (dup) { dup.title = pairTitle([dup.title, x.title].sort()); dup.draft = dup.draft || x.draft; } else merged.push({ ...x });
  }
  const gap = merged[0] ? Math.abs(merged[0].ago) : null;
  return { level: levelOfGap(gap, rule), gap, recent: merged };
}

/** "kemarin", "7 hari lalu", "besok", "5 hari lagi" untuk `ago` bertanda (lihat LoadHint). */
export function agoText(ago: number): string {
  if (ago === 1) return "kemarin";
  if (ago === -1) return "besok";
  return ago > 0 ? `${ago} hari lalu` : `${-ago} hari lagi`;
}

/** Kalimat ringkas tugas terdekat, mis. "Melayani 7 hari lalu." atau "Sudah dijadwalkan melayani 5 hari lagi." */
export function hintText(h: LoadHint): string {
  const n = h.recent[0];
  if (!n) return "Tidak ada tugas di sekitar acara ini.";
  return n.ago > 0 ? `Melayani ${agoText(n.ago)}.` : `Sudah dijadwalkan melayani ${agoText(n.ago)}.`;
}

// ───────── Daftar beban ─────────

export type Busiest = { visits: number; from: string; to: string; level: GapLevel };
export type LoadService = { kind: "IBADAH" | "LATIHAN"; eventId: string; at: string; title: string; seat: string; team: string; /** Tingkat hari tugas ini menurut jarak dari tugas sebelumnya. */ level: GapLevel; /** Jarak hari dari tugas sebelumnya (null = tidak ada yang dekat). */ gap: number | null };
export type TeamLoad = { teamTypeId: string; team: string; events: number; seats: number };
export type Closest = { gap: number; from: string; to: string };
export type LoadRow = {
  personId: string; name: string;
  events: number; seats: number;
  /** Jumlah latihan yang ia hadiri di periode ini (selalu 0 bila latihan tidak ikut dihitung). */
  rehearsals: number;
  /** Jendela 7 hari terpadat (hari ke gereja, ibadah dan latihan); hanya terisi bila latihan ikut dihitung dan ada paling sedikit 3 hari. */
  busiest: Busiest | null;
  /** Posisi yang paling sering dipegang di periode ini (bagi yang belum bertugas: posisi pertama yang ia bisa). */
  main: string;
  teams: TeamLoad[];
  /** Posisi yang tercatat bisa ia lakukan (di tim yang dilihat). */
  can: string[];
  /** Rincian: tiap kursi yang ia pegang di periode ini, urut tanggal. Kosong bagi yang belum bertugas. */
  services: LoadService[];
  /** Tanggal ibadah terakhir ia bertugas (di periode ini; bagi yang belum bertugas: sebelum periode, bila ada). */
  last: string | null;
  /** Jarak terdekat antar dua hari tugasnya (termasuk dari tugas sebelum periode); null bila tidak ada pasangan hari. */
  closest: Closest | null;
  level: LoadLevel;
};
export type LoadSummary = {
  /** Jumlah orang yang bertugas. */
  serving: number;
  /** Jumlah ibadah berbeda di periode ini (dari kursi yang dihitung). */
  events: number;
  /** Jumlah latihan berbeda di periode ini (0 bila latihan tidak ikut dihitung). */
  rehearsals: number;
  /** Orang yang mampu melayani tetapi belum bertugas. */
  idle: number;
  /** Orang dengan beban tinggi dan sedang. */
  high: number;
  medium: number;
  /** Ibadah terbanyak yang dipegang satu orang (untuk skala batang). */
  max: number;
};
export type LoadSort = "beban" | "sedikit" | "nama" | "tingkat";

const byName = (a: string, b: string) => a.localeCompare(b, "id");

type Acc = {
  name: string; events: Set<string>; rehearsals: Set<string>; seats: number; last: string;
  teams: Map<string, { team: string; events: Set<string>; seats: number }>;
  ministries: Map<string, number>;
  services: { kind: "IBADAH" | "LATIHAN"; eventId: string; unit: string; at: string; day: string; title: string; seat: string; team: string }[];
};

/** Kursi yang sama di ibadah satu satuan hitung (Ibadah Minggu 1 dan 2 di hari yang sama) menjadi satu baris rincian: "Ibadah Minggu I & II · Drum". */
function mergeUnits(list: Acc["services"]): Acc["services"] {
  const out: Acc["services"] = [];
  for (const x of [...list].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))) {
    const dup = out.find((o) => o.kind === x.kind && o.unit === x.unit && o.seat === x.seat && o.team === x.team && o.eventId !== x.eventId);
    if (dup) dup.title = pairTitle([dup.title, x.title]);
    else out.push({ ...x });
  }
  return out;
}

/** Posisi yang paling sering muncul; bila sama banyak, yang urutan hurufnya lebih awal. */
function mostOften(counts: Map<string, number>): string {
  let best = ""; let n = 0;
  for (const [k, c] of counts) if (c > n || (c === n && byName(k, best) < 0)) { best = k; n = c; }
  return best;
}

export function sortLoad(rows: LoadRow[], sort: LoadSort): LoadRow[] {
  const out = [...rows];
  if (sort === "nama") return out.sort((a, b) => byName(a.name, b.name));
  const total = (r: LoadRow) => r.events + r.rehearsals;
  if (sort === "sedikit") return out.sort((a, b) => total(a) - total(b) || a.seats - b.seats || byName(a.name, b.name));
  if (sort === "tingkat") return out.sort((a, b) => levelRank(b.level) - levelRank(a.level) || (a.closest?.gap ?? 999) - (b.closest?.gap ?? 999) || total(b) - total(a) || byName(a.name, b.name));
  return out.sort((a, b) => total(b) - total(a) || b.seats - a.seats || byName(a.name, b.name));
}

/**
 * Susun daftar beban dari kursi yang sudah diisi. `idle` = calon yang bisa melayani; yang ternyata sudah bertugas dilewati.
 * `lastBefore` = tanggal terakhir bertugas sebelum periode (hanya dipakai untuk yang belum bertugas).
 * `prior` = hari-hari tugas SEBELUM periode (sampai `mediumDays` hari ke belakang) per orang, supaya tugas pertama di periode tetap dibandingkan dengan tugas sebelumnya.
 */
export function buildLoad(
  seats: LoadSeat[], idle: IdlePerson[], lastBefore: ReadonlyMap<string, string> = new Map(), sort: LoadSort = "beban",
  rule: LoadRule = DEFAULT_LOAD_RULE, prior: ReadonlyMap<string, readonly string[]> = new Map(),
  /** Hari latihan sebelum periode (per orang); hanya dipakai untuk aturan hari ke gereja. */
  priorRehearsal: ReadonlyMap<string, readonly string[]> = new Map(),
  /** true = latihan ikut dihitung, jadi aturan hari ke gereja per 7 hari berlaku. */
  withVisits = false,
): { rows: LoadRow[]; summary: LoadSummary } {
  const by = new Map<string, Acc>();
  for (const s of seats) {
    let a = by.get(s.personId);
    if (!a) { a = { name: s.personName, events: new Set(), rehearsals: new Set(), seats: 0, last: "", teams: new Map(), ministries: new Map(), services: [] }; by.set(s.personId, a); }
    const kind = s.kind ?? "IBADAH";
    if (s.at > a.last) a.last = s.at;
    a.services.push({ kind, eventId: s.eventId, unit: s.unit ?? s.eventId, at: s.at, day: s.day, title: s.title, seat: s.seat, team: s.teamName });
    // latihan hanya ikut menentukan jarak antar hari bertugas; angka ibadah, kursi, tim, dan posisi tetap milik ibadah
    if (kind === "LATIHAN") { a.rehearsals.add(s.unit ?? s.eventId); continue; }
    a.events.add(s.unit ?? s.eventId);
    a.seats += 1;
    let t = a.teams.get(s.teamTypeId);
    if (!t) { t = { team: s.teamName, events: new Set(), seats: 0 }; a.teams.set(s.teamTypeId, t); }
    t.events.add(s.unit ?? s.eventId);
    t.seats += 1;
    a.ministries.set(s.ministryName, (a.ministries.get(s.ministryName) ?? 0) + 1);
  }
  const canOf = new Map(idle.map((p) => [p.id, p.ministries]));

  const rows: LoadRow[] = [];
  for (const [id, a] of by) {
    const events = a.events.size;
    // Aturan jarak: hanya hari ibadah (latihan tidak ikut). Aturan hari ke gereja: semua hari ibadah dan latihan. Tugas sebelum periode ikut dilihat.
    const ibadahDays = new Set(a.services.filter((x) => x.kind !== "LATIHAN").map((x) => x.day));
    const days = new Set(a.services.map((x) => x.day));
    const ibadahAll = new Set([...(prior.get(id) ?? []), ...ibadahDays]);
    const anyAll = new Set([...ibadahAll, ...(priorRehearsal.get(id) ?? []), ...days]);
    const sortedAll = [...anyAll].sort();
    // jumlah hari ke gereja dalam jendela 7 hari yang berakhir pada hari e
    const visitsEnding = (e: string): number => sortedAll.filter((x) => x <= e && dayGap(x, e) < VISIT_WINDOW).length;
    const endings = withVisits ? sortedAll.map((e) => ({ e, n: visitsEnding(e) })) : [];
    const perDay = new Map<string, { level: GapLevel; gap: number | null }>();
    let worst: GapLevel = "WAJAR";
    let closest: Closest | null = null;
    for (const d of [...days].sort()) {
      const g = ibadahDays.has(d) ? gapBefore(d, ibadahAll, rule) : { level: "WAJAR" as GapLevel, gap: null, previous: null };
      // jarak yang ditampilkan di garis waktu = ke hari ke gereja sebelumnya (ibadah atau latihan); tingkatnya dari dua aturan tadi
      const shown = withVisits ? gapBefore(d, anyAll, rule).gap : g.gap;
      // hari ini ikut jendela 7 hari yang berakhir di hari d sampai d+6; ambil yang terpadat
      let level = g.level;
      for (const x of endings) {
        const off = dayGap(d, x.e);
        if (off >= 0 && off < VISIT_WINDOW && levelRank(levelOfVisits(x.n, rule)) > levelRank(level)) level = levelOfVisits(x.n, rule);
      }
      // Bila warna hari ini berasal dari jarak antar IBADAH (mis. Minggu lalu → Natal 5 hari), angka yang tampil juga jarak ibadah itu,
      // bukan jarak ke latihan acaranya sendiri (yang tidak memicu merah). Selain itu: jarak ke hari ke gereja sebelumnya.
      const fromIbadahGap = g.gap !== null && levelRank(g.level) > 0 && levelRank(g.level) >= levelRank(level);
      perDay.set(d, { level, gap: fromIbadahGap ? g.gap : shown });
      if (levelRank(level) > levelRank(worst)) worst = level;
      if (g.gap !== null && g.previous !== null && (closest === null || g.gap < closest.gap)) closest = { gap: g.gap, from: g.previous, to: d };
    }
    let busiest: Busiest | null = null;
    for (const x of endings) {
      if (!days.has(x.e)) continue; // hanya jendela yang berakhir di hari tugas dalam periode
      if (x.n >= 3 && (busiest === null || x.n > busiest.visits)) {
        const first = sortedAll.find((y) => dayGap(y, x.e) < VISIT_WINDOW)!;
        busiest = { visits: x.n, from: first, to: x.e, level: levelOfVisits(x.n, rule) };
      }
    }
    rows.push({
      personId: id, name: a.name, events, rehearsals: a.rehearsals.size, seats: a.seats, main: mostOften(a.ministries),
      teams: [...a.teams].map(([teamTypeId, t]) => ({ teamTypeId, team: t.team, events: t.events.size, seats: t.seats })).sort((x, y) => y.events - x.events || byName(x.team, y.team)),
      can: canOf.get(id) ?? [],
      services: mergeUnits(a.services)
        .sort((x, y) => (x.at < y.at ? -1 : x.at > y.at ? 1 : byName(x.seat, y.seat)))
        .map((x) => ({ kind: x.kind, eventId: x.eventId, at: x.at, title: x.title, seat: x.seat, team: x.team, level: perDay.get(x.day)!.level, gap: perDay.get(x.day)!.gap })),
      last: a.last || null,
      closest,
      busiest,
      level: worst,
    });
  }
  const idleRows: LoadRow[] = idle
    .filter((p) => !by.has(p.id))
    .map((p) => ({ personId: p.id, name: p.name, events: 0, rehearsals: 0, seats: 0, main: p.ministries[0] ?? "", teams: [], can: p.ministries, services: [], last: lastBefore.get(p.id) ?? null, closest: null, busiest: null, level: "BELUM" as const }));

  const all = sortLoad([...rows, ...idleRows], sort);
  return {
    rows: all,
    summary: {
      serving: by.size,
      events: new Set(seats.filter((s) => s.kind !== "LATIHAN").map((s) => s.unit ?? s.eventId)).size,
      rehearsals: new Set(seats.filter((s) => s.kind === "LATIHAN").map((s) => s.unit ?? s.eventId)).size,
      idle: idleRows.length,
      high: rows.filter((r) => r.level === "TINGGI").length,
      medium: rows.filter((r) => r.level === "SEDANG").length,
      max: rows.reduce((m, r) => Math.max(m, r.events), 0),
    },
  };
}

/** Nama dengan gelar di depan (Ps., Pdt., dst.) bila gelarnya belum ada di dalam nama. */
export const displayName = (p: { name: string; title?: string | null }): string =>
  p.title && !p.name.toLowerCase().startsWith(p.title.toLowerCase()) ? `${p.title} ${p.name}` : p.name;

/** Nama kursi: slot kedua dan seterusnya diberi nomor ("Gitar 2"). */
export const seatLabel = (ministry: string, slotNo: number): string => (slotNo > 1 ? `${ministry} ${slotNo}` : ministry);

/** "Musik 4, EBM 2": rincian per tim dalam satu baris teks. */
export const teamsText = (teams: readonly TeamLoad[]): string => teams.map((t) => `${t.team} ${t.events}`).join(", ");

// ───────────────────────── Rentang tanggal ─────────────────────────

export const MAX_RANGE_DAYS = 366;

function parseDay(s: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const t = Date.UTC(y, mo - 1, d);
  const back = new Date(t);
  return back.getUTCFullYear() === y && back.getUTCMonth() === mo - 1 && back.getUTCDate() === d ? t : null;
}

/** Pesan galat untuk rentang yang tidak boleh dipakai; null bila boleh. Tanggal berbentuk YYYY-MM-DD. */
export function rangeError(from: string, to: string): string | null {
  const a = parseDay(from), b = parseDay(to);
  if (a === null || b === null) return "Tanggal tidak valid.";
  if (a > b) return "Tanggal awal tidak boleh setelah tanggal akhir.";
  if ((b - a) / 86_400_000 + 1 > MAX_RANGE_DAYS) return "Rentang paling lama 12 bulan.";
  return null;
}

/** Nama berkas unduhan: satu bulan penuh memakai "YYYY-MM", selain itu tanggal awal dan akhirnya. */
export function loadFileName(from: string, to: string): string {
  const a = parseDay(from), b = parseDay(to);
  if (a !== null && b !== null) {
    const f = new Date(a), l = new Date(b);
    const fullMonth = f.getUTCDate() === 1 && l.getUTCMonth() === f.getUTCMonth() && l.getUTCFullYear() === f.getUTCFullYear()
      && new Date(Date.UTC(l.getUTCFullYear(), l.getUTCMonth() + 1, 0)).getUTCDate() === l.getUTCDate();
    if (fullMonth) return `RITME_PELAYANAN_${from.slice(0, 7)}.xlsx`;
  }
  return `RITME_PELAYANAN_${from}_${to}.xlsx`;
}
