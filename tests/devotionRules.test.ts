import test from "node:test";
import assert from "node:assert/strict";
import { devotionState, dueForNotice, excerpt, NOTIFY_MAX_LATE_MS, tidyLine, tidyText, readerSteps, activeStep, cleanOptions, normalizeAnswer, firstVerse, devotionNoticeBody, stepPosition, pageTarget, cleanVideoUrl, videoHost } from "../src/lib/devotionRules";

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


test("ayat pertama: judul perikop dan nomor ayat dibuang", () => {
  assert.equal(firstVerse("Kelahiran Yesus Kristus\n\n(18) Ayat satu. (19) Ayat dua."), "Ayat satu.");
  assert.equal(firstVerse("18 Ayat satu.\n19 Ayat dua."), "Ayat satu.");
  assert.equal(firstVerse("Ada 12 murid bersama-Nya."), "Ada 12 murid bersama-Nya.");
});

test("readerSteps: layar Video muncul sesudah Renungan hanya bila ada tautan", () => {
  assert.deepEqual(readerSteps({ reflection: "", prayer: "", shareLine: "", videoUrl: "https://youtu.be/abc" }), ["ayat", "isi", "video", "selesai"]);
  assert.deepEqual(readerSteps({ reflection: "a", prayer: "b", shareLine: "c", videoUrl: "  " }), ["ayat", "isi", "refleksi", "doa", "bagikan", "selesai"]);
  assert.deepEqual(readerSteps({ reflection: "a", prayer: "", shareLine: "", videoUrl: "https://x.id/v" }), ["ayat", "isi", "video", "refleksi", "selesai"]);
});

test("cleanVideoUrl: kosong, dilengkapi https, dan menolak skema berbahaya", () => {
  assert.equal(cleanVideoUrl("   "), "");
  assert.equal(cleanVideoUrl("https://www.youtube.com/watch?v=abc"), "https://www.youtube.com/watch?v=abc");
  assert.equal(cleanVideoUrl(" youtu.be/abc "), "https://youtu.be/abc");
  assert.equal(cleanVideoUrl("http://example.com/v.mp4"), "http://example.com/v.mp4");
  assert.equal(cleanVideoUrl("javascript:alert(1)"), null);
  assert.equal(cleanVideoUrl("data:text/html,hi"), null);
  assert.equal(cleanVideoUrl("ftp://example.com/v"), null);
  assert.equal(cleanVideoUrl("bukan tautan"), null);
  assert.equal(cleanVideoUrl("localhost"), null);
  assert.equal(cleanVideoUrl(`https://example.com/${"a".repeat(300)}`), null);
});

test("videoHost: nama situs tanpa www", () => {
  assert.equal(videoHost("https://www.youtube.com/watch?v=abc"), "youtube.com");
  assert.equal(videoHost("https://youtu.be/abc"), "youtu.be");
  assert.equal(videoHost("rusak"), "");
});

test("isi notifikasi renungan: ayat pertama dan rujukan, tanpa ayat memakai awal isi", () => {
  assert.equal(devotionNoticeBody({ reference: "2 Korintus 5:17 TB", verseText: "Jadi siapa yang ada di dalam Kristus, ia adalah ciptaan baru.", body: "Isi" }), "Jadi siapa yang ada di dalam Kristus, ia adalah ciptaan baru. - 2 Korintus 5:17 TB");
  assert.equal(devotionNoticeBody({ reference: "Markus 4:35-41", verseText: "Perikop\n(35) Pada hari itu juga. (36) Lalu mereka bertolak.", body: "Isi" }), "Pada hari itu juga. - Markus 4:35-41");
  assert.equal(devotionNoticeBody({ reference: "Markus 4:35-41", verseText: "", body: "Isi renungan hari ini" }), "Markus 4:35-41. Isi renungan hari ini");
  assert.ok(devotionNoticeBody({ reference: "Maz 1:1", verseText: "kata ".repeat(100), body: "" }).length < 230);
});
