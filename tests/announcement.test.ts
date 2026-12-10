import { test } from "node:test";
import assert from "node:assert/strict";
import { buildAnnouncement } from "../src/lib/announcement";

const base = {
  title: "Ibadah Minggu I",
  startsAt: "2026-12-20T01:00:00.000Z", // 08.00 WIB
  endsAt: "2026-12-20T03:00:00.000Z", // 10.00 WIB
  room: "Ruang Ibadah Utama",
  rehearsals: [{ startsAt: "2026-12-19T03:00:00.000Z", endsAt: "2026-12-19T05:00:00.000Z", room: "Ruang Kebaktian Umum" }],
  teams: [
    { team: "Praise & Worship", seats: [{ position: "Keyboard", names: ["Andi"], rehearsal: true }, { position: "Singer", names: ["Sari", "Budi"], rehearsal: true }] },
    { team: "Usher", seats: [{ position: "Penerima tamu", names: ["Citra"], rehearsal: false }] },
  ],
};

test("pengumuman memuat hari, jam WIB, tempat, latihan, dan petugas per tim", () => {
  const t = buildAnnouncement(base);
  assert.match(t, /^\*Jadwal Pelayanan\*\n\*Ibadah Minggu I\*\n/);
  assert.match(t, /Hari\/tanggal: Minggu, 20 Desember 2026/);
  assert.match(t, /Pukul: 08\.00–10\.00 WIB/);
  assert.match(t, /Tempat: Ruang Ibadah Utama/);
  assert.match(t, /\*Latihan\*\n• Sabtu, 19 Des, 10\.00–12\.00 WIB, Ruang Kebaktian Umum/);
  assert.match(t, /_Praise & Worship_\n• Keyboard: Andi \(latihan\)\n• Singer: Sari, Budi \(latihan\)/);
  assert.match(t, /_Usher_\n• Penerima tamu: Citra\n/);
  assert.match(t, /\(latihan\) = wajib hadir latihan\./);
  assert.ok(!t.includes("masih draf"));
});

test("tanpa latihan: tidak ada bagian latihan dan tanda (latihan)", () => {
  const t = buildAnnouncement({ ...base, rehearsals: [] });
  assert.ok(!t.includes("*Latihan*"));
  assert.ok(!t.includes("(latihan)"));
});

test("kelompok penerima masuk judul, tim kosong dilewati, acara draf diberi catatan", () => {
  const t = buildAnnouncement({ ...base, audienceLabel: "Tim Usher", teams: [{ team: "EBM", seats: [] }, base.teams[1]!], draft: true });
  assert.match(t, /^\*Jadwal Pelayanan — Tim Usher\*/);
  assert.ok(!t.includes("_EBM_"));
  assert.match(t, /masih draf dan bisa berubah/);
});

test("beberapa sesi latihan diberi nomor", () => {
  const r = base.rehearsals[0]!;
  const t = buildAnnouncement({ ...base, rehearsals: [r, { ...r, startsAt: "2026-12-18T12:00:00.000Z", endsAt: "2026-12-18T13:00:00.000Z" }] });
  assert.match(t, /1\. Sabtu, 19 Des/);
  assert.match(t, /2\. Jumat, 18 Des, 19\.00–20\.00 WIB/);
});
