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
  assert.match(t, /^\*Jadwal Pelayanan\*\n\*Ibadah Minggu I\*\n\nHari/);
  assert.match(t, /Hari\/tanggal: Minggu, 20 Desember 2026/);
  assert.match(t, /Pukul: 08\.00–10\.00 WIB/);
  assert.match(t, /Tempat: Ruang Ibadah Utama/);
  assert.match(t, /\*Latihan\*\n• Sabtu, 19 Des, 10\.00–12\.00 WIB, Ruang Kebaktian Umum/);
  assert.match(t, /_Praise & Worship_\n• Keyboard: Andi\n• Singer: Sari, Budi\n/);
  assert.match(t, /_Usher_\n• Penerima tamu: Citra\n/);
  assert.ok(!t.includes("(latihan)") && !t.includes("wajib"));
  assert.ok(!t.includes("masih draf"));
});

test("Ibadah Minggu 1 dan 2: satu daftar petugas; yang sama ditulis sekali, yang berbeda diberi tanda ibadahnya di baris yang sama", () => {
  const t = buildAnnouncement({ services: [m1, m2], rehearsals: [rehearsal] });
  assert.match(t, /^\*Jadwal Pelayanan\*\n\*Ibadah Minggu I & II\*\n\nHari\/tanggal: Minggu, 20 Desember 2026\nIbadah I: 08\.00–10\.00 WIB\nIbadah II: 10\.30–12\.30 WIB\nTempat: Ruang Ibadah Utama\n/);
  assert.equal(t.match(/Hari\/tanggal/g)!.length, 1);
  assert.equal(t.match(/Tempat:/g)!.length, 1); // ruangan sama: ditulis sekali
  assert.equal(t.match(/\*Petugas\*/g)!.length, 1);
  assert.equal(t.match(/_Praise & Worship_/g)!.length, 1);
  assert.match(t, /• Keyboard: Andi \(Ibadah I\), Dewi \(Ibadah II\)\n/); // beda orang: satu baris
  assert.match(t, /• Singer: Sari, Budi \(Ibadah I\)\n/); // tanda yang sama digabung
  assert.match(t, /• Penerima tamu: Citra \(Ibadah I\)\n/);
  assert.ok(!t.includes("*Ibadah Minggu I*\nPukul"));
});

test("orang yang sama di kedua ibadah ditulis tanpa tanda; sebagian saja diberi tanda", () => {
  const a: AnnounceService = { ...m1, teams: [{ team: "Tim", seats: [{ position: "Drum", names: ["Wil"] }, { position: "Singer", names: ["Vania", "Leo"] }] }] };
  const b: AnnounceService = { ...m2, teams: [{ team: "Tim", seats: [{ position: "Drum", names: ["Wil"] }, { position: "Singer", names: ["Vania"] }] }] };
  const t = buildAnnouncement({ services: [a, b], rehearsals: [] });
  assert.match(t, /• Drum: Wil\n/);
  assert.match(t, /• Singer: Vania, Leo \(Ibadah I\)\n/);
  assert.equal(t.match(/Drum/g)!.length, 1);
});

test("ruangan tiap ibadah berbeda: ruangan ditulis di baris jam masing-masing", () => {
  const t = buildAnnouncement({ services: [m1, { ...m2, room: "Aula" }], rehearsals: [] });
  assert.match(t, /Ibadah I: 08\.00–10\.00 WIB, Ruang Ibadah Utama\nIbadah II: 10\.30–12\.30 WIB, Aula\n/);
  assert.ok(!t.includes("Tempat:"));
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

test("baris campuran (ada yang di kedua ibadah dan ada yang sebagian): tanda per nama agar tidak ambigu", () => {
  const a: AnnounceService = { ...m1, teams: [{ team: "Tim", seats: [{ position: "Singer", names: ["Vania", "Leo", "Sari"] }] }] };
  const b: AnnounceService = { ...m2, teams: [{ team: "Tim", seats: [{ position: "Singer", names: ["Vania"] }] }] };
  assert.match(buildAnnouncement({ services: [a, b], rehearsals: [] }), /• Singer: Vania, Leo \(Ibadah I\), Sari \(Ibadah I\)\n/);
});

test("tim satu posisi bernama sama dengan timnya: daftar per ibadah tanpa nama posisi, rapi seperti contoh", () => {
  const u1: AnnounceService = { ...m1, teams: [{ team: "Usher", seats: [{ position: "Usher", names: ["Sonny Hou", "Evi", "Timara Andriani"] }] }] };
  const u2: AnnounceService = { ...m2, teams: [{ team: "Usher", seats: [{ position: "Usher", names: ["Ming Ming", "Yenny Natalia", "Yetty", "Tanu Hadi"] }] }] };
  const t = buildAnnouncement({ services: [u1, u2], rehearsals: [], audienceLabel: "Tim Usher" });
  assert.match(t, /\*Petugas\*\n_Usher_\nIbadah I: Sonny Hou, Evi, Timara Andriani\nIbadah II: Ming Ming, Yenny Natalia, Yetty, Tanu Hadi\n\nMohon/);
  assert.ok(!t.includes("• Usher"));
});

test("tim satu posisi dengan daftar yang sama di kedua ibadah: satu baris; hanya satu ibadah: baris ibadah itu saja", () => {
  const mk = (s: AnnounceService, names: string[]): AnnounceService => ({ ...s, teams: [{ team: "Tim Usher", seats: [{ position: "Usher", names }] }] });
  assert.match(buildAnnouncement({ services: [mk(m1, ["A", "B"]), mk(m2, ["A", "B"])], rehearsals: [] }), /_Tim Usher_\nIbadah I & II: A, B\n/);
  assert.match(buildAnnouncement({ services: [mk(m1, ["A", "B"]), { ...m2, teams: [] }], rehearsals: [] }), /_Tim Usher_\nIbadah I: A, B\n\nMohon/);
});
