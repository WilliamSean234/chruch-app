/**
 * Draf pengumuman jadwal pelayanan untuk ditempel ke grup WhatsApp pelayan. Murni (tanpa database) supaya mudah diuji.
 * Memakai format WhatsApp: *tebal*. Zona waktu gereja (WIB).
 */
const TZ = "Asia/Jakarta";

export type AnnounceTeam = { team: string; seats: { position: string; names: string[]; rehearsal: boolean }[] };
export type AnnounceInput = {
  title: string;
  startsAt: Date | string;
  endsAt: Date | string;
  room: string;
  rehearsals: { startsAt: Date | string; endsAt: Date | string; room: string }[];
  teams: AnnounceTeam[];
  /** Nama kelompok penerima bila bukan semua pelayan (mis. "Tim EBM"); muncul di judul. */
  audienceLabel?: string;
  /** Acara belum terbit: tambahkan catatan bahwa jadwal masih bisa berubah. */
  draft?: boolean;
};

const dayLong = (d: Date | string) => new Intl.DateTimeFormat("id-ID", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(d));
const dayMid = (d: Date | string) => new Intl.DateTimeFormat("id-ID", { timeZone: TZ, weekday: "long", day: "numeric", month: "short" }).format(new Date(d));
const clock = (d: Date | string) => new Intl.DateTimeFormat("id-ID", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(d)).replace(":", ".");

export function buildAnnouncement(a: AnnounceInput): string {
  const lines: string[] = [];
  lines.push(`*Jadwal Pelayanan${a.audienceLabel ? ` — ${a.audienceLabel}` : ""}*`);
  lines.push(`*${a.title}*`);
  lines.push(`Hari/tanggal: ${dayLong(a.startsAt)}`);
  lines.push(`Pukul: ${clock(a.startsAt)}–${clock(a.endsAt)} WIB`);
  lines.push(`Tempat: ${a.room}`);

  if (a.rehearsals.length > 0) {
    lines.push("", "*Latihan*");
    a.rehearsals.forEach((r, i) => lines.push(`${a.rehearsals.length > 1 ? `${i + 1}. ` : "• "}${dayMid(r.startsAt)}, ${clock(r.startsAt)}–${clock(r.endsAt)} WIB, ${r.room}`));
  }

  const teams = a.teams.filter((t) => t.seats.length > 0);
  if (teams.length > 0) {
    lines.push("", "*Petugas*");
    const anyRehearsal = teams.some((t) => t.seats.some((s) => s.rehearsal));
    teams.forEach((t, i) => {
      if (i > 0) lines.push("");
      lines.push(`_${t.team}_`);
      for (const s of t.seats) lines.push(`• ${s.position}: ${s.names.join(", ")}${s.rehearsal && a.rehearsals.length > 0 ? " (latihan)" : ""}`);
    });
    if (anyRehearsal && a.rehearsals.length > 0) lines.push("", "(latihan) = wajib hadir latihan.");
  }

  lines.push("");
  if (a.draft) lines.push("Catatan: jadwal ini masih draf dan bisa berubah.");
  lines.push("Mohon konfirmasi ke Penjadwal bila berhalangan hadir. Terima kasih, Tuhan memberkati. 🙏");
  return lines.join("\n");
}
