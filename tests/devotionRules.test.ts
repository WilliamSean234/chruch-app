import test from "node:test";
import assert from "node:assert/strict";
import { devotionState, dueForNotice, excerpt, NOTIFY_MAX_LATE_MS, tidyLine, tidyText, readerSteps, activeStep, cleanOptions, normalizeAnswer, stepPosition, pageTarget, springOmega, springRemaining } from "../src/lib/devotionRules";

const now = new Date("2026-12-14T00:00:00Z");
const mk = (o: Partial<{ status: string; publishAt: Date | null; notify: boolean; notifiedAt: Date | null }> = {}) => ({ status: "SCHEDULED", publishAt: new Date(now.getTime() - 60_000), notify: true, notifiedAt: null, ...o });

test("status renungan: draf, terjadwal, tayang", () => {
  assert.equal(devotionState({ status: "DRAFT", publishAt: null }, now), "DRAFT");
  assert.equal(devotionState({ status: "SCHEDULED", publishAt: null }, now), "DRAFT");
  assert.equal(devotionState({ status: "SCHEDULED", publishAt: new Date(now.getTime() + 1) }, now), "SCHEDULED");
  assert.equal(devotionState({ status: "SCHEDULED", publishAt: now }, now), "LIVE");
});

test("notifikasi hanya untuk yang tayang, diminta, belum terkirim, dan tidak terlalu terlambat", () => {
  assert.equal(dueForNotice(mk(), now), true);
  assert.equal(dueForNotice(mk({ notify: false }), now), false);
  assert.equal(dueForNotice(mk({ notifiedAt: now }), now), false);
  assert.equal(dueForNotice(mk({ publishAt: new Date(now.getTime() + 60_000) }), now), false);
  assert.equal(dueForNotice(mk({ status: "DRAFT" }), now), false);
  assert.equal(dueForNotice(mk({ publishAt: new Date(now.getTime() - NOTIFY_MAX_LATE_MS - 1) }), now), false);
});

test("potongan teks: batas kata, tanda …, spasi dirapikan", () => {
  assert.equal(excerpt("Tuhan  baik\nsekali", 50), "Tuhan baik sekali");
  const e = excerpt("satu dua tiga empat lima enam tujuh delapan", 20);
  assert.ok(e.endsWith("…") && e.length <= 21 && !e.includes("  "));
  assert.ok(!excerpt("kata, kata, kata, kata, kata, kata", 14).includes(",…"));
});

test("rapikan teks", () => {
  assert.equal(tidyLine("  Judul   renungan \n"), "Judul renungan");
  assert.equal(tidyText("a  \r\n\r\n\r\n\r\nb \n"), "a\n\nb");
});

test("layar mode baca: Ayat, Renungan, bagian terisi saja, lalu Selesai", () => {
  const e = { reflection: "", prayer: "", shareLine: "" };
  assert.deepEqual(readerSteps(e), ["ayat", "isi", "selesai"]);
  assert.deepEqual(readerSteps({ reflection: "Apa?", prayer: " ", shareLine: "Bagikan" }), ["ayat", "isi", "refleksi", "bagikan", "selesai"]);
  assert.deepEqual(readerSteps({ reflection: "a", prayer: "b", shareLine: "c" }), ["ayat", "isi", "refleksi", "doa", "bagikan", "selesai"]);
});

test("layar aktif menurut posisi gulir", () => {
  const tops = [0, 800, 1600, 2800]; // layar ke-3 lebih tinggi (isi panjang)
  assert.equal(activeStep(tops, 0, 800), 0);
  assert.equal(activeStep(tops, 400, 800), 0); // 400 + 320 < 800: layar berikutnya belum cukup naik
  assert.equal(activeStep(tops, 500, 800), 1);
  assert.equal(activeStep(tops, 1700, 800), 2);
  assert.equal(activeStep(tops, 2600, 800), 3);
  assert.equal(activeStep([], 0, 800), 0);
});

test("pilihan jawaban refleksi dirapikan: kosong dan kembar dibuang, maksimal 4", () => {
  assert.deepEqual(cleanOptions(["  Ya  ", "", "ya", "Tidak", "Mungkin", "Entah", "Lima"]), ["Ya", "Tidak", "Mungkin", "Entah"]);
  assert.deepEqual(cleanOptions([]), []);
  assert.equal(cleanOptions(["x".repeat(200)])[0]!.length, 80);
});

test("jawaban refleksi: satu pilihan yang ada, atau jawaban sendiri, tidak keduanya", () => {
  const o = ["Ya", "Tidak"];
  assert.deepEqual(normalizeAnswer({ choice: "Ya" }, o), { choice: "Ya", text: "" });
  assert.deepEqual(normalizeAnswer({ text: "  Jawab  saya \n" }, o), { choice: "", text: "Jawab  saya" });
  assert.equal(normalizeAnswer({ choice: "Mungkin" }, o), null); // bukan salah satu pilihan
  assert.equal(normalizeAnswer({ choice: "Ya", text: "x" }, o), null); // dua-duanya
  assert.equal(normalizeAnswer({ text: "x".repeat(501) }, o), null);
  assert.deepEqual(normalizeAnswer({}, o), { choice: "", text: "" }); // kosong = hapus
  assert.deepEqual(normalizeAnswer({ text: "Bebas" }, []), { choice: "", text: "Bebas" }); // tanpa pilihan, tetap boleh menulis
});

test("posisi gulir berlanjut di antara layar", () => {
  const tops = [0, 800, 1600, 2800];
  assert.equal(stepPosition(tops, 0), 0);
  assert.equal(stepPosition(tops, -20), 0);
  assert.equal(stepPosition(tops, 400), 0.5);
  assert.equal(stepPosition(tops, 800), 1);
  assert.equal(stepPosition(tops, 2200), 2.5); // layar ketiga tinggi 1200: separuh jalan
  assert.equal(stepPosition(tops, 2800), 3);
  assert.equal(stepPosition(tops, 9999), 3);
  assert.equal(stepPosition([0], 50), 0);
});

test("pageTarget: pindah layar hanya bila ditarik cukup jauh dan tidak pernah melompat", () => {
  const tops = [0, 800, 1600, 2400];
  const h = [800, 800, 800, 800];
  // ditarik 30% dari layar 0: kembali; 50%: pindah ke layar 1
  assert.equal(pageTarget(tops, h, 800, 240, 0), 0);
  assert.equal(pageTarget(tops, h, 800, 400, 0), 800);
  // lontaran jauh melewati beberapa layar tetap berhenti di layar tetangga
  assert.equal(pageTarget(tops, h, 800, 2300, 0), 800);
  assert.equal(pageTarget(tops, h, 800, 0, 2400), 1600);
  // mundur: dari layar 2 ditarik 30% ke atas kembali, 50% pindah ke layar 1
  assert.equal(pageTarget(tops, h, 800, 1600 - 240, 1600), 1600);
  assert.equal(pageTarget(tops, h, 800, 1600 - 400, 1600), 800);
  // tepat di layar: tidak perlu digeser
  assert.equal(pageTarget(tops, h, 800, 800, 800), null);
  // layar terakhir dan pertama tidak bisa ditarik keluar
  assert.equal(pageTarget(tops, h, 800, 2500, 2400), 2400);
  assert.equal(pageTarget(tops, h, 800, -50, 0), 0);
});

test("pageTarget: layar yang lebih tinggi dari tampilan bebas digulir di dalamnya", () => {
  // layar 1 setinggi 1800 (rentang diam 800..1800), layar 2 mulai di 2600
  const tops = [0, 800, 2600];
  const h = [800, 1800, 800];
  assert.equal(pageTarget(tops, h, 800, 1300, 800), null);
  assert.equal(pageTarget(tops, h, 800, 1800, 800), null);
  // di bawah ujung layar tinggi: ditarik 30% kembali ke ujungnya, 50% pindah
  assert.equal(pageTarget(tops, h, 800, 1800 + 240, 1500), 1800);
  assert.equal(pageTarget(tops, h, 800, 1800 + 400, 1500), 2600);
});

test("pegas berhenti: mulus, tidak melewati tujuan, dan menyambung kecepatan jari", () => {
  for (const [r0, v0] of [[400, 0], [400, 3000], [60, 4000], [800, -500], [1, 2000]] as const) {
    const w = springOmega(r0, v0);
    let prev = r0;
    for (let t = 0; t <= 1.2; t += 0.01) {
      const r = springRemaining(r0, v0, w, t);
      assert.ok(r >= -0.001, `tidak melewati tujuan (r0=${r0}, v0=${v0})`);
      if (v0 >= 0) assert.ok(r <= prev + 0.001, "sisa jarak terus berkurang");
      prev = r;
    }
    assert.ok(springRemaining(r0, v0, w, 1.2) < 1, "berhenti dalam sekitar satu detik");
  }
  // kecepatan awal terbawa: sisa berkurang kira-kira v0 * dt pada awal gerak
  const w = springOmega(400, 2000);
  assert.ok(Math.abs((400 - springRemaining(400, 2000, w, 0.001)) - 2) < 0.2);
});
