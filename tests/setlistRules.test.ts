import { test } from "node:test";
import assert from "node:assert/strict";
import { CATEGORY_LABEL, KEYS, asCategory, canonMedleyGroups, emptySong, hymnCodeFor, isLibrarySong, medleyNumbering, medleyPartners, normalizeHymnCode, splitHymnCode, buildShareText, chordIsMine, libraryKey, matchKind, normalizeKey, titleSimilarity, driveFileId, driveFolderUrl, instrumentOfSeat, nextStepName, normalizeYoutube, songsSignature } from "../src/lib/setlistRules";

const song = (title: string, p: Record<string, unknown> = {}) => ({ ...emptySong(), title, ...p });

const FILE_ID = "1AbCdEfGhIjKlMnOpQrStUvWxYz012345";

test("teks bagikan ke WhatsApp: judul tebal, alur miring, nomor urut", () => {
  const songs = [song("Lagu A", { artist: "Artis A", youtubeUrl: "https://youtu.be/FFFFFFFFFFF", arrangement: ["Intro", "Chorus", "Ending"] }), song("Medley KJ 1 dan KJ 2", { medley: true })];
  const text = buildShareText("Ibadah Minggu I & II · Min, 20 Des 2026", songs);
  assert.match(text, /^\*Ibadah Minggu I & II/);
  assert.match(text, /1\. \*Lagu A – Artis A\*/);
  assert.match(text, /\(Intro – Chorus – Ending\)/);
  assert.match(text, /2\. \*Medley KJ 1 dan KJ 2\*/);
});

test("tautan YouTube: hanya YouTube, dirapikan ke https", () => {
  assert.equal(normalizeYoutube("youtu.be/AAAAAAAAAAA"), "https://youtu.be/AAAAAAAAAAA");
  assert.equal(normalizeYoutube("http://www.youtube.com/watch?v=AAAAAAAAAAA#t=3"), "https://www.youtube.com/watch?v=AAAAAAAAAAA");
  assert.equal(normalizeYoutube("https://evil.example/watch?v=1"), null);
  assert.equal(normalizeYoutube("https://www.youtube.com/"), null);
  assert.equal(normalizeYoutube("javascript:alert(1)"), null);
});

test("tautan Google Drive: hanya id berkas yang diambil", () => {
  assert.equal(driveFileId(`https://drive.google.com/file/d/${FILE_ID}/view?usp=sharing`), FILE_ID);
  assert.equal(driveFileId(`https://drive.google.com/open?id=${FILE_ID}`), FILE_ID);
  assert.equal(driveFileId(`https://drive.google.com/uc?export=download&id=${FILE_ID}`), FILE_ID);
  assert.equal(driveFileId(`https://evil.example/file/d/${FILE_ID}/view`), null);
  assert.equal(driveFileId("https://drive.google.com/file/d/pendek/view"), null);
  assert.equal(driveFileId("bukan tautan"), null);
  assert.equal(driveFolderUrl(`https://drive.google.com/drive/folders/${FILE_ID}?usp=sharing`), `https://drive.google.com/drive/folders/${FILE_ID}?usp=sharing`);
  assert.equal(driveFolderUrl(`https://drive.google.com/file/d/${FILE_ID}/view`), null);
});

test("posisi pelayan cocok dengan chord instrumennya", () => {
  assert.equal(instrumentOfSeat("Keyboard"), "Piano");
  assert.equal(instrumentOfSeat("Piano"), "Piano");
  assert.equal(instrumentOfSeat("Bass"), "Bass");
  assert.equal(instrumentOfSeat("Gitar"), "Gitar");
  assert.equal(instrumentOfSeat("Violin"), "Violin");
  assert.equal(instrumentOfSeat("Singer"), "Vokal");
  assert.equal(instrumentOfSeat("Pembicara"), null);
  assert.equal(chordIsMine("Violin", ["Violin"]), true);
  assert.equal(chordIsMine("piano", ["Piano"]), true);
  assert.equal(chordIsMine("Drum", ["Violin"]), false);
  assert.equal(chordIsMine("Semua", []), true);
});

test("mengetuk bagian yang sama lagi menambah nomor", () => {
  assert.equal(nextStepName([], "Chorus"), "Chorus");
  assert.equal(nextStepName(["Intro", "Chorus"], "Chorus"), "Chorus 2");
  assert.equal(nextStepName(["Chorus", "Verse", "Chorus 2"], "Chorus"), "Chorus 3");
  assert.equal(nextStepName(["Coda 2x"], "Coda"), "Coda 2");
});

test("nada dasar: dirapikan, yang bukan nada ditolak", () => {
  assert.equal(normalizeKey("g"), "G");
  assert.equal(normalizeKey(" F♯ minor "), "F#m");
  assert.equal(normalizeKey("bb"), "Bb");
  assert.equal(normalizeKey("bm"), "Bm");
  assert.equal(normalizeKey("Bbm"), "Bbm");
  assert.equal(normalizeKey("C mayor"), "C");
  assert.equal(normalizeKey("H"), null);
  assert.equal(normalizeKey("Cmaj7"), null);
  assert.equal(normalizeKey(""), null);
  assert.ok(KEYS.every((k) => normalizeKey(k) === k));
});

test("judul: sama setelah dirapikan, mirip, dan beda", () => {
  assert.equal(libraryKey("Be  Still!"), libraryKey("bestill"));
  assert.equal(libraryKey("Yesus Kau Sungguh Baik"), libraryKey("yesus, kau sungguh baik"));
  assert.equal(matchKind(titleSimilarity("Lagu Contoh Pertama", "lagu contoh pertama")), "SAME");
  assert.equal(matchKind(titleSimilarity("Lagu Contoh Pertama", "Lagu Contoh Pertama (Live)")), "SIMILAR");
  assert.equal(matchKind(titleSimilarity("Lagu Contoh Pertama", "Lagu Contoh Pertma")), "SIMILAR"); // salah ketik
  assert.equal(matchKind(titleSimilarity("Lagu Contoh Pertama", "Lagu Contoh Ketiga")), "NONE");
  assert.equal(matchKind(titleSimilarity("Kasih", "Kasih Setia")), "NONE"); // satu kata tidak dianggap termuat
  assert.equal(titleSimilarity("", "Apa saja"), 0);
});

test("nada dasar ikut dibagikan ke WhatsApp", () => {
  const songs = [song("Lagu Contoh Satu", { artist: "Penyanyi A", songKey: "G" }), song("Lagu Contoh Dua", { songKey: "Bb" })];
  const text = buildShareText("Ibadah", songs);
  assert.match(text, /Nada dasar: G/);
  assert.match(text, /Nada dasar: Bb/);
});

test("kategori lagu: bawaan NON_HYMN, nilai asing jadi NON_HYMN, dan memengaruhi tanda tangan daftar", () => {
  assert.equal(asCategory("HYMN"), "HYMN");
  assert.equal(asCategory("hymn"), "NON_HYMN");
  assert.equal(asCategory(undefined), "NON_HYMN");
  assert.equal(CATEGORY_LABEL.HYMN, "Hymn");
  const a = [song("Lagu A"), song("Lagu B")];
  const b = a.map((s, i) => (i === 0 ? { ...s, category: "HYMN" as const } : s));
  assert.notEqual(songsSignature(a), songsSignature(b));
  assert.equal(songsSignature(a), songsSignature(a.map((s) => ({ ...s, category: "NON_HYMN" as const }))));
});

test("medley berpasangan: grup dirapikan, grup sendirian dibuang, pasangan dan teks bagikan", () => {
  const mk = (medley: boolean, g: number | null) => ({ medley, medleyGroup: g });
  assert.deepEqual(canonMedleyGroups([mk(false, null), mk(true, 7), mk(true, 7), mk(true, 9), mk(true, null), mk(false, 7)]), [null, 1, 1, null, null, null]);
  assert.deepEqual(medleyPartners([mk(false, null), mk(true, 4), mk(true, 4), mk(true, 4)]), [[], [2, 3], [1, 3], [1, 2]]);
  const songs = [song("Lagu A", { artist: "Budi" }), song("Lagu B", { artist: "Cici" }), song("Lagu C")].map((s, i) => ({ ...s, medley: i < 2, medleyGroup: i < 2 ? 1 : null }));
  const text = buildShareText("Ibadah", songs);
  assert.match(text, /^1\. \*Lagu A – Budi\*$/m);
  assert.match(text, /^Medley \*Lagu B – Cici\*$/m, "lanjutan medley: tanpa nomor baru");
  assert.match(text, /^2\. \*Lagu C\*$/m, "lagu setelah medley memakai nomor berikutnya");
  assert.doesNotMatch(text, /Medley dengan lagu/, "anggota medley yang berurutan tidak perlu keterangan pasangan");
  assert.notEqual(songsSignature(songs), songsSignature(songs.map((s) => ({ ...s, medleyGroup: null }))));
});

test("penomoran medley: lanjutan tidak bernomor baru, nomor tampil dan pasangan yang tidak berurutan", () => {
  const mk = (medley: boolean, g: number | null) => ({ medley, medleyGroup: g });
  const n = medleyNumbering([mk(false, null), mk(true, 1), mk(true, 1), mk(false, null), mk(true, 2), mk(true, 2), mk(true, 2)]);
  assert.deepEqual(n.nums, [1, 2, null, 3, 4, null, null]);
  assert.deepEqual(n.shown, [1, 2, 2, 3, 4, 4, 4]);
  assert.deepEqual(n.far, [[], [], [], [], [], [], []]);
  // anggota medley yang terpisah jauh: keduanya bernomor, saling menyebut pasangan
  const far = medleyNumbering([mk(true, 1), mk(false, null), mk(true, 1)]);
  assert.deepEqual(far.nums, [1, 2, 3]);
  assert.deepEqual(far.far, [[3], [], [1]]);
  // medley satu judul (tanpa pasangan) tetap bernomor sendiri
  assert.deepEqual(medleyNumbering([mk(true, null), mk(true, null)]).nums, [1, 2]);
});

test("kode hymn: dipisah dari judul, hanya berlaku untuk kategori Hymn", () => {
  assert.deepEqual(splitHymnCode("KPPK 326 - Jadikan Aku Saluran Berkat (Make Me a Blessing)"), { code: "KPPK 326", title: "Jadikan Aku Saluran Berkat (Make Me a Blessing)" });
  assert.deepEqual(splitHymnCode("pkj 14 Kunyanikan Kasih"), { code: "PKJ 14", title: "Kunyanikan Kasih" });
  assert.deepEqual(splitHymnCode("KJ. 99 Gita Sorga Bergema"), { code: "KJ 99", title: "Gita Sorga Bergema" });
  assert.deepEqual(splitHymnCode("IJK 12A: Judul"), { code: "IJK 12A", title: "Judul" });
  assert.equal(splitHymnCode("Haleluya 3 Kali"), null);
  assert.equal(splitHymnCode("KPPK 326"), null, "kode saja tanpa judul tidak dipecah");
  assert.equal(normalizeHymnCode("  kppk   326 "), "KPPK 326");
  assert.equal(hymnCodeFor("HYMN", "kppk 1"), "KPPK 1");
  assert.equal(hymnCodeFor("NON_HYMN", "KPPK 1"), "");
  const text = buildShareText("Ibadah", [{ ...emptySong(), title: "Lagu Biasa", hymnCode: "KPPK 9" }, { ...emptySong(), title: "Jadikan Aku", category: "HYMN", hymnCode: "KPPK 326" }]);
  assert.match(text, /^1\. \*Lagu Biasa\*$/m, "kode diabaikan bila bukan Hymn");
  assert.match(text, /^2\. \*KPPK 326 Jadikan Aku\*$/m);
  assert.notEqual(songsSignature([{ ...emptySong(), title: "A", category: "HYMN", hymnCode: "KJ 1" }]), songsSignature([{ ...emptySong(), title: "A", category: "HYMN", hymnCode: "KJ 2" }]));
  assert.equal(songsSignature([{ ...emptySong(), title: "A", hymnCode: "KJ 1" }]), songsSignature([{ ...emptySong(), title: "A", hymnCode: "KJ 2" }]), "kode tidak dihitung bila bukan Hymn");
});

test("isLibrarySong: lagu biasa dan anggota medley berpasangan masuk perpustakaan, medley satu judul tidak", () => {
  assert.equal(isLibrarySong({ medley: false, medleyGroup: null }), true);
  assert.equal(isLibrarySong({ medley: true, medleyGroup: 1 }), true);
  assert.equal(isLibrarySong({ medley: true, medleyGroup: null }), false);
});
