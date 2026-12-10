import { test } from "node:test";
import assert from "node:assert/strict";
import { buildAnnouncement, pairTitle, type AnnounceService } from "../src/lib/announcement";

const m1: AnnounceService = {
  title: "Ibadah Minggu I",
  startsAt: "2026-12-20T01:00:00.000Z", // 08.00 WIB
  endsAt: "2026-12-20T03:00:00.000Z", // 10.00 WIB
  room: "Ruang Ibadah Utama",
  teams: [
    { team: "Praise & Worship", seats: [{ position: "Keyboard", names: ["Andi"] }, { position: "Singer", names: ["Sari", "Budi"] }] },
    { team: "Usher", seats: [{ position: "Penerima tamu", names: ["Citra"] }] },
  ],
};
const m2: AnnounceService = {
  title: "Ibadah Minggu II", startsAt: "2026-12-20T03:30:00.000Z", endsAt: "2026-12-20T05:30:00.000Z", room: "Ruang Ibadah Utama",
  teams: [{ team: "Praise & Worship", seats: [{ position: "Keyboard", names: ["Dewi"] }] }],
};
const rehearsal = { startsAt: "2026-12-19T03:00:00.000Z", endsAt: "2026-12-19T05:00:00.000Z", room: "Ruang Kebaktian Umum" };

test("satu ibadah: hari, jam WIB, tempat, latihan, petugas per tim; tanpa info wajib latihan", () => {
  const t = buildAnnouncement({ services: [m1], rehearsals: [rehearsal] });
  assert.match(t, /^\*Jadwal Pelayanan\*\n\*Ibadah Minggu I\*\n/);
  assert.match(t, /Hari\/tanggal: Minggu, 20 Desember 2026/);
  assert.match(t, /Pukul: 08\.00–10\.00 WIB/);
  assert.match(t, /Tempat: Ruang Ibadah Utama/);
  assert.match(t, /\*Latihan\*\n• Sabtu, 19 Des, 10\.00–12\.00 WIB, Ruang Kebaktian Umum/);
  assert.match(t, /_Praise & Worship_\n• Keyboard: Andi\n• Singer: Sari, Budi\n/);
  assert.match(t, /_Usher_\n• Penerima tamu: Citra\n/);
  assert.ok(!t.includes("(latihan)") && !t.includes("wajib"));
  assert.ok(!t.includes("masih draf"));
});

test("Ibadah Minggu 1 dan 2: satu pengumuman, tanggal sekali, tiap ibadah punya jam dan petugasnya", () => {
  const t = buildAnnouncement({ services: [m1, m2], rehearsals: [rehearsal] });
  assert.match(t, /^\*Jadwal Pelayanan\*\n\*Ibadah Minggu I & II\*\nHari\/tanggal: Minggu, 20 Desember 2026\n/);
  assert.equal(t.match(/Hari\/tanggal/g)!.length, 1);
  assert.match(t, /\*Latihan\*\n• Sabtu, 19 Des/); // satu latihan bersama
  assert.match(t, /\*Ibadah Minggu I\*\nPukul: 08\.00–10\.00 WIB\nTempat: Ruang Ibadah Utama\n\*Petugas\*\n_Praise & Worship_\n• Keyboard: Andi/);
  assert.match(t, /\*Ibadah Minggu II\*\nPukul: 10\.30–12\.30 WIB\nTempat: Ruang Ibadah Utama\n\*Petugas\*\n_Praise & Worship_\n• Keyboard: Dewi/);
  assert.ok(t.indexOf("Ibadah Minggu I*\nPukul") < t.indexOf("Ibadah Minggu II*\nPukul"));
});

test("tanpa latihan tidak ada bagian latihan; tim kosong dilewati; kelompok penerima masuk judul; draf diberi catatan", () => {
  const t = buildAnnouncement({ services: [{ ...m1, teams: [{ team: "EBM", seats: [] }, m1.teams[1]!] }], rehearsals: [], audienceLabel: "Tim Usher", draft: true });
  assert.ok(!t.includes("*Latihan*"));
  assert.match(t, /^\*Jadwal Pelayanan — Tim Usher\*/);
  assert.ok(!t.includes("_EBM_"));
  assert.match(t, /masih draf dan bisa berubah/);
});

test("beberapa sesi latihan diberi nomor", () => {
  const t = buildAnnouncement({ services: [m1], rehearsals: [rehearsal, { ...rehearsal, startsAt: "2026-12-18T12:00:00.000Z", endsAt: "2026-12-18T13:00:00.000Z" }] });
  assert.match(t, /1\. Sabtu, 19 Des/);
  assert.match(t, /2\. Jumat, 18 Des, 19\.00–20\.00 WIB/);
});

test("judul pasangan: Minggu I & II; nama lain digabung apa adanya", () => {
  assert.equal(pairTitle(["Ibadah Minggu I"]), "Ibadah Minggu I");
  assert.equal(pairTitle(["Ibadah Minggu I", "Ibadah Minggu II"]), "Ibadah Minggu I & II");
  assert.equal(pairTitle(["Ibadah Minggu 1", "Ibadah Minggu 2"]), "Ibadah Minggu 1 & 2");
  assert.equal(pairTitle(["Ibadah Pagi", "Kebaktian Sore"]), "Ibadah Pagi & Kebaktian Sore");
});
