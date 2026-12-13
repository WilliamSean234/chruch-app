import test from "node:test";
import assert from "node:assert/strict";
import { devotionState, dueForNotice, excerpt, NOTIFY_MAX_LATE_MS, tidyLine, tidyText, readerSteps, activeStep, cleanOptions, normalizeAnswer, stepPosition } from "../src/lib/devotionRules";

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
