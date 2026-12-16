import { test } from "node:test";
import assert from "node:assert/strict";
import { CATEGORY_LABEL, KEYS, asCategory, canonMedleyGroups, emptySong, hymnCodeFor, isLibrarySong, medleyNumbering, medleyPartners, normalizeHymnCode, splitHymnCode, buildShareText, chordIsMine, libraryKey, matchKind, normalizeKey, titleSimilarity, driveFileId, driveFolderUrl, instrumentOfSeat, nextStepName, normalizeYoutube, parseArrangement, parseSongList, songsSignature } from "../src/lib/setlistRules";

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
  assert.match(text, /^1\. \*Lagu A – Budi\*$/m);
  assert.match(text, /^Medley \*Lagu B – Cici\*$/m, "lanjutan medley: tanpa nomor baru");
  assert.match(text, /^2\. \*Lagu C\*$/m, "lagu setelah medley memakai nomor berikutnya");
  assert.doesNotMatch(text, /Medley dengan lagu/, "anggota medley yang berurutan tidak perlu keterangan pasangan");
  const back = parseSongList(text);
  assert.equal(back.length, 3);
  assert.deepEqual(back.map((s) => s.medley), [true, true, false]);
  assert.equal(back[0]!.medleyGroup, back[1]!.medleyGroup);
  assert.equal(back[1]!.title, "Lagu B");
  assert.equal(back[1]!.artist, "Cici");
  assert.equal(back[2]!.note, "");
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

test("teks WhatsApp contoh: nomor hanya untuk lagu utama, medley ditulis 'Medley Judul' di bawahnya, alur miring", () => {
  const text = [
    "2. PKJ 14 Kunyanikan Kasih Setia Tuhan https://youtu.be/azQfq26ph1o",
    "_(Intro – Verse – Chorus + Verse – Intro Medley)_",
    "",
    "Medley  KJ. 99 Gita Sorga Bergema (bait 1-2)",
    "https://youtu.be/IwSb9MsAxgs",
    "(Bait 1 – Interlude – Bait 2 – Coda 2x)",
    "",
    "3. Mendengar Suara-Mu - Lanny Nanlohy",
    "https://youtu.be/jPWgYDtHYCc",
    "Intro – Verse (Piano + String) – Verse (Full Band) – Coda 3x",
  ].join("\n");
  const s = parseSongList(text);
  assert.equal(s.length, 3);
  assert.deepEqual([s[0]!.hymnCode, s[0]!.category, s[0]!.title], ["PKJ 14", "HYMN", "Kunyanikan Kasih Setia Tuhan"]);
  assert.deepEqual([s[1]!.hymnCode, s[1]!.category, s[1]!.title, s[1]!.medley], ["KJ 99", "HYMN", "Gita Sorga Bergema (bait 1-2)", true]);
  assert.equal(s[0]!.medley, true);
  assert.equal(s[0]!.medleyGroup, s[1]!.medleyGroup);
  assert.deepEqual(s[1]!.arrangement, ["Bait 1", "Interlude", "Bait 2", "Coda 2x"]);
  assert.equal(s[2]!.medley, false);
  assert.equal(s[2]!.title, "Mendengar Suara-Mu");
  assert.equal(s[2]!.artist, "Lanny Nanlohy");
  const out = buildShareText("Ibadah", s);
  assert.match(out, /^1\. \*PKJ 14 Kunyanikan Kasih Setia Tuhan\*$/m);
  assert.match(out, /^Medley \*KJ 99 Gita Sorga Bergema \(bait 1-2\)\*$/m);
  assert.match(out, /^2\. \*Mendengar Suara-Mu – Lanny Nanlohy\*$/m);
  assert.match(out, /^_\(Bait 1 – Interlude – Bait 2 – Coda 2x\)_$/m);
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

test("tempel dari WhatsApp: semua alur masuk ke alur, tidak ada yang jatuh ke catatan", () => {
  const text = [
    "*1. Seorang Anak T'lah Lahir - Robert & Lea Sutanto*",
    "https://youtu.be/1gkhdgTjLAE?si=hSURrasdyK6U0kYp ",
    "_(Piano singkat – Reff – Intro – Verse – Chorus – Interlude (Modulasi) Verse – Chorus – Chorus – Coda 2x )_",
    "",
    "*2.\tPKJ 14 Kunyanyikan Kasih Setia Tuhan* https://youtu.be/azQfq26ph1o?si=VXeF0i3OAu656GMb",
    "_(Intro –  Verse – Chorus + Verse – Interlude – Verse – Chorus + Verse – Intro Medley)_",
    "",
    "Medley  *KJ. 99 Gita Sorga Bergema (bait 1-2)*",
    "https://youtu.be/IwSb9MsAxgs?si=qb-4sOzL1HMFpsqU",
    "_(Bait 1 – Interlude – Bait 2 – Coda 2x)_",
    "",
    "*3.\tMendengar Suara-Mu - Lanny Nanlohy*",
    "https://youtu.be/jPWgYDtHYCc?si=QdpY6HFM0QBsvq5v  ",
    "_Intro – Verse (Piano + String) – Verse (Full Band) – Chorus + Verse – Interlude  – Verse – Chorus + Verse – Coda 3x)_  ",
    "",
    "*4.\tNYANYIKANLAH LAGU IMANUEL*",
    "https://youtu.be/5vRugDMj9q8?si=QLjj8r6ohEH1ovx9",
    "_(Intro – Bait 1 – Bait 2 – Intro –  Bait. 4 – Ending)_",
    "",
    "*5.\tKPPK 326 - Jadikan Aku Saluran Berkat (Make Me a Blessing)* ",
    "https://youtu.be/9fX05lkV118?si=_yKSE1FWU6NyK7rz    ",
    "_(Intro – Bait 1 – Reff – Intro – Bait 2 – Reff – Interlude Modulasi – Bait 1 – Reff 2x – Ending)_",
  ].join("\n");
  const s = parseSongList(text);
  assert.equal(s.length, 6, "5 lagu bernomor + 1 lanjutan medley");
  assert.deepEqual(s.map((x) => x.note), ["", "", "", "", "", ""], "tidak ada catatan ganda");
  assert.ok(s.every((x) => x.arrangement.length >= 4), "setiap lagu punya alur");
  assert.deepEqual(s[0]!.arrangement.slice(0, 3), ["Piano singkat", "Reff", "Intro"]);
  assert.equal(s[0]!.arrangement.at(-1), "Coda 2x");
  assert.equal(s[0]!.artist, "Robert & Lea Sutanto");
  assert.deepEqual(s[1]!.arrangement.slice(2, 4), ["Chorus + Verse", "Interlude"]);
  assert.equal(s[1]!.arrangement.at(-1), "Intro Medley");
  assert.deepEqual([s[1]!.medley, s[2]!.medley, s[1]!.medleyGroup === s[2]!.medleyGroup, s[2]!.hymnCode], [true, true, true, "KJ 99"]);
  assert.deepEqual(s[3]!.arrangement.slice(1, 3), ["Verse (Piano + String)", "Verse (Full Band)"]);
  assert.equal(s[3]!.arrangement.at(-1), "Coda 3x", "kurung tutup yang tersisa dibuang");
  assert.equal(s[4]!.title, "NYANYIKANLAH LAGU IMANUEL");
  assert.ok(s[4]!.arrangement.includes("Bait. 4"));
  assert.deepEqual([s[5]!.hymnCode, s[5]!.title], ["KPPK 326", "Jadikan Aku Saluran Berkat (Make Me a Blessing)"]);
  assert.ok(s.every((x) => x.youtubeUrl.startsWith("https://youtu.be/")));
});

test("isLibrarySong: lagu biasa dan anggota medley berpasangan masuk perpustakaan, medley satu judul tidak", () => {
  assert.equal(isLibrarySong({ medley: false, medleyGroup: null }), true);
  assert.equal(isLibrarySong({ medley: true, medleyGroup: 1 }), true);
  assert.equal(isLibrarySong({ medley: true, medleyGroup: null }), false);
});
