/**
 * Draf pengumuman jadwal pelayanan untuk ditempel ke grup WhatsApp pelayan. Murni (tanpa database) supaya mudah diuji.
 * Memakai format WhatsApp: *tebal*. Zona waktu gereja (WIB).
 * Ibadah Minggu 1 dan 2 di hari yang sama berpasangan, jadi dimuat dalam satu pengumuman (`services` berisi keduanya).
 */
const TZ = "Asia/Jakarta";

export type AnnounceTeam = { team: string; seats: { position: string; names: string[] }[] };
export type AnnounceService = { title: string; startsAt: Date | string; endsAt: Date | string; room: string; teams: AnnounceTeam[] };
export type AnnounceInput = {
  /** Satu ibadah, atau dua (Ibadah Minggu 1 dan 2) berurutan menurut jam. */
  services: AnnounceService[];
  /** Latihan (dipakai bersama bila berpasangan); yang kembar sudah digabung oleh pemanggil. */
  rehearsals: { startsAt: Date | string; endsAt: Date | string; room: string }[];
  /** Nama kelompok penerima bila bukan semua pelayan (mis. "Tim EBM"); muncul di judul. */
  audienceLabel?: string;
  /** Ada acara yang belum terbit: tambahkan catatan bahwa jadwal masih bisa berubah. */
  draft?: boolean;
};

const dayLong = (d: Date | string) => new Intl.DateTimeFormat("id-ID", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(d));
const dayMid = (d: Date | string) => new Intl.DateTimeFormat("id-ID", { timeZone: TZ, weekday: "long", day: "numeric", month: "short" }).format(new Date(d));
const clock = (d: Date | string) => new Intl.DateTimeFormat("id-ID", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(d)).replace(":", ".");

/** "Ibadah Minggu I" + "Ibadah Minggu II" → "Ibadah Minggu I & II"; selain pola itu digabung apa adanya. */
export function pairTitle(titles: string[]): string {
  if (titles.length <= 1) return titles[0] ?? "";
  const [a, ...rest] = titles as [string, ...string[]];
  const m = /^(.*\S)\s+(\S+)$/.exec(a);
  const prefix = m?.[1];
  if (prefix && rest.every((t) => t.startsWith(`${prefix} `))) return `${a} & ${rest.map((t) => t.slice(prefix.length + 1)).join(" & ")}`;
  return titles.join(" & ");
}

function teamLines(teams: AnnounceTeam[], out: string[]) {
  const list = teams.filter((t) => t.seats.length > 0);
  if (list.length === 0) return;
  out.push("*Petugas*");
  list.forEach((t, i) => {
    if (i > 0) out.push("");
    out.push(`_${t.team}_`);
    for (const s of t.seats) out.push(`• ${s.position}: ${s.names.join(", ")}`);
  });
}

export function buildAnnouncement(a: AnnounceInput): string {
  const first = a.services[0];
  if (!first) return "";
  const lines: string[] = [];
  lines.push(`*Jadwal Pelayanan${a.audienceLabel ? ` — ${a.audienceLabel}` : ""}*`);

  if (a.services.length === 1) {
    lines.push(`*${first.title}*`);
    lines.push(`Hari/tanggal: ${dayLong(first.startsAt)}`);
    lines.push(`Pukul: ${clock(first.startsAt)}–${clock(first.endsAt)} WIB`);
    lines.push(`Tempat: ${first.room}`);
  } else {
    lines.push(`*${pairTitle(a.services.map((s) => s.title))}*`);
    lines.push(`Hari/tanggal: ${dayLong(first.startsAt)}`);
  }

  if (a.rehearsals.length > 0) {
    lines.push("", "*Latihan*");
    a.rehearsals.forEach((r, i) => lines.push(`${a.rehearsals.length > 1 ? `${i + 1}. ` : "• "}${dayMid(r.startsAt)}, ${clock(r.startsAt)}–${clock(r.endsAt)} WIB, ${r.room}`));
  }

  if (a.services.length === 1) {
    const t: string[] = [];
    teamLines(first.teams, t);
    if (t.length) lines.push("", ...t);
  } else {
    for (const s of a.services) {
      lines.push("", `*${s.title}*`, `Pukul: ${clock(s.startsAt)}–${clock(s.endsAt)} WIB`, `Tempat: ${s.room}`);
      teamLines(s.teams, lines);
    }
  }

  lines.push("");
  if (a.draft) lines.push("Catatan: jadwal ini masih draf dan bisa berubah.");
  lines.push("Mohon konfirmasi ke Penjadwal bila berhalangan hadir. Terima kasih, Tuhan memberkati. 🙏");
  return lines.join("\n");
}
