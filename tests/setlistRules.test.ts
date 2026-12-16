import { test } from "node:test";
import assert from "node:assert/strict";
import { CATEGORY_LABEL, KEYS, asCategory, canonMedleyGroups, medleyPartners, buildShareText, chordIsMine, libraryKey, matchKind, normalizeKey, titleSimilarity, driveFileId, driveFolderUrl, instrumentOfSeat, nextStepName, normalizeYoutube, parseArrangement, parseSongList, songsSignature } from "../src/lib/setlistRules";

const FILE_ID = "1AbCdEfGhIjKlMnOpQrStUvWxYz012345";

test("alur: dipecah per langkah, bukan keterangan bait", () => {
  assert.deepEqual(parseArrangement("Intro – Verse – Chorus – Interlude – Chorus 2 – Coda 2x"), ["Intro", "Verse", "Chorus", "Interlude", "Chorus 2", "Coda 2x"]);
  assert.deepEqual(parseArrangement("Intro - Verse - Chorus x2 - Ending"), ["Intro", "Verse", "Chorus x2", "Ending"]);
  assert.equal(parseArrangement("bait 1-2"), null);
  assert.equal(parseArrangement("lagu pembuka yang indah"), null);
});

test("tempel dari WhatsApp: judul, link, dan alur di baris terpisah", () => {
  const text = [
    "Ibadah KU 20 Desember 2026",
    "",
    "1. Lagu Contoh Satu – Penyanyi A",
    "https://youtu.be/AAAAAAAAAAA?si=zzz",
    "(Intro – Verse – Chorus – Interlude – Chorus 2 – Coda 2x)",
    "",
    "2. *Lagu Contoh Dua* – Penyanyi B",
    "https://www.youtube.com/watch?v=BBBBBBBBBBB",
    "(Intro – Verse – Chorus – Ending)",
    "",
    "3. Medley KJ. 99 Gita Sorga Bergema (bait 1-2)",
    "",
    "Terima kasih",
  ].join("\n");
  const songs = parseSongList(text);
  assert.equal(songs.length, 3);
  assert.equal(songs[0]!.title, "Lagu Contoh Satu");
  assert.equal(songs[0]!.artist, "Penyanyi A");
  assert.match(songs[0]!.youtubeUrl, /^https:\/\/youtu\.be\/AAAAAAAAAAA/);
  assert.deepEqual(songs[0]!.arrangement, ["Intro", "Verse", "Chorus", "Interlude", "Chorus 2", "Coda 2x"]);
  assert.equal(songs[1]!.title, "Lagu Contoh Dua");
  assert.match(songs[1]!.youtubeUrl, /watch\?v=BBBBBBBBBBB/);
  assert.equal(songs[2]!.medley, true);
  assert.equal(songs[2]!.title, "Medley KJ. 99 Gita Sorga Bergema (bait 1-2)");
  assert.equal(songs[2]!.note, "", "salam penutup setelah baris kosong tidak jadi catatan");
});

test("tempel dari WhatsApp: semua di satu baris dan awalan pesan WhatsApp", () => {
  const songs = parseSongList("[12.34, 16/12/2026] Kevin: 1) Lagu X – Artis https://youtu.be/CCCCCCCCCCC (Intro – Chorus – Ending)");
  assert.equal(songs.length, 1);
  assert.equal(songs[0]!.title, "Lagu X");
  assert.equal(songs[0]!.artist, "Artis");
  assert.deepEqual(songs[0]!.arrangement, ["Intro", "Chorus", "Ending"]);
  assert.match(songs[0]!.youtubeUrl, /CCCCCCCCCCC/);
});

test("tempel dari WhatsApp: tanpa nomor dan catatan sebaris", () => {
  const songs = parseSongList("Lagu A – Artis A\nhttps://youtu.be/DDDDDDDDDDD\nAlur: Intro – Verse – Chorus\nbagian akhir dipelankan\n\nLagu B\n(Intro – Ending)");
  assert.equal(songs.length, 2);
  assert.deepEqual(songs[0]!.arrangement, ["Intro", "Verse", "Chorus"]);
  assert.equal(songs[0]!.note, "bagian akhir dipelankan");
  assert.equal(songs[1]!.title, "Lagu B");
  assert.deepEqual(songs[1]!.arrangement, ["Intro", "Ending"]);
});

test("tempel dari WhatsApp: teks kosong atau tanpa lagu", () => {
  assert.deepEqual(parseSongList(""), []);
  assert.deepEqual(parseSongList("Halo semua\n\nhttps://youtu.be/EEEEEEEEEEE"), []);
});

test("teks bagikan ke WhatsApp bisa dibaca kembali", () => {
  const songs = parseSongList("1. Lagu A – Artis A\nhttps://youtu.be/FFFFFFFFFFF\n(Intro – Chorus – Ending)\n\n2. Medley KJ. 1 dan KJ. 2");
  const text = buildShareText("Ibadah Minggu I & II · Min, 20 Des 2026", songs);
  assert.match(text, /^\*Ibadah Minggu I & II/);
  assert.match(text, /1\. \*Lagu A – Artis A\*/);
  assert.match(text, /\(Intro – Chorus – Ending\)/);
  const back = parseSongList(text);
  assert.equal(back.length, 2);
  assert.equal(songsSignature(back), songsSignature(songs));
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

test("nada dasar ikut dibaca dan ikut dibagikan ke WhatsApp", () => {
  const songs = parseSongList("1. Lagu Contoh Satu – Penyanyi A\n(Intro – Verse – Chorus)\nNada dasar: g\n\n2. Lagu Contoh Dua\nKey: Bb");
  assert.deepEqual(songs.map((s) => s.songKey), ["G", "Bb"]);
  assert.equal(parseSongList(buildShareText("Ibadah", songs))[0]!.songKey, "G");
  assert.match(buildShareText("Ibadah", songs), /Nada dasar: G/);
});

test("kategori lagu: bawaan NON_HYMN, nilai asing jadi NON_HYMN, dan memengaruhi tanda tangan daftar", () => {
  assert.equal(asCategory("HYMN"), "HYMN");
  assert.equal(asCategory("hymn"), "NON_HYMN");
  assert.equal(asCategory(undefined), "NON_HYMN");
  assert.equal(CATEGORY_LABEL.HYMN, "Hymn");
  const a = parseSongList("1. Lagu A\n2. Lagu B");
  const b = a.map((s, i) => (i === 0 ? { ...s, category: "HYMN" as const } : s));
  assert.notEqual(songsSignature(a), songsSignature(b));
  assert.equal(songsSignature(a), songsSignature(a.map((s) => ({ ...s, category: "NON_HYMN" as const }))));
});

test("medley berpasangan: grup dirapikan, grup sendirian dibuang, pasangan dan teks bagikan", () => {
  const mk = (medley: boolean, g: number | null) => ({ medley, medleyGroup: g });
  assert.deepEqual(canonMedleyGroups([mk(false, null), mk(true, 7), mk(true, 7), mk(true, 9), mk(true, null), mk(false, 7)]), [null, 1, 1, null, null, null]);
  assert.deepEqual(medleyPartners([mk(false, null), mk(true, 4), mk(true, 4), mk(true, 4)]), [[], [2, 3], [1, 3], [1, 2]]);
  const songs = parseSongList("1. Lagu A – Budi\n2. Lagu B – Cici\n3. Lagu C").map((s, i) => ({ ...s, medley: i < 2, medleyGroup: i < 2 ? 1 : null }));
  const text = buildShareText("Ibadah", songs);
  assert.match(text, /Lagu A – Budi/);
  assert.match(text, /Medley dengan lagu no\. 2/);
  const back = parseSongList(text);
  assert.equal(back.length, 3);
  assert.equal(back[0]!.note, "");
  assert.notEqual(songsSignature(songs), songsSignature(songs.map((s) => ({ ...s, medleyGroup: null }))));
});
