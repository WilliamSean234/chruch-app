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

/** "Ibadah Minggu I" → "Ibadah I" (label singkat dalam kurung); nama lain dipakai apa adanya. */
export const serviceTag = (title: string): string => title.replace(/^ibadah\s+minggu\s+/i, "Ibadah ");

/** Nama dengan tanda ibadah yang sama digabung: "Sari, Budi (Ibadah I)"; yang bertugas di semua ibadah tanpa tanda. */
function groupNames(names: Map<string, Set<number>>, services: AnnounceService[], all: number): string {
  const groups = new Map<string, { at: number[]; names: string[] }>();
  for (const [name, at] of names) {
    const key = [...at].sort().join(",");
    const g = groups.get(key) ?? { at: [...at].sort(), names: [] };
    g.names.push(name);
    groups.set(key, g);
  }
  const ordered = [...groups.values()].sort((x, y) => Number(y.at.length === all) - Number(x.at.length === all)); // yang tanpa tanda dulu
  const mixed = ordered.some((g) => g.at.length === all) && ordered.some((g) => g.at.length < all); // ada yang di semua ibadah DAN yang hanya sebagian
  return ordered.map((g) => {
    if (all <= 1 || g.at.length === all) return g.names.join(", ");
    const tag = g.at.map((i) => serviceTag(services[i]!.title)).join(" & ");
    return mixed ? g.names.map((n) => `${n} (${tag})`).join(", ") : `${g.names.join(", ")} (${tag})`; // campuran: tanda per nama agar tidak ambigu
  }).join(", ");
}

const bareName = (x: string) => x.trim().toLowerCase().replace(/^tim\s+/, "");

/**
 * Petugas semua ibadah digabung dalam SATU daftar per tim. Tiap posisi satu baris: orang yang bertugas di semua ibadah ditulis namanya
 * saja; yang hanya di sebagian diberi tanda kurung ibadahnya, mis. "• Keyboard: Richard (Ibadah I), Dewi (Ibadah II)".
 * Tim yang hanya punya satu posisi bernama sama dengan timnya (mis. tim Usher berposisi "Usher") ditulis per ibadah tanpa nama posisi:
 * "Ibadah I: A, B" lalu "Ibadah II: C, D"; bila daftarnya sama di semua ibadah: "Ibadah I & II: A, B".
 */
function teamBlocks(services: AnnounceService[]): { team: string; lines: string[] }[] {
  const teams: { team: string; seats: Map<string, Map<string, Set<number>>> }[] = [];
  services.forEach((s, idx) => {
    for (const t of s.teams) {
      let team = teams.find((x) => x.team === t.team);
      if (!team) { team = { team: t.team, seats: new Map() }; teams.push(team); }
      for (const seat of t.seats) {
        const names = team.seats.get(seat.position) ?? new Map<string, Set<number>>();
        for (const n of seat.names) names.set(n, (names.get(n) ?? new Set()).add(idx));
        team.seats.set(seat.position, names);
      }
    }
  });
  const all = services.length;
  return teams.map((t) => {
    const positions = [...t.seats];
    if (all > 1 && positions.length === 1 && bareName(positions[0]![0]) === bareName(t.team)) {
      const per = services.map((s) => ({
        tag: serviceTag(s.title),
        list: [...new Set(s.teams.filter((x) => x.team === t.team).flatMap((x) => x.seats.flatMap((y) => y.names)))],
      })).filter((x) => x.list.length > 0);
      const same = per.length === all && per.every((x) => x.list.join("|") === per[0]!.list.join("|"));
      return { team: t.team, lines: same ? [`${serviceTag(pairTitle(services.map((x) => x.title)))}: ${per[0]!.list.join(", ")}`] : per.map((x) => `${x.tag}: ${x.list.join(", ")}`) };
    }
    return { team: t.team, lines: positions.map(([position, names]) => `• ${position}: ${groupNames(names, services, all)}`) };
  });
}

export function buildAnnouncement(a: AnnounceInput): string {
  const first = a.services[0];
  if (!first) return "";
  const multi = a.services.length > 1;
  const sameRoom = a.services.every((x) => x.room === first.room);
  const lines: string[] = [];
  lines.push(`*Jadwal Pelayanan${a.audienceLabel ? ` — ${a.audienceLabel}` : ""}*`);
  lines.push(`*${multi ? pairTitle(a.services.map((x) => x.title)) : first.title}*`);
  lines.push("");
  lines.push(`Hari/tanggal: ${dayLong(first.startsAt)}`);
  if (multi) {
    for (const x of a.services) lines.push(`${serviceTag(x.title)}: ${clock(x.startsAt)}–${clock(x.endsAt)} WIB${sameRoom ? "" : `, ${x.room}`}`);
    if (sameRoom) lines.push(`Tempat: ${first.room}`);
  } else {
    lines.push(`Pukul: ${clock(first.startsAt)}–${clock(first.endsAt)} WIB`);
    lines.push(`Tempat: ${first.room}`);
  }

  if (a.rehearsals.length > 0) {
    lines.push("", "*Latihan*");
    a.rehearsals.forEach((r, i) => lines.push(`${a.rehearsals.length > 1 ? `${i + 1}. ` : "• "}${dayMid(r.startsAt)}, ${clock(r.startsAt)}–${clock(r.endsAt)} WIB, ${r.room}`));
  }

  const teams = teamBlocks(a.services).filter((t) => t.lines.length > 0);
  if (teams.length > 0) {
    lines.push("", "*Petugas*");
    teams.forEach((t, i) => {
      if (i > 0) lines.push("");
      lines.push(`_${t.team}_`);
      lines.push(...t.lines);
    });
  }

  lines.push("");
  if (a.draft) lines.push("Catatan: jadwal ini masih draf dan bisa berubah.");
  lines.push("Mohon konfirmasi ke Penjadwal bila berhalangan hadir. Terima kasih, Tuhan memberkati. 🙏");
  return lines.join("\n");
}
