import test from "node:test";
import assert from "node:assert/strict";
import { devotionState, dueForNotice, excerpt, NOTIFY_MAX_LATE_MS, tidyLine, tidyText, readerSteps, activeStep } from "../src/lib/devotionRules";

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
